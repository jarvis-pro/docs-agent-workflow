# Claude Code：当作 Agent 运行时

> **最后实测**：2026-08-31 · **对应版本**：Claude Code `2.1.247`

大部分人把 Claude Code 当"终端里的编程助手"用。这没错，但漏掉了对本手册最重要的那一半：**它是一个可以被程序调用的通用 Agent 运行时**。

一条命令就能非交互地跑一整个 Agent 循环、返回结构化 JSON、退出。这意味着 n8n 的 Execute Command 节点、一个 cron、一段 CI 脚本，都能把它当 worker 使唤。做机器编队的时候，它是最顺手的执行单元。

这一章讲清楚它是什么、怎么装、怎么用、边界在哪。程序调用的部分单独放在 [Headless 与 SDK](/05-agent/claude-code-headless)。

## 它到底是什么

用[上一章](/05-agent/agent-anatomy)的话说：Claude Code 是**别人替你写好的那个 while 循环**，外加一整套你不想自己写的东西。

```
你的一句话
    │
    ▼
┌───────────────────────────────────────────────────────────┐
│                    Claude Code（agentic harness）          │
│                                                           │
│   上下文装配         Agent 循环          准入控制            │
│   ┌──────────┐    ┌───────────┐     ┌──────────────┐      │
│   │CLAUDE.md │    │ 调模型    │     │ 权限模式      │      │
│   │Skills    │───▶│ 执行工具  │────▶│ allow/deny   │      │
│   │Rules     │    │ 塞回结果  │     │ Hooks 拦截    │      │
│   │auto memory│   │ 自动压缩  │     │ 保护路径      │      │
│   └──────────┘    └─────┬─────┘     └──────┬───────┘      │
│                         │                  │              │
│   ┌─────────────────────▼──────────────────▼───────────┐  │
│   │  工具层                                             │  │
│   │  文件 Read/Edit/Write · 执行 Bash · 搜索 Grep/Glob   │  │
│   │  网络 WebSearch/WebFetch · 子 Agent · MCP 工具       │  │
│   └────────────────────────────────────────────────────┘  │
└───────────────────────────────────────────────────────────┘
    │
    ▼
文件被改了 / 命令跑了 / 一段结论
```

官方把这层叫 **agentic harness**：模型负责推理，harness 负责给它工具、管上下文、控执行环境。

### "编程工具"是个误导性的标签

Claude Code 能做的事，本质上是**任何你能从命令行做的事**。它的强项碰巧在代码上（因为工具集是围绕文件和 shell 设计的），但真实用法远不止：

| 任务类型 | 为什么它合适 |
| --- | --- |
| 改代码、修 bug、写测试 | 主场，不用解释 |
| 批量处理文件：改格式、提数据、重命名 | Glob + Read + Edit 的组合，比写脚本快 |
| 分析日志找异常 | Bash + Grep，能自己决定下一步查什么 |
| 写/维护文档（比如这个站） | 文件读写 + 网络检索 + 自我校验 |
| 定时巡检：跑健康检查、看监控、发结论 | Headless + cron |
| 编队里的技术型 worker | 被 n8n 调，干完返回 JSON |

它不擅长的：**长期常驻、事件驱动、多渠道接入**。你没法让它守在那里等 Telegram 消息——那是 OpenClaw 的活。分工见本章末尾。

## 安装

官方脚本装的是原生二进制，不依赖 Node：

```bash
curl -fsSL https://claude.ai/install.sh | bash
```

Windows PowerShell：

```powershell
irm https://claude.ai/install.ps1 | iex
```

macOS 也可以用 Homebrew：

```bash
brew install --cask claude-code
```

**Homebrew 装的不会自动更新**

两个 cask 对应两条发布通道：`claude-code` 跟 stable（大约落后一周，会跳过有严重回归的版本），`claude-code@latest` 跟 latest。**两者都不自动更新**，得自己 `brew upgrade`。

脚本安装的版本带后台自动更新。想关掉设 `DISABLE_AUTOUPDATER=1`。

装完验证：

```bash
claude --version
```

装特定版本或重装原生二进制：

```bash
claude install stable
```

### 登录

```bash
claude auth login
```

订阅账号（Pro / Max / Team）和 Console API key 两条路都走这里，`--console` 强制走 Console 计费。查状态：

```bash
claude auth status
```

这条命令输出 JSON，**登录返回 0、未登录返回 1**——脚本里可以直接拿来判断。

**给脚本和 CI 用的长期令牌**

```bash
claude setup-token
```

生成一个长期 OAuth 令牌，打印到终端但**不落盘**。需要订阅账号。CI 里把它存成 secret，比塞 API key 更贴合订阅计费。

## 基本交互

在你要工作的目录里起一个会话：

```bash
claude
```

带初始提示词直接开工：

```bash
claude "把 src/parser.ts 里的错误处理补齐"
```

会话里常用的几个键：

| 操作 | 作用 |
| --- | --- |
| `Shift+Tab` | 循环切换权限模式（下一节） |
| `Ctrl+E` | 在 Bash 权限提示上展开命令解释（做什么、为什么、风险等级） |
| `Esc` | 打断当前动作 |
| `/` | 调出命令与 Skills 菜单 |
| `/context` | 看当前上下文里装了什么（CLAUDE.md、Skills、工具都算） |
| `/permissions` | 查看和编辑权限规则 |
| `/doctor` | 完整体检，能顺手修问题 |
| `/resume` | 切换到另一个会话 |

**先跑 `/context`**

新接手一个项目时，`/context` 告诉你 Claude 实际"看见"了什么——哪些 CLAUDE.md 加载了、哪些 Skill 在候选里、启动上下文占了多少。配置不生效时这是第一个该看的地方。

## 权限模式

**这是使用 Claude Code 最需要搞准的一件事。** 它决定了 Agent 在你机器上能自己干多少事。

一共六种模式。注意 CLI 里显示的名字和配置文件里写的值**不完全一样**——Manual 模式的配置值是 `default`：

| 配置值 | 界面名 | 不问就干的事 | 适合 |
| --- | --- | --- | --- |
| `default`（别名 `manual`） | Manual | 只有只读操作 | 敏感工作、不熟的代码，你想逐条过目 |
| `acceptEdits` | Accept Edits | 只读 + 文件编辑 + `mkdir` `touch` `rm` `rmdir` `mv` `cp` `sed` | 你打算事后用 `git diff` 一起看 |
| `plan` | Plan | 只读探索，**不改源码**，直到你批准计划 | 动手前先摸清楚 |
| `auto` | Auto | 几乎所有事，但由一个**分类器模型**在后台逐条审 | 长任务、不想被打断 |
| `dontAsk` | Don't Ask | 只有预先允许的 | **CI / 无人值守脚本** |
| `bypassPermissions` | Bypass | 全部，不问 | **只在容器 / VM 里** |

启动时指定：

```bash
claude --permission-mode plan
```

::: warning `auto` 是个分类器，不是"关掉检查"
`auto` 模式下有第二个模型在审每一个动作，专门拦：下载并执行代码（`curl | bash`）、把敏感数据发到外部端点、生产部署与迁移、云存储批量删除、授予 IAM/仓库权限。它信任你的工作目录和**会话启动时**就配好的 git remote；会话中途 `git remote add` 加的远端不被信任。

它减少提示，**不等于安全**。用它跑你信得过大方向的任务，别拿它替代对敏感操作的复核。
:::

::: danger `bypassPermissions` 的真实含义
它跳过所有权限提示，**包括对保护路径的写入**（`.git`、`.claude`、`.bashrc`、`.npmrc` 这一类）。官方的话是：只在容器、VM、无网络的沙箱里用。

几条硬规则：
- Linux / macOS 上以 root 或 sudo 运行时，Claude Code **直接拒绝启动**这个模式。
- 没有以这个模式启动的会话，**中途切不进去**。
- 首次在交互式会话启用会弹一次免责对话框，接受后记进用户设置。`-p` 模式下不弹框。
- 它对提示注入**零防护**。想要"提示少但有背景检查"，用 `auto`，不是这个。

沙箱怎么搭见[沙箱与隔离](/09-production/sandbox)。
:::

### 无论哪个模式都不会自动放行的事

这几类动作，六种模式（含 `bypassPermissions`）一律要么问你要么拒绝：

- 命中你显式写的 `ask` 规则的工具
- 需要用户交互的工具：内置 `AskUserQuestion`，以及标了 `requiresUserInteraction` 的 MCP 工具
- 针对**关键路径**的 `rm` / `rmdir`

"关键路径"包括：文件系统根、根的任意直接子目录（`/usr`、`/etc`…）、你的家目录、Windows 盘符根、**你的工作目录及其各级父目录**。而且藏进 `$(...)`、反引号、`<(...)` 里也躲不过检查——`echo "$(rm -rf ~)"` 一样会被拦。

::: tip 这道保险栓 allow 规则也解不开
`permissions.allow` 里写什么都不能让关键路径的 `rm` 自动通过，`PreToolUse` hook 返回 `"allow"` 也不行。这是专门防模型犯错的断路器。在 `dontAsk` 模式下它是直接拒绝。
:::

模式只是**基线**，上面还能叠 allow / deny / ask 规则。规则写法见[记忆与配置](/05-agent/claude-code-config)。

## 工作目录：Agent 的活动范围

Claude Code 的边界感来自"工作目录"这个概念。你在哪个目录敲的 `claude`，那里就是根。

| 概念 | 是什么 |
| --- | --- |
| 工作目录 | 你启动 `claude` 的目录。只读操作在这里面不需要批准 |
| 附加目录 | `--add-dir` 或会话里 `/add-dir` 加进来的额外目录，同等对待 |
| 项目根 | 通常是 git 仓库根。权限批准、`.claude/` 配置都以它为准 |

加额外目录：

```bash
claude --add-dir ../shared-config
```

::: warning 附加目录给的是文件访问权，不是配置
`--add-dir` 加进来的目录，它的 `.claude/skills/` 和 `.claude/agents/` 会加载，但 **`CLAUDE.md` 默认不加载**。要加载得显式开：

```bash
CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD=1 claude --add-dir ../shared-config
```
:::

### 用 worktree 隔离并行会话

同一个仓库跑多个会话会互相踩。用 git worktree 隔离：

```bash
claude --worktree
```

每个会话拿到自己的一份仓库副本，改动不冲突。子 Agent 也能设 `isolation: worktree` 单独隔离。

## 会话管理

会话（session）是对话的连续性单位，持续写到本地转录文件。

| 命令 | 作用 |
| --- | --- |
| `claude --continue` | 续上当前目录最近一个交互式会话 |
| `claude --resume` | 打开会话选择器 |
| `claude --resume <session-id>` | 按 ID 恢复指定会话 |
| `claude --resume <name>` | 按名字恢复 |
| `claude --fork-session` | 恢复时新建一个 session ID，不覆盖原来的 |
| `claude -n "<name>"` | 给会话起个显示名 |
| `/resume` | 会话内切换到另一个对话 |

::: warning `-p` 跑出来的会话不在选择器里
`claude -p` 和 Agent SDK 创建的会话**不会**出现在 `--resume` 的选择器里，`claude --continue` 也跳过它们。要接着跑，得**自己记下 session ID** 然后 `claude --resume <id>`。

这个细节在做编队时很关键：想让 worker 记住上下文，就得把第一次调用返回的 `session_id` 存起来。见 [Headless 与 SDK](/05-agent/claude-code-headless)。
:::

恢复会话时会带回来的东西：完整对话历史（含工具调用与结果）、模型、`--agent` 指定的 Agent 身份、权限模式（终端恢复时）、未过期的定时任务。

**不会**带回来的：`--mcp-config`、`--settings`、`--plugin-dir`、`--fallback-model`、`--add-dir`。这些启动参数**恢复时要重新传一遍**。`settings.json` 这类配置文件是每次启动重读的，不用管。

**从任意目录按 ID 恢复**

`claude --resume <session-id>` 现在会先在当前项目和它的 worktree 里找，找不到再扫本机其他项目。所以派发脚本不用记住 worker 当时在哪个目录跑的。

## 后台会话

要一个任务在后台跑、你先去干别的：

```bash
claude --bg "跑完整个测试套件，把失败的都修了"
```

立刻返回，用 `claude agents` 打开总览面板管理。相关命令：

```bash
claude agents --json
```

打印所有活动会话为 JSON 数组，**不需要 TTY**——脚本里可以直接消费。其他：`claude attach <id>` 接管、`claude logs <id>` 看输出、`claude stop <id>` 停止、`claude respawn <id>` 重启。

## 与 OpenClaw 怎么分工

两个都装是常态。差别不在"谁更强"，在**触发方式**：

| | Claude Code | OpenClaw |
| --- | --- | --- |
| **形态** | 任务型进程，跑完就退 | 常驻守护进程 |
| **触发** | 你敲命令、脚本调、CI 跑 | 消息进来、定时器到点、事件到达 |
| **入口** | 终端、`-p`、Agent SDK | Telegram / 飞书 / 微信 / HTTP API |
| **模型** | Claude 系 | 任意（本地 Ollama、各家 API） |
| **上下文管理** | 工作目录 + CLAUDE.md 层级 | workspace + Skills 快照 |
| **强项** | 文件操作、代码任务、工具生态成熟 | 渠道多、跨设备节点、事件驱动 |
| **当 worker** | `claude -p`（Execute Command / SSH） | HTTP POST（OpenAI 兼容端点） |

一个务实的组合：

```
              ┌──────────────────────┐
   人 ────────▶  OpenClaw（常驻）     │  ← Telegram / 飞书
              │  接消息、判断意图      │
              └──────────┬───────────┘
                         │ 需要动代码/文件？
                         ▼
              ┌──────────────────────┐
              │  n8n（编排层）        │
              └──────────┬───────────┘
                         │ Execute Command / SSH
                         ▼
              ┌──────────────────────┐
              │  claude -p（干活）    │
              │  改文件、跑测试、提 PR │
              └──────────────────────┘
```

**OpenClaw 当门房和调度员，Claude Code 当工人。** 完整的派发设计见[模块 8 · 任务派发](/08-fleet/dispatch)。

## 常见问题

::: details `claude` 装完找不到命令
安装脚本把二进制放在用户目录下并改 PATH，当前 shell 不会自动生效。开个新终端，或 `source` 一下你的 shell 配置。还不行就跑 `claude doctor`（用完整路径），它会告诉你装到哪了。
:::

::: details 明明配了 CLAUDE.md / settings，行为没变
按顺序排查：① `/context` 看文件到底加载了没；② `/status` 看加载了哪些设置文件；③ `claude doctor` 看有没有 JSON 语法错误被静默跳过。

注意 `-p` 模式下**校验失败的设置文件会被静默忽略**，不弹错误对话框。CI 里配置不生效多半是这个。
:::

::: details 想临时禁用所有自定义配置来排障
```bash
claude --safe-mode
```

关掉 CLAUDE.md、Skills、插件、Hooks、MCP、自定义命令与 Agent、输出风格、主题、键位。管理员下发的 policy 设置仍然生效，认证、模型选择、内置工具、权限系统照常工作。
:::

::: details 每次启动都很慢
启动时要扫 CLAUDE.md、Skills、插件、MCP 服务器。脚本和 CI 里加 `--bare` 跳过这些自动发现，见 [Headless 与 SDK](/05-agent/claude-code-headless)。交互式会话想快，就精简 `~/.claude/` 下的东西，用 `/context` 看谁占得多。
:::

## 接下来

- [记忆与配置](/05-agent/claude-code-config) — CLAUDE.md 层级、settings 优先级、权限规则怎么写
- [扩展机制](/05-agent/claude-code-extend) — Skills / 斜杠命令 / Hooks / Subagents
- [Headless 与 SDK](/05-agent/claude-code-headless) — 让它被程序调用，编队的核心
- [MCP 客户端配置](/06-mcp/clients) — 给它接外部工具
