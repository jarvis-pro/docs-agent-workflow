# Claude Code Headless 与 SDK：被程序调用

> **最后实测**：2026-08-31 · **对应版本**：Claude Code `2.1.247` · Agent SDK（Python）`0.2.148` · Agent SDK（TypeScript）`0.3.251`

这一章是[模块 8 机器编队](/08-fleet/)的地基。

一句话：**加一个 `-p`，Claude Code 就从"终端里的助手"变成"一条可以被任何程序调用的命令"**。它读 stdin、写 stdout、有退出码，跟 `grep` 和 `curl` 一样能进管道、进脚本、进 CI、进 n8n 的 Execute Command 节点。

编队里的"董事长派活给工人"，落到实处就是这一章的内容。

## 最小可用

```bash
claude -p "这个项目的认证模块做了什么？"
```

跑完打印结果，退出。管道也通：

```bash
cat build-error.txt | claude -p '简明说清这个构建错误的根因'
```

**stdin 上限 10MB**，超了直接报错并非零退出。更大的输入写成文件，在提示词里引用路径，让它自己去读。

## `--bare`：脚本和 CI 必加

不带 `--bare` 的 `claude -p` 会加载**和交互式会话一模一样的上下文**：CLAUDE.md、auto memory、Skills、自定义命令、Subagents、插件、MCP 服务器、Hooks。这带来两件坏事——**慢**（每次启动都要扫一遍），以及**不可复现**（同一条命令在你机器上、同事机器上、CI 里行为可能不同，因为各自 `~/.claude/` 里的东西不一样）。

```bash
claude --bare -p "总结 README.md" --allowedTools "Read"
```

`--bare` 跳过全部自动发现，只留 Bash、文件读、文件编辑三类工具。需要什么就显式传：

| 要加载 | 用 |
| --- | --- |
| 系统提示词追加 | `--append-system-prompt`、`--append-system-prompt-file` |
| 设置 | `--settings <文件或JSON>` |
| MCP 服务器 | `--mcp-config <文件或JSON>` |
| 自定义 Agent | `--agents <json>` |
| 插件 | `--plugin-dir <路径>`、`--plugin-url <url>` |

::: danger 不加 `--bare` 时，`-p` 会执行仓库里的代码
`claude -p` **不显示工作区信任对话框，也不显示 MCP 服务器逐个批准提示**。在一个你从没信任过的目录里跑，它照样会执行那个项目 `.claude/settings.json` 里的 Hooks、连上 `.mcp.json` 里的服务器。

**只要是自动化跑陌生仓库，就加 `--bare`。** 官方也说了它会成为 `-p` 的默认值。
:::

**`--bare` 下认证方式变了。** 它**不读 OAuth 凭据、不读系统钥匙串**，必须设 `ANTHROPIC_API_KEY` 或通过 `--settings` 提供 `apiKeyHelper`。实测忘了设的话，退出码 1，stdout 上的 `result` 字段是 `Not logged in · Please run /login`——**注意它不写 stderr**。

## 输出格式

```bash
claude -p "总结这个项目" --output-format json
```

| 格式 | 输出 | 用在哪 |
| --- | --- | --- |
| `text`（默认） | 纯文本 | 人看，或简单管道 |
| `json` | 一个 JSON 对象：结果 + session ID + 用量 + 成本 | **程序调用的默认选择** |
| `stream-json` | 换行分隔的 JSON，实时流 | 需要进度反馈、要跟子 Agent 的 UI |

### `json` 输出里有什么

实测 `2.1.247` 的字段（挑关键的）：

| 字段 | 含义 |
| --- | --- |
| `result` | 最终文本结果。**失败时可能是 `null`** |
| `is_error` | 布尔。**这是判成败最直接的字段** |
| `subtype` | `success`、`error_max_turns` 等 |
| `terminal_reason` | `completed`、`max_turns`、`api_error` 等 |
| `session_id` | 会话 ID，**要续跑就存下它** |
| `num_turns` | 实际跑了几轮 |
| `total_cost_usd` | 本次调用成本（**客户端估算**，与账单有出入，见[成本控制](/02-model-api/cost-control)） |
| `modelUsage` | 按模型拆的 token 与成本 |
| `usage` | 详细 token 统计，含 `cache_read_input_tokens` |
| `permission_denials` | 被权限系统拒掉的调用 |
| `duration_ms` / `duration_api_ms` | 总耗时 / API 耗时 |

::: danger `jq -r '.result'` 在失败时会给你 `null` 字符串
实测 `--max-turns` 撞上限时：退出码 1、`is_error: true`、`subtype: "error_max_turns"`、**`result` 是 `null`**。

脚本里直接 `jq -r '.result'` 会拿到字面量 `"null"` 然后传给下游。**先判 `is_error` 或退出码，再取 `result`。**
:::

取结果的正确姿势：

```bash
claude -p "总结这个项目" --output-format json | jq -r 'if .is_error then error("failed: " + (.subtype // "unknown")) else .result end'
```

### 结构化输出

要模型返回符合 schema 的 JSON：

```bash
claude -p "提取 auth.py 里的主要函数名" --output-format json --json-schema '{"type":"object","properties":{"functions":{"type":"array","items":{"type":"string"}}},"required":["functions"]}'
```

结果在 **`structured_output`** 字段里，不在 `result`。

**schema 不合法会直接失败**，退出并打印 `Error: --json-schema is not a valid JSON Schema` 加校验器诊断。Claude Code 接受 `format` 关键字（如 `"format": "email"`），但**只当注解，不做校验**。

### `stream-json`

```bash
claude -p "解释递归" --output-format stream-json --verbose --include-partial-messages
```

每行一个 JSON 事件，**最后一行是 `result` 消息**，带最终文本、成本、会话元数据。只要流式文本就过一道 `jq`：

```bash
claude -p "写首诗" --output-format stream-json --verbose --include-partial-messages | jq -rj 'select(.type == "stream_event" and .event.delta.type? == "text_delta") | .event.delta.text'
```

| 事件 | 用途 |
| --- | --- |
| `system/init` | 流的第一个事件（除非有启动 hook）。报告模型、工具、MCP 服务器、已加载插件 |
| `system/api_retry` | API 重试。带 `attempt`、`max_retries`、`retry_delay_ms`、`error`（`rate_limit`、`overloaded`、`authentication_failed` 等） |
| `assistant` / `user`（带 `parent_tool_use_id`） | 来自子 Agent 的消息。主对话的这个字段是 `null` |

**CI 里用 `system/init` 卡住"插件/MCP 没加载"。** 它里面有 `plugin_errors` 和 `mcp_server_errors` 两个数组，**没有错误时这两个 key 直接不存在**，所以门禁可以写成"数组非空就失败"。MCP 配置校验失败的条目会被静默跳过、任务照常跑完、退出码 0——不检查这两个字段你根本不会发现。

## 无人值守时怎么授权

这是 headless 最容易出事的地方。**`-p` 模式下，所有计费方案的内置起始权限模式都是 Manual**，也就是"什么都要问"。没人在旁边点确认，Agent 就卡在那儿或者什么都干不了。

三条路，按推荐程度排：

### 1. `dontAsk` + 显式白名单（推荐）

```bash
claude -p "跑测试套件" --permission-mode dontAsk --allowedTools "Bash(npm test)" "Read"
```

`dontAsk` 的语义是：**凡是本来要问你的，一律拒绝。** 只有命中 `permissions.allow` 规则、内置只读命令集、或被 `PreToolUse` hook 放行的才执行。会话永远不会等待输入。

这是 CI 和无人值守脚本的正确选择——**权限收得死，且失败方式是"拒绝"而不是"挂起"**。

被拒的调用会记在 `json` 输出的 `permission_denials` 里，跑完能复盘该补哪条规则。

### 2. `acceptEdits`（半自动）

```bash
claude -p "把 lint 问题修了" --permission-mode acceptEdits
```

文件编辑免问，另外自动放行 `mkdir` `touch` `rm` `rmdir` `mv` `cp` `sed` 这些常见文件系统命令（只限工作目录和 `additionalDirectories` 里的路径）。

**其他 shell 命令和网络请求仍然需要 `--allowedTools` 条目或 allow 规则。** 保护路径的写入、关键路径的 `rm` 也还是会拦。

### 3. `bypassPermissions`（只在容器里）

```bash
claude -p "<prompt>" --dangerously-skip-permissions
```

::: danger 用这个之前先看清楚三件事
1. **必须**配容器、VM 或沙箱运行时。Linux / macOS 上以 root 或 sudo 跑会**直接拒绝启动**。
2. 它对提示注入零防护。仓库里的一段 README、一个工具返回的字符串，都可能让它去干别的事。
3. `-p` 模式下不弹免责对话框，但**那几类"任何模式都不自动放行"的调用会被直接拒绝**（而不是问你）。

想要"提示少但有背景安全检查"，用 `--permission-mode auto`，不是这个。沙箱怎么搭见[沙箱与隔离](/09-production/sandbox)。
:::

### 权限规则语法速查

`--allowedTools` 用的就是[权限规则语法](/05-agent/claude-code-config)：

```bash
claude -p "看一下暂存的改动然后提交" --allowedTools "Bash(git diff *),Bash(git log *),Bash(git status *),Bash(git commit *)"
```

**那个空格是有意义的**：`Bash(git diff *)` 里 `*` 前的空格不能省，写成 `Bash(git diff*)` 会连 `git diff-index` 一起匹配上。

## 护栏：轮次、预算、超时

无人值守的 Agent 必须有三道硬上限，一道都不能省。

### 轮次上限

```bash
claude -p "修复失败的测试" --max-turns 30
```

撞上限时**退出码 1**，`subtype` 是 `error_max_turns`，`terminal_reason` 是 `max_turns`，`result` 是 `null`。默认**无上限**。

### 花费上限

```bash
claude -p "重构这个模块" --max-budget-usd 2.50
```

只对 `--print` 生效。这是防"Agent 陷入循环烧掉一百刀"的最后一道闸。

::: danger 别只设轮次不设预算
一轮可以塞进几十万 token 的上下文。`--max-turns 30` 配上没设上限的子 Agent 嵌套，账单能跑得很远。**两个一起设**，再配上 `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` 和 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`（见[扩展机制](/05-agent/claude-code-extend)）。
:::

### 超时与进程控制

Claude Code 本身没有"整体墙钟超时"参数。**外面套 `timeout`**：

```bash
timeout 900 claude -p "<prompt>" --permission-mode dontAsk --max-turns 20
```

这样超时的语义就清楚了：`timeout` 默认发 SIGTERM，Claude Code 收到后**退出码 143**。

**SIGTERM 会丢掉进行中的那一轮。** Claude Code 把它留成未完成状态、不记录结果，终止还在跑的 Bash 命令的进程树，跑完 `SessionEnd` hook 然后退出。想让当前轮次正常收尾，发 **SIGINT**（SDK 里是 `interrupt()`）。用 `--resume <session-id>` 恢复时，被打断的那一轮会接着跑。

后台任务的收尾规则也值得知道：Claude 启动的**后台 Bash 任务**（dev server、watch build）在返回最终结果、stdin 关闭后约 **5 秒**被终止；**后台子 Agent 和 workflow 不受这 5 秒限制**，因为它们的结果是最终输出的一部分，`claude -p` 会等它们跑完，默认封顶在连续空等 10 分钟（`CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS` 可调，设 `0` 无限等）。

### 退出码

实测 `2.1.247`：

| 退出码 | 情况 |
| --- | --- |
| `0` | 成功 |
| `1` | 运行失败：撞 `--max-turns`、认证失败、其他运行期错误 |
| `143` | 收到 SIGTERM（`timeout` 默认信号、进程管理器 kill） |
| 非零 | 非法参数（在任务开始前就报到 stderr） |

**两类失败的输出位置不一样**：传了非法 flag，错误写 **stderr**，任务根本没开始；任务跑起来之后失败（比如没登录），失败信息作为 **`result` 打在 stdout**。脚本两边都要收。

## 续跑：session 怎么管

接着上一次问，加 `--continue`：

```bash
claude -p "现在重点看数据库查询" --continue
```

多个会话并行时 `--continue` 不够用，得先把 session ID 记下来：

```bash
session_id=$(claude -p "开始 review" --output-format json | jq -r '.session_id')
```

之后用 `claude -p "接着刚才的 review" --resume "$session_id"` 续跑。两个关键行为：

1. **`-p` 和 SDK 创建的会话不在 `--resume` 选择器里**，`claude --continue`（不带 `-p`）也跳过它们。要续跑只能拿 ID。而 `claude -p --continue` 会把 `-p` / SDK / `/loop` 的会话算进来。
2. **两条命令可以在不同目录跑。** Claude Code 先在当前项目和它的 worktree 里找 ID，找不到再扫本机其他项目。所以派发脚本不用记 worker 当时的工作目录。

**恢复时启动参数要重新传。** `--mcp-config`、`--settings`、`--plugin-dir`、`--fallback-model`、`--add-dir` 都不会被恢复，续跑时原样再传一遍。`settings.json` 这类配置文件是每次启动重读的，不用管。

## 被 n8n 调用

有两种接法，取决于 Claude Code 装在哪。

```
┌──────────────────────────────────────────────────────────┐
│  n8n（编排层）                                             │
│                                                          │
│   [Trigger] ──▶ [准备 prompt] ──┬──▶ [Execute Command]    │
│                                 │      同一台机器          │
│                                 │                        │
│                                 └──▶ [SSH]               │
│                                        远程 worker        │
│                                          │               │
│                    ┌─────────────────────▼────────────┐  │
│                    │  claude -p --output-format json  │  │
│                    └─────────────────────┬────────────┘  │
│                                          │ stdout JSON   │
│                     [解析 is_error] ◀─────┘               │
│                          │                               │
│              成功 ───────┴─────── 失败 ──▶ [告警]          │
└──────────────────────────────────────────────────────────┘
```

### 同机：Execute Command 节点

要执行的命令长这样：

```bash
cd /srv/repo && claude --bare -p "$PROMPT" --permission-mode dontAsk --allowedTools "Read,Grep,Glob,Bash(npm test)" --max-turns 20 --max-budget-usd 1.00 --output-format json
```

**n8n 跑在 Docker 里的话，容器里没有 claude**

Execute Command 节点是在 **n8n 进程所在的环境**里执行的。官方镜像里没有 Claude Code，也没有你的仓库和凭据。

三条出路：① 自己构建带 Claude Code 的 n8n 镜像；② 用 **SSH 节点**打到装了它的宿主机；③ 在宿主机上包一层 HTTP 服务，n8n 用 HTTP Request 节点调。

第二条最省事，第三条最可控。

::: danger 别把用户输入直接拼进 shell 命令
`-p "$PROMPT"` 里的 `$PROMPT` 如果来自 webhook 或消息渠道，就是一条从外部直通 shell 的路径。做法：把提示词**从 stdin 喂进去**而不是当命令行参数，或者严格转义。

而且提示词本身也是攻击面——提示注入能让 Agent 干你没打算让它干的事。这也是为什么 `dontAsk` + 窄白名单比 `bypassPermissions` 重要得多。见[提示注入防御](/09-production/prompt-injection)。
:::

### 跨机：SSH 节点

命令形式一样，只是跑在远端。凭据用 n8n 的 SSH 凭据管理，别写进节点参数。

配合 Tailscale 组网（见[模块 8](/08-fleet/)），派发到任意一台 worker 就是换个凭据的事。

### 结果怎么判

n8n 拿到 stdout 后：解析 JSON → **先看 `is_error`**（或退出码），不要直接取 `result` → 成功走下游、失败进告警分支 → 想续跑就把 `session_id` 存进变量或数据库。

**跨机派发时，OpenClaw 和 Claude Code 的接法不同。** OpenClaw 暴露 **OpenAI 兼容的 HTTP 端点**，n8n 用 HTTP Request 节点直接 POST 就行（见[架构解析](/05-agent/openclaw-architecture)）；Claude Code 没有内建 HTTP 服务端，走的是**命令行 + SSH**，想要 HTTP 接口得自己用 Agent SDK 包一层。两者的取舍见[模块 8 · 任务派发](/08-fleet/dispatch)。

## 在 CI 里用

### 手搓（任何 CI 都能用）

**把 diff 用管道喂进去，而不是让 Claude 自己跑 `git diff`**——这样它连 Bash 权限都不需要，可以直接塞进 `package.json` 的 scripts 当 linter 使。

一段能抄的 CI 步骤：

```bash
claude --bare -p "$(cat prompt.txt)" --permission-mode dontAsk --allowedTools "Read,Grep,Glob" --max-turns 15 --max-budget-usd 0.50 --output-format json > result.json
```

然后判成败：

```bash
jq -e '.is_error | not' result.json > /dev/null || { jq -r '.subtype' result.json; exit 1; }
```

CI 环境的三条硬要求：

| 要求 | 怎么做 |
| --- | --- |
| 认证 | `ANTHROPIC_API_KEY` 存 secret，或 `claude setup-token` 生成的长期令牌存 `CLAUDE_CODE_OAUTH_TOKEN` |
| 可复现 | `--bare`，别让宿主机的 `~/.claude/` 影响结果 |
| 有边界 | `--permission-mode dontAsk` + `--allowedTools` + `--max-turns` + `--max-budget-usd` |

**组织级共享用 API key，不用 OAuth 令牌。** `claude setup-token` 生成的令牌绑定在跑这条命令的那个人的订阅上，多仓库共享的 secret 应该用 Console 的 API key。

### GitHub Actions 官方 Action

不想手搓的话，官方有现成的 [`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action)。它建立在 Agent SDK 之上，能力是"在 PR / issue 评论里 `@claude`，它分析、改代码、推 commit"，也能在任意 GitHub 事件上按你给的提示词自动跑。

最省事的装法是在仓库里跑 `/install-github-app`：它会装 GitHub App、配好认证 secret、推一个带 workflow 文件的分支给你 review。手动装则是把官方仓库 `examples/claude.yml` 拷进 `.github/workflows/`。

secret 命名约定：API key 存 `ANTHROPIC_API_KEY`，订阅令牌存 `CLAUDE_CODE_OAUTH_TOKEN`，workflow 里对应传给 `anthropic_api_key` 或 `claude_code_oauth_token` 输入项。

**`@claude` 这类 workflow 会执行来自 PR 的内容。** 任何人能评论的地方，就是提示注入的入口。**给它的权限按最小来**，别在能推 main 的 workflow 上开放外部触发。

## Agent SDK：什么时候需要它

`claude -p` 已经能覆盖大部分自动化。**Agent SDK 是同一个 harness 的库形态**，给你 CLI 给不了的东西：工具调用前回调你的代码做审批、原生消息对象与类型安全、把会话转录持久化到 S3 / Redis、在自己的服务里多租户跑 Agent。反过来，只要"跑完拿 JSON"就够，或者你用的是 Python / TypeScript 以外的语言，`claude -p` 才是对的。

```bash
pip install claude-agent-sdk
```

```bash
npm install @anthropic-ai/claude-agent-sdk
```

**SDK 自带二进制，通常不用单独装 Claude Code。** 两个例外：① pip 装到源码分发包而不是平台 wheel 时（比如 ARM64 Windows），需要单独装 Claude Code，SDK 会从 `PATH` 找；② TypeScript SDK 的二进制走 npm 可选依赖，`npm ci --omit=optional` 会跳过它。

### 三个别搞混的东西

名字很像，是三个不同的产品：

| 名字 | 是什么 | 谁跑循环 | 谁提供部署 |
| --- | --- | --- | --- |
| **Agent SDK**（`claude-agent-sdk`） | Claude Code 打包成库，自带 Read/Write/Edit/Bash/Grep/WebSearch + MCP + 子 Agent | SDK | **你** |
| **Tool Runner**（`client.beta.messages.tool_runner`） | Anthropic API SDK 里的一个 helper，只跑**你自己定义的工具**的循环。没有内置工具、没有文件访问 | SDK | **你** |
| **Managed Agents** | 服务端托管的有状态 Agent，Anthropic 跑循环**并且**托管每会话的容器 | Anthropic | **Anthropic** |

想要开箱带文件和 shell 能力的编码 / 运维 Agent 用 **Agent SDK**；只想给模型接几个自己的函数用 **Tool Runner**；完全不想管基础设施、还要定时触发用 **Managed Agents**；想彻底掌控循环或者学原理，[自己写](/05-agent/agent-anatomy)。

**别拿 Claude Code 的订阅额度对外提供服务。** 官方明确写了：未经批准，第三方开发者不得为自己的产品（包括基于 Agent SDK 构建的 Agent）提供 claude.ai 登录或使用其额度。对外产品用 API key 认证。

## 常见问题

::: details `-p` 里能用斜杠命令和 Skills 吗
能。在提示词字符串里写 `/skill-name`，Claude Code 会先展开再执行。

只能在终端界面跑的内置命令（如 `/login`）用不了。`/model`、`/effort`、`/fast`、`/color`、`/rename` 可以带参数用，比如 `/model sonnet`。改设置用 `/config key=value`，比如 `/config thinking=false`。
:::

::: details 想跟踪子 Agent 在干什么
子 Agent 的消息在 `stream-json` 流里以 `parent_tool_use_id` 非 `null` 的 `assistant` / `user` 消息出现。

默认只发子 Agent 的 `tool_use` 和 `tool_result` 块。要连文本和思考块一起发，加 `--forward-subagent-text` 或设 `CLAUDE_CODE_FORWARD_SUBAGENT_TEXT`。嵌套的子 Agent 也会转发，顺着 `parent_tool_use_id` 能重建整棵树。
:::

::: details 一台机器上怎么并行跑多个任务
每个任务给独立的工作目录（或用 `--worktree`），各自记自己的 `session_id`。

要更省事的话用后台会话：`claude --bg "<prompt>"` 立即返回，`claude agents --json` 打印所有活动会话为 JSON 数组（**不需要 TTY**），`claude logs <id>` 看输出，`claude stop <id>` 停止。
:::

## 接下来

- [模块 8 · 任务派发](/08-fleet/dispatch) — 把这一章的调用方式组装成编队
- [沙箱与隔离](/09-production/sandbox) — 无人值守之前必须做的隔离
- [记忆与配置](/05-agent/claude-code-config) — `--allowedTools` 背后的权限规则语法
- [OpenClaw 架构解析](/05-agent/openclaw-architecture) — 另一半 worker，走 HTTP 而不是命令行
