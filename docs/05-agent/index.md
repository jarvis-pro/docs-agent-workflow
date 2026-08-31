# 模块 5 · AI Agent 运行时

> **最后更新**：2026-08-31

这是整份手册的**执行层**——让机器"自己知道该怎么做"的那一层。

模块 4 的 n8n 负责流程可靠，这一模块负责**自主性**。两者的分工见[工作流 vs Agent](/00-foundations/workflow-vs-agent)。

## 本模块地图

### 通用原理

| 章节 | 讲什么 |
| --- | --- |
| [Agent 解剖](/05-agent/agent-anatomy) | 一个 Agent 循环的代码级实现，理解了这个，所有框架都是变体 |

### OpenClaw —— 开箱即用的个人 Agent

主打"装上就能用"，自带二十多个消息渠道接入，适合当**生活/事务助理**，也能当机器编队里的 worker。

| 章节 | 讲什么 |
| --- | --- |
| [安装部署](/05-agent/openclaw-install) | 各平台安装、Docker、验证、避坑 |
| [架构解析](/05-agent/openclaw-architecture) | Gateway / Clients / Nodes / Channels / Skills 怎么组合 |
| [接入模型](/05-agent/openclaw-models) | 接 Ollama 本地模型、接各家 API、降级链 |
| [消息渠道](/05-agent/openclaw-channels) | Telegram / 飞书 / 微信等，以及配对与权限 |
| [Skills 开发](/05-agent/openclaw-skills) | 写自己的能力包 |
| [权限与沙箱](/05-agent/openclaw-security) | **必读**——默认不沙箱，你得自己开 |
| [运维](/05-agent/openclaw-ops) | 守护进程、日志、升级、多实例 |

### Claude Code —— 可编程的通用 Agent 运行时

主打"能被程序调用"，工作目录概念强，适合当**技术型 worker**。做机器编队时它是最顺手的执行单元。

| 章节 | 讲什么 |
| --- | --- |
| [当作 Agent 运行时](/05-agent/claude-code) | 它不只是编程工具 |
| [记忆与配置](/05-agent/claude-code-config) | CLAUDE.md、settings、权限模式 |
| [扩展机制](/05-agent/claude-code-extend) | Skills / Slash 命令 / Hooks / Subagents |
| [Headless 与 SDK](/05-agent/claude-code-headless) | **编队核心**——被 n8n 和脚本调用 |

### 其他方案

| 章节 | 讲什么 |
| --- | --- |
| [编码 Agent 横评](/05-agent/coding-agents) | opencode / Codex CLI / Gemini CLI / Cline / OpenHands / goose，以及哪几个已经停更 |
| [Agent 开发框架](/05-agent/frameworks) | LangGraph / CrewAI / Pydantic AI / Agno / MAF，以及"要不要用框架"这个前置问题 |
| [多 Agent 协作模式](/05-agent/multi-agent) | 流水线、扇出、评审团、主从 |
| [浏览器与 GUI 自动化](/05-agent/browser-agent) | 让 Agent 操作图形界面 |

## 怎么选：OpenClaw 还是 Claude Code

它们不互斥，很多人两个都装。但主力选哪个取决于你的任务类型：

| | OpenClaw | Claude Code |
| --- | --- | --- |
| **定位** | 个人助理，常驻服务 | 工程 Agent，任务型 |
| **交互入口** | 消息软件（Telegram/飞书/微信…） | 终端、SDK、Headless |
| **强项** | 渠道多、常驻、事件驱动、跨设备节点 | 代码任务、文件操作、工具生态成熟 |
| **模型** | 任意（本地/各家 API） | Claude 系 |
| **上手** | 一条命令装完带引导 | 一条命令装完 |
| **当 worker** | HTTP API 调用，天然支持 | Headless 模式调用 |
| **典型任务** | "帮我订个提醒""看看今天邮件有啥重要的" | "把这个 bug 修了""重构这个模块" |

::: tip 我的建议路线
1. **先装 OpenClaw**，接一个 Telegram bot，用本地或云端模型跑通。你会立刻获得"手机遥控一台机器"的体验，这是最强的正反馈。
2. **再学 Claude Code 的 headless 模式**，因为编队里的重活交给它更合适。
3. 两者通过模块 8 的编排层接起来。
:::

## 一个提前说明的关键事实

::: danger OpenClaw 默认不开沙箱
`agents.defaults.sandbox.mode` 的默认值是 **`off`**。也就是说，装完直接用，Agent 的 `exec`、`write`、`edit` 等工具**直接在你的宿主机上跑**，权限就是运行它的那个用户的权限。

这是个刻意的产品选择（不然开箱体验很差），但你必须知道。同时 `tools.exec.mode` 也要显式配置成 `ask` 或 `allowlist`，否则模型想跑什么命令就跑什么命令。

先读[权限与沙箱](/05-agent/openclaw-security)，再往 Agent 里接任何有价值的东西。
:::

## 接下来

- 没接触过 Agent 内部实现 → [Agent 解剖](/05-agent/agent-anatomy)
- 想直接动手 → [OpenClaw 安装部署](/05-agent/openclaw-install)
