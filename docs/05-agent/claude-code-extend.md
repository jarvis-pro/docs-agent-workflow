# Claude Code 扩展机制

> **最后实测**：2026-08-31 · **对应版本**：Claude Code `2.1.247`

Claude Code 有五种扩展方式，功能有重叠，用错了会很别扭。先看这张选型表，再看具体写法。

| 你想要 | 用 | 什么时候进上下文 |
| --- | --- | --- |
| 一段总要遵守的约定 | **CLAUDE.md / rules** | 每次会话（或碰到匹配文件时） |
| 一套按需触发的操作规程 | **Skill** | 你 `/name` 调用，或模型判断相关时 |
| 一个手动触发的固定动作 | **斜杠命令**（或带 `disable-model-invocation` 的 Skill） | 你敲 `/name` 时 |
| 在某个时刻**强制**跑一段代码 | **Hook** | 不进上下文，由 Claude Code 直接执行 |
| 把脏活丢出去、不污染主上下文 | **Subagent** | 独立上下文窗口 |
| 接外部系统（数据库、Jira、浏览器） | **MCP** | 工具列表进上下文，结果按需 |

::: tip 一句话判据
**Skill 是给模型看的、Hook 是给程序执行的。**

"提醒 Claude 提交前跑测试" → Skill 或 CLAUDE.md，它可能不听。
"提交前必须跑测试，不跑就拦住" → `PreToolUse` hook，它没得选。
:::

## Skills

Skill 是一个**目录 + 一个 `SKILL.md`**。前面是 YAML frontmatter 告诉模型什么时候用它，后面是 Markdown 正文，也就是被调用时注入的指令。

### 最小例子

建目录 `~/.claude/skills/summarize-changes/`，写 `SKILL.md`：

```markdown
---
description: 总结未提交的改动并标出风险点。用户问"我改了什么"、要 commit message、或让你 review diff 时使用。
---

## 当前改动

!`git diff HEAD`

## 你的任务

用两三个要点总结上面的改动，然后列出你注意到的风险：缺少的错误处理、
硬编码的值、需要跟着改的测试。如果 diff 是空的，就说没有未提交的改动。
```

调用方式两种：直接敲 `/summarize-changes`，或者问一句"我改了啥"让模型自己判断。

### 发现机制

**目录名就是命令名**，`frontmatter.name` 只是列表里的显示标签（插件 Skill 除外）。

| 位置 | 路径 | 作用范围 |
| --- | --- | --- |
| 个人 | `~/.claude/skills/<name>/SKILL.md` | 你的所有项目 |
| 项目 | `.claude/skills/<name>/SKILL.md` | 仅本项目 |
| 插件 | `<plugin>/skills/<name>/SKILL.md` | 插件启用的地方 |
| 企业 | 托管设置下发 | 全组织 |

重名时的解析顺序：**企业 > 个人 > 项目**。插件 Skill 走 `plugin-name:skill-name` 命名空间，不会冲突。任意层级的 Skill 都能覆盖同名的内置 Skill，但覆盖不了内置 Skill 的**别名**。

**嵌套 Skills 让 monorepo 的包自带能力。** 工作目录下面的 `.claude/skills/` 也会被发现——Claude 读写某个子目录里的文件时，那个子目录的 Skills 就可用了。重名时两个都在：`apps/web/.claude/skills/deploy/` 以 `apps/web:deploy` 的限定名出现，敲 `/deploy` 仍走项目根那个。

### frontmatter 常用字段

完整字段表很长，实际常用的是这些：

| 字段 | 作用 |
| --- | --- |
| `description` | **最重要的一个**。模型靠它决定要不要自动加载。把关键用例写在最前面——`description` 加 `when_to_use` 合起来在列表里**截断到 1536 字符** |
| `when_to_use` | 补充触发场景、示例请求。计入上面那个 1536 字符上限 |
| `disable-model-invocation` | `true` = 模型不会自动加载，只能你 `/name` 手动触发 |
| `allowed-tools` | 调用这个 Skill 的**那一轮**里免批准的工具。下一条消息就失效 |
| `disallowed-tools` | 这个 Skill 活跃期间从工具池里移除的工具 |
| `context` / `agent` | `context: fork` = 在独立的子 Agent 上下文里跑；`agent` 指定用哪种 |
| `background` | 只在 `context: fork` 下有效。`false` = 当轮等结果，默认 `true` 后台跑 |
| `model` / `effort` / `user-invocable` / `argument-hint` | 活跃时的模型与思考强度；`user-invocable: false` 只让模型调；补全参数提示 |
| `paths` | glob 模式，限制只在处理匹配文件时自动激活 |

::: warning frontmatter 必须从文件第一行开始
开头的 `---` 不是文件第一行的话，Claude Code 会把**整个文件连同 `---` 当作正文**，frontmatter 完全失效。

另外布尔值除了 `true`/`false`，也接受 `yes`/`no`/`on`/`off`/`1`/`0`，大小写不敏感。
:::

### 动态注入：Skill 最有用的特性

`` !`命令` `` 会在内容发给模型**之前**执行，输出替换掉占位符——模型拿到的是真实数据，不是命令本身。多行命令用 ` ```! ` 开头的代码块。

```markdown
---
name: pr-summary
description: 总结一个 PR 的改动
context: fork
allowed-tools: Bash(gh *)
---

## PR 上下文
- diff：!`gh pr diff`
- 评论：!`gh pr view --comments`
- 改动文件：!`gh pr diff --name-only`

## 你的任务
总结这个 PR……
```

::: danger 注入命令失败会中止整个 Skill
默认 bash 下**任何非零退出码都算失败**，整个 Skill 调用被中止，模型连内容都看不到，只显示 `Shell command failed for pattern "..."`。

有一个豁免：搜索比对类命令（`grep`、`git diff` 等）退出码 1 当正常结果注入，2 及以上仍然失败。

**预期会非零退出的命令要加 `|| true`**——比如一个"发现问题就 exit 1"的检查脚本。

注入命令还**从不弹权限提示**：权限检查返回非 allow（包括本该问你的 ask 规则）时直接中止，用 `allowed-tools` 预先放行。
:::

### 可用的字符串替换

| 变量 | 含义 |
| --- | --- |
| `$ARGUMENTS` | 调用时传的全部参数 |
| `$0` `$1` … | 按位置取参数（`$ARGUMENTS[N]` 的简写） |
| `${CLAUDE_SKILL_DIR}` | 这个 `SKILL.md` 所在目录。**引用随 Skill 打包的脚本必须用它**，否则工作目录一变就找不到 |
| `${CLAUDE_PROJECT_DIR}` | 项目根目录 |
| `${CLAUDE_SESSION_ID}` / `${CLAUDE_EFFORT}` | 当前 session ID / 思考强度 |

`${CLAUDE_SKILL_DIR}` 和 `${CLAUDE_PROJECT_DIR}` 在**正文和 `allowed-tools` 里的 Bash 规则**中都会替换。两边用同一个变量，Skill 就能无提示地跑自带脚本——比如 `allowed-tools: Bash(${CLAUDE_SKILL_DIR}/scripts/render.sh *)` 配上正文里调同一个路径。

### 正文要短

Skill 一旦加载，**内容会跨轮次留在上下文里**，每一行都是重复的 token 成本。写"做什么"，不写"为什么"和"怎么想的"。

## 自定义斜杠命令

`.claude/commands/deploy.md` 会生成 `/deploy`，和 `.claude/skills/deploy/SKILL.md` 效果一样，两者都能被模型自动调用。区别只是：**Skill 是目录**，可以把参考文档、模板、脚本一起打包；命令是单个文件。

```markdown
---
argument-hint: <issue-number>
---

!`gh issue view $ARGUMENTS`

读上面的 issue，找到相关代码，实现修复，然后跑测试。
```

存成 `.claude/commands/fix-issue.md`，用 `/fix-issue 123` 调用；个人级的放 `~/.claude/commands/`。

命令仍然完整支持，但官方建议**新增内容优先写成 Skill**。**同名时 Skill 优先于命令。**

## Hooks

Hook 是**由 Claude Code 而不是模型执行的**——这是它和 Skill 的根本区别。模型不能忽略 hook。

### 配置的三层结构

```
hooks
 └─ 事件（PreToolUse / Stop / SessionStart …）
     └─ 匹配组（matcher：只对 Bash 触发）
         └─ 处理器（command / http / mcp_tool / prompt / agent）
```

写在 `settings.json` 里：

```json
{
  "hooks": {
    "PreToolUse": [
      {
        "matcher": "Bash",
        "hooks": [
          {
            "type": "command",
            "if": "Bash(rm *)",
            "command": "${CLAUDE_PROJECT_DIR}/.claude/hooks/block-rm.sh",
            "args": []
          }
        ]
      }
    ]
  }
}
```

`matcher` 先收窄到 Bash 调用，`if` 再收窄到匹配 `rm *` 的子命令，两层都命中才会启动脚本。

对应的 `.claude/hooks/block-rm.sh`（记得 `chmod +x`）从 **stdin** 读事件 JSON，靠 **退出码 + stdout** 回话：

```bash
#!/bin/bash
COMMAND=$(jq -r '.tool_input.command')
if echo "$COMMAND" | grep -q 'rm -rf'; then
  jq -n '{hookSpecificOutput: {hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: "破坏性命令被 hook 拦截"}}'
else
  exit 0   # 不表态，走正常权限流程
fi
```

### 事件

一共三十多个，按触发节奏分成"每会话一次"（`SessionStart` / `SessionEnd`）、"每轮一次"（`UserPromptSubmit` / `Stop` / `StopFailure`）、"每次工具调用"（`PreToolUse` / `PostToolUse`）。实际会用到的：

| 事件 | 什么时候触发 | 典型用途 |
| --- | --- | --- |
| `SessionStart` | 会话开始或恢复 | 注入当前分支、环境信息 |
| `Setup` | `--init-only`，或 `-p` 模式下的 `--init` / `--maintenance` | CI 里的一次性准备 |
| `UserPromptSubmit` | 你提交提示词后、模型处理前 | 注入上下文；**可以拒绝这条提示** |
| `PreToolUse` | 工具执行前 | **拦截危险操作**、二次校验 |
| `PermissionRequest` | 需要权限决定时 | 自动回答权限提示 |
| `PostToolUse` | 工具成功后 | **改完文件自动格式化**、跑 lint |
| `SubagentStart` / `SubagentStop` | 子 Agent 起止 | 计量、审计 |
| `Stop` | 模型答完一轮 | **跑测试并在失败时逼它继续** |
| `PreCompact` / `PostCompact` | 上下文压缩前后 | 保存关键状态 |
| `SessionEnd` | 会话结束 | 清理、上报 |

**`SessionEnd` 的超时预算只有 1.5 秒**，所有 `SessionEnd` hook 共享。显式设了更长的 `timeout` 预算会跟着抬，最多 60 秒。别在这里做慢活。

### matcher 的三种解析方式

`matcher` 怎么被解析，取决于它含哪些字符：

| matcher 值 | 解析成 | 例子 |
| --- | --- | --- |
| `"*"`、`""`、省略 | 全匹配 | 每次事件都触发 |
| 只含字母数字 `_` `-` 空格 `,` `\|` | 精确字符串，或用 `\|` / `,` 分隔的精确列表 | `Bash`；`Edit\|Write`；`Edit, Write` |
| 含任何其他字符 | **JavaScript 正则，不锚定** | `^Notebook`；`mcp__memory__.*` |

**正则是不锚定的**

`Edit.*` 会同时匹配 `Edit` 和 `NotebookEdit`。要精确匹配就写 `^Edit$`。

### 处理器类型

| `type` | 做什么 |
| --- | --- |
| `command` | 跑 shell 命令，stdin 收 JSON，退出码 + stdout 回话 |
| `http` | POST 到一个 URL，响应体用同样的 JSON 格式回话 |
| `mcp_tool` | 调一个已连接的 MCP 服务器上的工具 |
| `prompt` | 发给模型做单轮判断，返回 JSON 决定 |
| `agent` | 起一个子 Agent，能用 Read / Grep / Glob 核实后再决定（实验性） |

### 退出码

| 退出码 | 含义 |
| --- | --- |
| `0` | 成功。想做结构化控制就在 stdout 打 JSON |
| `2` | **阻断**。`PreToolUse` 拦工具调用，`UserPromptSubmit` 拒绝提示词 |
| 其他 | 非阻断错误，动作照常进行 |

**退出码 2 是唯一 JSON 覆盖不了的结果**

即使你同时打了 `permissionDecision: "allow"` 的 JSON，退出 2 照样阻断。

反过来，退出 0 时 stderr **只进调试日志，模型看不见**。想让模型看到 `PostToolUse` 的警告，得退出 2。

### 常用字段

| 字段 | 说明 |
| --- | --- |
| `type` | 必填 |
| `if` | 用权限规则语法二次过滤，如 `"Bash(git *)"`。**只在工具类事件上生效**，其他事件上带了 `if` 的 hook 永远不跑 |
| `timeout` | 秒。默认 `command`/`http`/`mcp_tool` 600，`prompt` 30，`agent` 60 |
| `async` / `asyncRewake` | 后台跑不阻塞；`asyncRewake` 还会在退出码 2 时唤醒 Claude，把 stderr 作为系统提醒给它 |
| `args` | 有它就是 **exec form**：`command` 当可执行文件直接 spawn，没有 shell 参与 |

**`args` 决定有没有 shell。** 带 `args` 走 exec form——每个元素原样当一个参数，`${CLAUDE_PLUGIN_ROOT}` 这类占位符当纯字符串替换，引号、`$`、反引号都不被解释；**引用了路径占位符就该带 `args`**。不带 `args` 走 shell form，能用管道、`&&`、重定向、glob。

### hook 能放在哪

| 位置 | 作用范围 | 能否共享 |
| --- | --- | --- |
| `~/.claude/settings.json` | 你的所有项目 | 否 |
| `.claude/settings.json` / `.local.json` | 单个项目 | 前者可提交，后者不行 |
| 插件 `hooks/hooks.json` | 插件启用处 | 是，随插件分发 |
| Skill frontmatter | Skill 被调用后的整个会话 | 是 |
| Subagent frontmatter | 那个子 Agent 运行期间 | 是 |

托管策略设置则是组织范围。Hook 条目跨层级**合并**而不是覆盖。同一个处理器在多个设置文件里重复定义只跑一次，但插件和 Skill 里的同名处理器算独立的。

::: danger hook 拿到的是你的完整环境
Hook 以 Claude Code 的环境和当前目录运行，等于你的用户权限。**别把不受信任的 hook 配置提交进共享仓库**，也别在 `-p` 模式下进陌生目录——`-p` 会跑项目 `.claude/settings.json` 里的 hooks 并连上 `.mcp.json` 里的服务器，**没有工作区信任对话框**。用 `--bare` 跳过。
:::

## Subagents

子 Agent 是**独立上下文窗口 + 自己的系统提示 + 自己的工具集**。主对话只拿回一段摘要。

### 定义

`.claude/agents/code-reviewer.md`：

```markdown
---
name: code-reviewer
description: 审查代码质量与最佳实践。改完一批代码后主动调用。
tools: Read, Glob, Grep
model: sonnet
---

你是代码审查员。分析给定的代码，就质量、安全、最佳实践给出
具体可执行的反馈。不要改代码，只报告问题和建议。
```

frontmatter 只有 `name` 和 `description` 是必填的。正文是这个子 Agent 的**系统提示**——它只收到这段提示加基本环境信息，**不含 Claude Code 的完整系统提示**。

### 作用域与优先级

优先级从高到低：托管设置 → `--agents` CLI 参数 → `.claude/agents/`（当前项目）→ `~/.claude/agents/`（所有项目）→ 插件 `agents/`。

**身份来自 `name`，不是文件名**

两个目录都会**递归扫描**，可以按 `agents/review/`、`agents/research/` 分类组织。子目录路径不影响标识，`name` 才是。`name` 里不能有 `:`（那是插件命名空间的保留字符），有的话文件不会被加载。

### 常用 frontmatter

| 字段 | 说明 |
| --- | --- |
| `name` | 必填。小写字母加连字符。Hooks 收到的 `agent_type` 就是它 |
| `description` | 必填。**Claude 靠它决定何时委派**，写清楚 |
| `tools` / `disallowedTools` | 可用工具（省略则继承全部）与要剔除的工具。列表里一个都解析不出工具的话，子 Agent 会启动失败 |
| `model` | `sonnet` / `opus` / `haiku` / `fable` / 完整 model ID / `inherit` |
| `permissionMode` | `default` / `acceptEdits` / `auto` / `dontAsk` / `bypassPermissions` / `plan` |
| `maxTurns` | 轮次上限。撞上限时输出被标记为 partial，Claude 可以恢复它继续 |
| `skills` / `mcpServers` | 启动时预加载的 Skills（注入**完整内容**）与可用的 MCP 服务器 |
| `isolation` | 设 `worktree` 给它一份独立的仓库副本 |

**description 的总量有上限**

所有自定义子 Agent 的 `description` 加起来超过 15000 token，启动时会警告。**把细节写进正文（只在那个子 Agent 运行时才加载），description 保持一句话。**

### 什么时候用

| 用主对话 | 用子 Agent |
| --- | --- |
| 需要反复来回、迭代打磨 | 任务产出大量你不需要留在上下文里的输出 |
| 多个阶段共享大量上下文 | 想强制某些工具限制或权限 |
| 快速的小改动 | 工作自成一体，能用一段摘要交付 |
| 在意延迟（非 fork 的子 Agent 要从零收集上下文） | |

**想要"可复用的提示词"而不是隔离上下文，用 Skill。** Skill 在**主对话上下文**里跑，子 Agent 在**隔离上下文**里跑。判据就是这个：你要的是复用一段指令，还是要把噪音挡在外面。

### 嵌套与并发的两个上限

- **嵌套深度**默认 3 层。到限之后 Claude Code 会把 `Agent` 工具从子 Agent 手里收走。改 `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH`，设 `1` 关闭嵌套。
- **并发数**默认 20。超了再起会报 `Concurrent subagent limit reached`。改 `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS`。

::: danger 嵌套子 Agent 是账单放大器
3 层嵌套、每层能起 20 个，理论上一次任务能同时跑几百个模型调用。跑无人值守任务前，把这两个上限调到你能接受的范围，并配上 `--max-budget-usd`（见 [Headless 与 SDK](/05-agent/claude-code-headless)）。
:::

## MCP：接外部系统

前面四种扩展都在 Claude Code 内部。要接数据库、Jira、Slack、浏览器这类外部系统，走 **MCP**。

加一个 stdio 服务器：

```bash
claude mcp add my-server -e API_KEY=xxx -- npx my-mcp-server
```

加一个 HTTP 服务器：

```bash
claude mcp add --transport http sentry https://mcp.sentry.dev/mcp
```

`claude mcp list` 看已配置的。MCP 工具在权限规则里的名字形如 `mcp__<server>__<tool>`，比如 `"allow": ["mcp__github__get_*"]`、`"deny": ["mcp__*"]`。

**allow 规则里的通配符必须锚定到具体服务器。** allow 只接受**字面 `mcp__<server>__` 前缀之后**的通配符，服务器名那一段不能带通配。`mcp__puppeteer__*` 有效；`"mcp__*"`、`"*"` 这类无锚定的 allow 会被跳过并告警，什么都放行不了。deny 和 ask 没有这个限制，`mcp__*` 可以一把全禁。另外设置文件里带括号的 `mcp__` 规则会被跳过——要按参数匹配 MCP 工具只能用 `--disallowedTools`。

MCP 的协议原理、传输与鉴权、怎么挑服务器、怎么自己写一个，见[模块 6](/06-mcp/)。Claude Code 侧的完整配置见 [MCP 客户端配置](/06-mcp/clients)。

## 排障

| 症状 | 先查 |
| --- | --- |
| Skill 不触发 | `description` 是不是没写清"什么时候用"；有没有被 `disable-model-invocation` 挡住；`/context` 看它在不在候选列表 |
| Skill 触发太频繁 | `description` 太宽泛；加 `paths` 限制作用范围 |
| Hook 不跑 | matcher 拼写；`if` 是不是加在非工具类事件上（那样永远不跑）；`/hooks` 菜单看加载情况 |
| 子 Agent 加载不到 | 新建的 `agents` 目录需要重启；`name` 里有没有 `:` |
| 全都不生效 | `claude --safe-mode` 对照，然后 `claude doctor` 看有没有 JSON 报错 |

::: details Skill / 子 Agent 改完什么时候生效
`~/.claude/agents/` 和 `.claude/agents/` 是被监听的，改文件几秒内生效，下次委派就用新定义。

三种情况仍需重启：① 会话启动时那个 `agents` 目录还不存在；② `--add-dir` 加进来的目录不被监听；③ 用了 `--disable-slash-commands` 启动的会话完全不监听。
:::

::: details 想禁止 Skill 里的 shell 注入
设置里加 `"disableSkillShellExecution": true`。用户、项目、插件、附加目录来源的 Skill 和自定义命令里，每条注入命令会被替换成 `[shell command execution disabled by policy]`。内置和托管 Skill 不受影响。

放在托管设置里用户覆盖不了，这是它最合适的位置。
:::

## 接下来

- [Headless 与 SDK](/05-agent/claude-code-headless) — 被 n8n 和 CI 调用
- [MCP 客户端配置](/06-mcp/clients) — 接外部工具的完整配置
- [多 Agent 协作模式](/05-agent/multi-agent) — 子 Agent 之上的编排模式
- [OpenClaw Skills 开发](/05-agent/openclaw-skills) — 对照着看，两边的 Skill 概念很像但机制不同
