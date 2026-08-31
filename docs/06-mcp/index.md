# 模块 6 · MCP 与工具生态

> **最后实测**：2026-08-31 · **对应版本**：MCP spec `2026-07-28`

模块 5 给了你一个会自己干活的 Agent。这一模块解决的是：**怎么让它干更多的活，而不用每接一个新系统就重写一遍胶水代码**。

## MCP 为什么存在

假设你有 4 个 Agent 运行时（Claude Code、OpenClaw、Cursor、n8n 的 AI Agent 节点），要接 6 个外部系统（GitHub、Postgres、文件系统、Slack、内部工单、浏览器）。

没有统一协议的话，你要写 **4 × 6 = 24** 份集成代码。每份都得自己处理鉴权、错误、schema 描述、结果格式化。换一个运行时，24 份里的 6 份作废。

```
        没有 MCP                            有 MCP
   ┌────┐ ┌────┐ ┌────┐            ┌────┐ ┌────┐ ┌────┐
   │Cldr│ │OpCl│ │ n8n│            │Cldr│ │OpCl│ │ n8n│
   └─┬──┘ └─┬──┘ └─┬──┘            └─┬──┘ └─┬──┘ └─┬──┘
     │ ╲╱   │ ╲╱   │                 └──────┼──────┘
     │ ╱╲   │ ╱╲   │                        │
   ┌─┴──┐ ┌─┴──┐ ┌─┴──┐                ═════╪═════  ← MCP 协议
   │ Git│ │ PG │ │ FS │                     │
   └────┘ └────┘ └────┘              ┌──────┼──────┐
                                   ┌─┴──┐ ┌─┴──┐ ┌─┴──┐
      N × M 份集成                  │ Git│ │ PG │ │ FS │
                                   └────┘ └────┘ └────┘
                                       N + M 份实现
```

MCP 把这个 N×M 问题变成 N+M：每个运行时实现一次**客户端**，每个系统实现一次**服务端**，中间用一份公开协议对接。

官方自己的类比是 **LSP（Language Server Protocol）**——LSP 让"给编辑器加一门语言支持"从 N×M 变成 N+M，MCP 想对"给 AI 应用加一个数据源/工具"做同一件事。

::: danger 2026-07-28 修订是一次大改，网上的教程基本都过期了
这一版把 MCP **变成了无状态协议**：删掉了 `initialize` 握手、删掉了 `Mcp-Session-Id`、删掉了 SSE 断线续传，并且把 **Roots、Sampling、Logging 三个原语标记为废弃**。

也就是说，2026 年 7 月之前写的所有 MCP 中文教程，讲的握手流程、会话管理、sampling 用法，**在当前修订下都不成立**。细节见[协议原理](/06-mcp/protocol)。

好消息是：如果你只是用现成的 server、写普通的 tool，SDK 已经帮你屏蔽了这些变化，你基本感觉不到。
:::

## 本模块地图

| 章节 | 讲什么 | 什么时候看 |
| --- | --- | --- |
| [MCP 协议原理](/06-mcp/protocol) | 架构、原语、消息格式、能力协商、版本 | 想知道底下发生了什么 |
| [客户端接入](/06-mcp/clients) | Claude Code / Desktop / OpenClaw / n8n / Cursor 的实际配置 | **想马上用起来** |
| [常用 Server 清单](/06-mcp/servers) | 官方参考实现、各类别可用 server、怎么发现新的 | 找现成轮子 |
| [手写一个 MCP Server](/06-mcp/build-server) | Python 和 TypeScript 完整例子、Inspector 调试 | 没有现成轮子 |
| [传输与鉴权](/06-mcp/transport-auth) | stdio vs Streamable HTTP、OAuth、反代 | 要把 server 部署到远端 |
| [MCP 安全](/06-mcp/security) | 工具投毒、提示注入、恶意 server、混淆代理 | **接入任何第三方 server 之前** |
| [什么该做成工具](/06-mcp/tools-vs-scripts) | 决策框架、工具粒度、描述与返回值设计 | 自己设计工具面之前 |

## 建议的阅读顺序

不是所有人都需要从头读到尾：

| 你是 | 读这几页 |
| --- | --- |
| 只想给 Claude Code 加几个能力 | [客户端接入](/06-mcp/clients) → [常用 Server 清单](/06-mcp/servers) → [MCP 安全](/06-mcp/security) |
| 要把公司内部系统接进 Agent | [手写一个 MCP Server](/06-mcp/build-server) → [什么该做成工具](/06-mcp/tools-vs-scripts) → [传输与鉴权](/06-mcp/transport-auth) |
| 要在生产环境跑远程 server | 全部，重点是[传输与鉴权](/06-mcp/transport-auth)和[MCP 安全](/06-mcp/security) |
| 单纯想搞懂它是什么 | [协议原理](/06-mcp/protocol) 一页就够 |

## 和模块 5 的关系：MCP 是 Agent 的"外接手脚"

模块 5 讲的 Agent 运行时，自带一批内置工具（OpenClaw 的 `exec` / `read` / `browser`，Claude Code 的文件与 Bash 工具）。这些是**运行时厂商写死的**。

MCP 是**你自己往里加东西的标准口子**：

```
┌──────────────────────── Agent 运行时（Host）─────────────────────────┐
│                                                                     │
│   模型循环 ──▶ 工具列表                                               │
│                 ├─ 内置工具（运行时提供，见模块 5）                     │
│                 │    exec / read / write / browser ...              │
│                 │                                                   │
│                 └─ MCP 工具（你接进来的，本模块）                      │
│                      ┌──────────┴──────────┐                        │
│                   MCP Client            MCP Client                  │
│                      │                      │                       │
└──────────────────────┼──────────────────────┼───────────────────────┘
                       │ stdio                │ Streamable HTTP
                  ┌────▼────┐            ┌────▼─────┐
                  │本地进程  │            │远程服务   │
                  │MCP Server│           │MCP Server│
                  └─────────┘            └──────────┘
```

对模型来说，两类工具**长得完全一样**——都是一份 name + description + JSON Schema。模型不知道也不关心哪个是 MCP 来的。这一点很重要，它意味着[模块 3 的工具调用](/03-prompting/tool-calling)里那些关于工具描述怎么写的经验，**原样适用于 MCP 工具**。

## 和模块 4 的关系：n8n 在两边都能站

这是最容易搞混的地方，先在这里划清楚。n8n 和 MCP 的关系有**四种**，是四个不同的东西：

| n8n 里的东西 | 角色 | 干什么 |
| --- | --- | --- |
| **MCP Client Tool**（`toolmcp` 子节点） | 客户端 | 把 AI Agent 节点连到外部 MCP server |
| **MCP Client**（`mcpclient` 核心节点） | 客户端 | 把 MCP 工具当**普通工作流步骤**调用，不经过 Agent |
| **MCP Server Trigger**（`mcptrigger`） | 服务端 | 把**一个工作流**暴露成 MCP server |
| **实例级 MCP server**（Settings） | 服务端 | 把**整个 n8n 实例**暴露成一个 MCP server |

前两个是"n8n 用别人的工具"，后两个是"别人用 n8n 的工作流当工具"。详见[客户端接入](/06-mcp/clients)和[模块 4 · n8n AI 节点](/04-workflow/n8n-ai-nodes)。

::: tip 一个实用的组合
把稳定、确定性强的流程做成 **n8n 工作流**（重试、错误分支、审计日志都是白送的），再用 **MCP Server Trigger** 暴露给 Agent。

Agent 负责"什么时候该做"，n8n 负责"怎么可靠地做完"。这比让 Agent 自己一步步调 API 稳得多。哪些该走这条路，见[什么该做成工具](/06-mcp/tools-vs-scripts)。
:::

## 一分钟看懂 MCP 的三个原语

Server 能提供三样东西给 Host，区分它们的关键是**谁决定用不用**：

| 原语 | 谁控制 | 典型形态 | 客户端支持度 |
| --- | --- | --- | --- |
| **Tools** | **模型** | 模型自己判断要不要调 | 普遍支持 |
| **Resources** | 应用 / 用户 | UI 里手动挑"把这个文件加进上下文" | 参差不齐 |
| **Prompts** | 用户 | 表现为斜杠命令或快捷入口 | 参差不齐 |

实践中 **90% 的 MCP server 只实现 Tools**。写自己的 server 时别在另外两个上花太多力气，很可能你的客户端根本不用。

反过来，Client 也能提供东西给 Server（比如让 server 向用户要一段补充输入），但这部分在 `2026-07-28` 大幅缩水——原来的 Roots 和 Sampling 都被废弃了，只剩 Elicitation。详见[协议原理](/06-mcp/protocol)。

## 先说四个容易误解的点

**MCP 不是给模型用的，是给应用用的。** 模型看到的永远只是工具的 JSON Schema。MCP 规范约束的是"宿主应用怎么去发现和调用外部能力"，模型本身对 MCP 一无所知。所以"这个模型支持 MCP 吗"是个伪问题——该问的是"我用的这个 Host 支持 MCP 吗"。

**MCP 不解决鉴权信任问题，它只是把口子标准化了。** 一个 MCP server 拿到的权限，就是启动它的那个进程的权限。装一个来路不明的 server，等于在你的 Agent 里跑一段陌生代码——而且这段代码还能通过工具描述影响模型的行为。规范自己也承认：**它在协议层无法强制这些安全原则**。这是[MCP 安全](/06-mcp/security)整章要讲的事。

**"支持 MCP" 不代表支持同一个版本。** 现在生态里同时跑着 legacy（有 `initialize` 握手，`2025-11-25` 及更早）和 modern（`2026-07-28`）两代实现。规范给了兼容矩阵，但**新客户端连旧服务端会直接失败**。选 server 时要看它的协议版本。

**工具越多不等于能力越强。** 每加一个 server，所有工具的名字、描述、schema 都会进系统提示词——几十个工具能吃掉几千 token，同时抬高模型选错工具的概率。合理的做法是按当前任务装，而不是能装的都装上。

## 一条建议的实操路线

如果你完全没碰过 MCP，按这个顺序走，两小时能形成完整认知：

```
  1. 给 Claude Code 或 Claude Desktop 装一个官方 filesystem server
        ↓  体感：Agent 突然能读写指定目录了
  2. 用 MCP Inspector 单独连一次同一个 server
        ↓  体感：看清 tools/list 和 tools/call 到底长什么样
  3. 照 build-server 写一个只有两个工具的自己的 server
        ↓  体感：原来 SDK 把协议全包了，我只写了函数
  4. 回头读 protocol 和 security
           这时候你才知道那些规则在防什么
```

第 4 步放最后是刻意的——**没有手感的时候读协议规范，记不住**。

## 接下来

- 想先跑起来 → [客户端接入](/06-mcp/clients)
- 想先搞懂原理 → [MCP 协议原理](/06-mcp/protocol)
- 已经准备接第三方 server → 先读 [MCP 安全](/06-mcp/security)，别跳过
