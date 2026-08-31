# MCP 协议原理

> **最后实测**：2026-08-31 · **对应版本**：MCP spec `2026-07-28`

这一页讲协议本身。看完你应该能读懂 Inspector 里抓到的每一条报文，也能判断一个 server 实现是不是跟得上当前修订。

## 一句话：MCP 是无状态的 JSON-RPC 2.0

当前修订（`2026-07-28`）的关键设计决定：

| 特性 | 现状 |
| --- | --- |
| 消息格式 | JSON-RPC 2.0，UTF-8 编码 |
| 状态 | **无状态**，每个请求自包含 |
| 能力协商 | **逐请求**协商，没有握手阶段 |
| 消息方向 | 客户端发 request/notification，服务端发 response/notification。**服务端不能主动发 request** |

最后一条是本次修订最反直觉的地方，后面单独讲。

## 三个角色

规范原文的定义：

| 角色 | 定义 | 实际是什么 |
| --- | --- | --- |
| **Host** | 发起连接的 LLM 应用 | Claude Code、Claude Desktop、OpenClaw、Cursor、n8n |
| **Client** | Host 内部的连接器 | Host 里为每个 server 各起的一条连接 |
| **Server** | 提供上下文和能力的服务 | `mcp-server-filesystem`、你自己写的那个进程 |

**一个 Host 里有 N 个 Client，每个 Client 对一个 Server。** 这个一对一关系是 MCP 隔离性的基础——一个 server 的故障或恶意行为，理论上不该影响另一个。

```
┌─────────────── HOST（Claude Code / OpenClaw / n8n ...）───────────────┐
│                                                                      │
│    模型循环                                                           │
│       │                                                              │
│       │  聚合所有 server 的工具列表，一起塞进模型上下文                   │
│       │                                                              │
│  ┌────┴─────┬──────────────┬──────────────┐                          │
│  │          │              │              │                          │
│ Client A  Client B      Client C      Client D                       │
│  │          │              │              │                          │
└──┼──────────┼──────────────┼──────────────┼──────────────────────────┘
   │ stdio    │ stdio        │ HTTP         │ HTTP
┌──▼──────┐ ┌─▼────────┐ ┌───▼─────────┐ ┌──▼──────────┐
│filesystem│ │   git    │ │ 公司内部工单 │ │  第三方 SaaS │
│  子进程   │ │  子进程   │ │   远程服务   │ │   远程服务   │
└──────────┘ └──────────┘ └─────────────┘ └─────────────┘
```

::: warning 工具名冲突是 Host 的责任
规范明确：工具名的唯一性**只保证在单个 server 内**。两个 server 各暴露一个 `search`，聚合时就撞了。规范建议 Host「以 server 标识作前缀」来消歧，并且特意指出：`serverInfo` 里的 `name` **不保证全局唯一，不能拿来当消歧依据**。
:::

## 原语清单

### Server 提供给 Client 的（三个）

| 原语 | 谁控制 | 用途 | 主要方法 |
| --- | --- | --- | --- |
| **Tools** | 模型 | 模型可执行的函数 | `tools/list`、`tools/call` |
| **Resources** | 应用/用户 | 供人或模型使用的上下文数据 | `resources/list`、`resources/read`、`resources/templates/list` |
| **Prompts** | 用户 | 模板化的消息与工作流 | `prompts/list`、`prompts/get` |

区分它们的最好办法是问**谁来决定用不用**：Tools 是模型控制的（模型自己判断该不该调）；Resources 是应用控制的（一般由 Host 的 UI 让用户挑）；Prompts 是用户控制的（通常表现为斜杠命令）。

实践中 **90% 的 MCP server 只实现 Tools**。Resources 和 Prompts 的客户端支持一直很不均匀，写 server 时别指望它们一定能用上。

### Client 提供给 Server 的（只剩一个）

| 原语 | 状态 |
| --- | --- |
| **Elicitation**（向用户要补充信息） | 正常可用 |
| ~~Sampling~~（借用 Host 的模型做一次推理） | **`2026-07-28` 起废弃** |
| ~~Roots~~（告诉 server 哪些目录相关） | **`2026-07-28` 起废弃** |

### 附属工具能力

| 能力 | 状态 | 说明 |
| --- | --- | --- |
| Pagination（分页） | 正常 | 各 `*/list` 通用的 `cursor` / `nextCursor` |
| Caching（缓存） | 正常，**本次新增** | 列表结果必须带 `ttlMs` 和 `cacheScope` |
| Completion（补全） | 正常 | 参数值自动补全 |
| Progress（进度） | 正常 | `notifications/progress` |
| Cancellation（取消） | 正常 | 见下方传输差异 |
| ~~Logging~~ | **`2026-07-28` 起废弃** | 改为 stderr（stdio）或 OpenTelemetry |

::: danger Roots / Sampling / Logging 已废弃，别在新项目里用
规范在 `2026-07-28` 通过 SEP-2577 把这三个特性标记为 Deprecated。原文说它们「在废弃窗口期内仍然完全可用，但新实现不应再添加支持」。

官方给的迁移建议：

| 废弃的 | 换成什么 |
| --- | --- |
| Roots | 用工具参数、resource URI 或 server 配置来传目录/文件 |
| Sampling | 直接对接 LLM 厂商的 API |
| Logging | stdio 场景写 `stderr`；否则用 OpenTelemetry |

按新采纳的「特性生命周期政策」，废弃特性至少保留 **12 个月**才有资格被移除。所以现存实现不会立刻炸，但你写新东西时别再碰。
:::

## 没有握手了：`2026-07-28` 的核心变化

这是理解当前 MCP 最重要的一件事。

### 以前（legacy，`2025-11-25` 及更早）

```
Client                                Server
  │                                      │
  │──── initialize（版本 + 能力）─────────▶│
  │◀─── InitializeResult（版本 + 能力）────│
  │──── notifications/initialized ──────▶│
  │                                      │
  │        ===== 会话建立 =====            │
  │                                      │
  │──── tools/list ─────────────────────▶│
  │◀─── 结果 ────────────────────────────│
```

版本和能力在**握手时协商一次**，之后整条连接复用。

### 现在（modern，`2026-07-28`）

```
Client                                Server
  │                                      │
  │──── tools/call ─────────────────────▶│
  │      params._meta:                   │
  │        protocolVersion: "2026-07-28" │
  │        clientInfo: {...}             │  每一条请求
  │        clientCapabilities: {...}     │  都自带这三样
  │                                      │
  │◀─── 结果（_meta.serverInfo）──────────│
  │                                      │
  │──── resources/read ─────────────────▶│  下一条请求
  │      params._meta: 同样再带一遍        │  再带一遍
```

**没有 `initialize`，没有 `notifications/initialized`，没有会话。** 每个请求在 `params._meta` 里带三个字段：

```json
{
  "_meta": {
    "io.modelcontextprotocol/protocolVersion": "2026-07-28",
    "io.modelcontextprotocol/clientInfo": {
      "name": "ExampleClient",
      "version": "1.0.0"
    },
    "io.modelcontextprotocol/clientCapabilities": {}
  }
}
```

服务端在每个结果的 `_meta` 里回 `io.modelcontextprotocol/serverInfo`。

### 版本协商：试了才知道

没有握手，那版本怎么谈？答案是**先斩后奏**：客户端直接发请求，服务端不支持就报错并列出自己支持的版本。

```
Client                                Server
  │──── 请求（protocolVersion: "1900-01-01"）──▶│
  │                                            │  不支持
  │◀─── UnsupportedProtocolVersionError ───────│
  │       code: -32022                         │
  │       data.supported: ["2026-07-28",       │
  │                        "2025-11-25"]       │
  │                                            │
  │──── 用 supported 里的版本重发 ──────────────▶│
  │◀─── 结果 ──────────────────────────────────│
```

另外服务端**必须实现 `server/discover`**，客户端可以（但不必须）先调它一次，拿到支持的版本、能力和身份。

### 能力协商与扩展

核心能力直接写在每个请求的 `clientCapabilities` 里。可选**扩展**走 `extensions` 字段，键名必须带前缀：

```json
{
  "capabilities": {
    "tools": {},
    "extensions": {
      "io.modelcontextprotocol/tasks": {}
    }
  }
}
```

当前的官方扩展：

| 扩展 | 标识 | 干什么 |
| --- | --- | --- |
| **Tasks** | `io.modelcontextprotocol/tasks` | 长耗时操作的异步执行，`tasks/get` 轮询 + `tasks/update` 中途输入 |
| **MCP Apps** | `io.modelcontextprotocol/ui` | 在对话里内联渲染图表、表单、播放器 |
| **Skills over MCP** | —— | 通过 MCP 发现和消费结构化的 agent 指令包 |

扩展是**双方都得支持才生效**的。一方支持一方不支持时，支持方必须回退到核心行为或者明确报错。

## MRTR：服务端怎么反过来问客户端

既然服务端不能发 request 了，那 elicitation（"请输入你的 GitHub 用户名"）怎么办？

答案是 **MRTR（Multi Round-Trip Requests）**：服务端不发请求，而是**返回一个"我还需要输入"的结果**，客户端补齐后**重发原请求**。

```
Client                                    Server
  │                                          │
  │──── tools/call (id: 2) ─────────────────▶│
  │       name: get_weather                  │  需要用户输入
  │                                          │
  │◀─── result ──────────────────────────────│
  │       resultType: "input_required"       │
  │       inputRequests: {                   │
  │         github_login: {                  │
  │           method: "elicitation/create"   │
  │         }                                │
  │       }                                  │
  │       requestState: "eyJsb2Nh..."        │  服务端自己的状态快照
  │                                          │
  │  （客户端去问用户）                         │
  │                                          │
  │──── tools/call (id: 3) ─────────────────▶│  注意：新的 id
  │       原来的 arguments +                  │
  │       inputResponses: {                  │
  │         github_login: {                  │
  │           action: "accept",              │
  │           content: { name: "octocat" }   │
  │         }                                │
  │       }                                  │
  │       requestState: "eyJsb2Nh..."        │  原样带回
  │                                          │
  │◀─── result (resultType: "complete") ─────│
```

三个必须记住的细节：**所有结果都带 `resultType`**（`"complete"` 或 `"input_required"`；旧版服务端不带这个字段，客户端必须按 `"complete"` 处理）；**重试请求的 JSON-RPC `id` 必须换新的**，不能复用；**`requestState` 是服务端自己编码的状态**，客户端只负责原样带回——这是无状态协议保留跨轮上下文的唯一手段。

Sampling 和 Roots（虽然都废弃了）在当前修订下也走同一套 MRTR 机制。

## 消息格式速查

### 请求

```json
{
  "jsonrpc": "2.0",
  "id": 1,
  "method": "tools/call",
  "params": {
    "name": "get_weather",
    "arguments": { "location": "Seattle, WA" },
    "_meta": {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { "name": "ExampleClient", "version": "1.0.0" },
      "io.modelcontextprotocol/clientCapabilities": {}
    }
  }
}
```

### 成功结果

```json
{
  "jsonrpc": "2.0",
  "id": 2,
  "result": {
    "resultType": "complete",
    "content": [{ "type": "text", "text": "Seattle: 12°C, 小雨" }],
    "isError": false
  }
}
```

### 错误码分配

`2026-07-28` 新定了一套错误码分区规则：

| 区间 | 归属 |
| --- | --- |
| `-32000` ~ `-32019` | 实现自定义（现有 SDK 用法被祖父条款保留） |
| `-32020` ~ `-32099` | **保留给 MCP 规范** |

规范当前用掉的：

| 码 | 名称 | 含义 |
| --- | --- | --- |
| `-32020` | `HeaderMismatch` | HTTP 头与请求体不一致，或缺必需头 |
| `-32021` | `MissingRequiredClientCapability` | 客户端缺服务端必需的能力 |
| `-32022` | `UnsupportedProtocolVersion` | 协议版本不支持 |

另外 **resource not found 的错误码从 `-32002` 改成了 `-32602`**（Invalid Params），向 JSON-RPC 规范对齐。

## 变更通知：`subscriptions/listen`

服务端想告诉客户端"我的工具列表变了"，以前靠客户端开一条 HTTP GET 长连接。这条 GET 在 `2026-07-28` 被删掉了，`resources/subscribe` / `unsubscribe` 也一起删了。

取而代之是一个请求：客户端 POST 一个 `subscriptions/listen`，服务端用**一条长期不关的 SSE 响应流**回它。

```
Client                                    Server
  │──── POST subscriptions/listen ──────────▶│
  │       opt-in: toolsListChanged 等         │
  │◀─── SSE: notifications/subscriptions/    │
  │          acknowledged                    │
  │        ┄┄┄ 流保持打开 ┄┄┄                  │
  │◀─── SSE: notifications/tools/list_changed│
  │◀─── SSE: notifications/resources/updated │
```

可以订阅的类型：`toolsListChanged`、`promptsListChanged`、`resourcesListChanged`、`resourceSubscriptions`。服务端会给通知打上 `io.modelcontextprotocol/subscriptionId` 标签。

**请求级的通知（`notifications/progress`、`notifications/message`）不走这条流**，它们只在自己那条请求的响应流上出现。

## 缓存：列表结果现在必须带过期时间

`tools/list`、`prompts/list`、`resources/list`、`resources/read`、`resources/templates/list` 的结果现在**必须**带两个字段：

| 字段 | 含义 |
| --- | --- |
| `ttlMs` | 新鲜度提示（毫秒），客户端据此缓存、减少轮询 |
| `cacheScope` | `"public"`（共享中间层可缓存）或 `"private"` |

配套的还有一条建议：**服务端应该以确定的顺序返回工具**。原因很实际——工具列表通常被塞进系统提示词，顺序稳定才能吃到模型的 prompt 缓存。

## 两代实现怎么共存

| 客户端 | 服务端 | 结果 |
| --- | --- | --- |
| Modern | Modern | 正常 |
| Modern | Legacy | **失败**。stdio 上建议先发 `server/discover` 以确定性地失败 |
| 双栈 | Modern | 正常，保持 modern |
| 双栈 | Legacy | 正常，回退到 `initialize` |
| Legacy | Modern | **失败**。legacy 客户端没有"向前兼容"机制 |
| Legacy | 双栈 | 正常，按 legacy 语义服务 |

**判断 era 是服务端的属性，不是单个请求的属性。** 规范建议客户端把探测结果缓存到 server 进程（stdio）或 origin（HTTP）的生命周期，甚至跨重启持久化。

::: tip 排查"连不上"时先看这个
现在 MCP 连接失败最常见的原因不再是配置写错，而是**两边协议代不同**。

Inspector 有专门的 protocol-eras 支持，能显示当前连接协商到的是 legacy 还是 modern。连不上先用它确认一下，别一头扎进配置文件。
:::

## 接下来

- [传输与鉴权](/06-mcp/transport-auth) — stdio 和 Streamable HTTP 的具体报文长什么样
- [手写一个 MCP Server](/06-mcp/build-server) — SDK 会把上面这些全帮你办了
- [客户端接入](/06-mcp/clients) — 先把现成的用起来
