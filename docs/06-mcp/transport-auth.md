# 传输与鉴权

> **最后实测**：2026-08-31 · **对应版本**：MCP spec `2026-07-28`

传输决定报文怎么送，鉴权决定谁能送。这两件事在 MCP 里绑得很紧——**传输方式一变，鉴权模型完全不同**。

## 只有两种标准传输

规范定义的标准绑定就两个：

| 传输 | 一句话 | 用在哪 |
| --- | --- | --- |
| **stdio** | 客户端拉起子进程，用它的标准输入输出收发换行分隔的 JSON-RPC | 本地 server |
| **Streamable HTTP** | 每条消息一个 HTTP POST 到单一端点，响应是 JSON 对象或请求级 SSE 流 | 远程 server |

规范强调：**协议语义在每种传输上完全一致**。传输只是"绑定"——定义消息怎么装帧、怎么投递、怎么取消，不定义消息是什么意思。

自定义传输是允许的，但规范给了明确建议：**跑在可靠双向字节流上的自定义传输（Unix domain socket、TCP）应该直接复用 stdio 的装帧格式**，因为 stdio 绑定本质就是"字节流上的换行分隔 JSON-RPC"，只有进程生命周期那部分是标准流特有的。

::: danger 旧的 HTTP+SSE 传输已正式废弃
`2024-11-05` 的 HTTP+SSE 传输（两个端点：一个 GET 开 SSE 流，一个 POST 发消息）自 `2025-03-26` 起就被弃用，在 `2026-07-28` 通过 SEP-2596 被**正式归入 Deprecated 状态**。

规范原文：新实现**不应**采用它；现有实现**应当**迁移到 Streamable HTTP；**它有资格在未来某个修订中被移除**。

按新的特性生命周期政策，废弃特性至少保留 12 个月。但现在还在用它的实现（包括一部分工具链的 `--transport sse` 选项）都在倒计时上。

**除非要兼容老客户端，否则别再新建 SSE 端点。**
:::

## stdio：本地首选

```
┌──── Host 进程 ────┐
│                   │
│   MCP Client ─────┼──── spawn ────▶ ┌── Server 子进程 ──┐
│      │  ▲         │                 │                   │
│      │  │         │                 │  stdin  ◀─ 请求    │
│      └──┼─────────┼─────────────────┤                   │
│         │         │                 │  stdout ─▶ 响应    │
│         └─────────┼─────────────────┤                   │
│                   │                 │  stderr ─▶ 日志    │
└───────────────────┘                 └───────────────────┘
```

**为什么本地场景 stdio 几乎总是对的选择**：

| 优势 | 说明 |
| --- | --- |
| 零网络暴露 | 没有端口，没有监听，扫不到 |
| 天然鉴权 | 进程权限就是边界，不用另搞一套 |
| 生命周期简单 | Host 退出，子进程跟着走 |
| 配置最短 | 一个 `command` + `args` 就完了 |

取消操作在 stdio 上走 `notifications/cancelled` 通知。**唯一的硬约束**：stdout 是协议通道，往里写任何非协议内容都会立刻搞坏连接。日志一律走 stderr，详见[手写 Server](/06-mcp/build-server)。

## Streamable HTTP：远程唯一选择

服务端暴露**一个** HTTP 端点（比如 `https://example.com/mcp`），只接受 POST。

```
Client                                        Server (POST /mcp)
  │                                                │
  │─── POST tools/call ───────────────────────────▶│
  │◀── 200 application/json ───────────────────────│   简单响应
  │      单个 JSON-RPC 响应                          │
  │                                                │
  │─── POST tools/call ───────────────────────────▶│
  │◀── 200 text/event-stream ──────────────────────│   流式响应
  │      SSE: notifications/progress               │   （这条请求专属的流）
  │      SSE: notifications/progress               │
  │      SSE: JSON-RPC 响应                         │
  │      ┄┄ 流关闭 ┄┄                                │
  │                                                │
  │─── POST（notification）───────────────────────▶│
  │◀── 202 Accepted（无 body）─────────────────────│
```

**每条消息一个 POST。** 服务端逐请求决定回单个 JSON 对象还是开一条 SSE 流。客户端**必须两种都支持**。

### 必带的请求头

`2026-07-28` 要求把请求体里的部分字段**镜像到 HTTP 头**上，好让中间层（负载均衡、网关、可观测性工具）不解析 body 就能路由和检查。

| 头 | 来源字段 | 什么时候必须带 |
| --- | --- | --- |
| `MCP-Protocol-Version` | `_meta` 里的协议版本 | 所有请求 |
| `Mcp-Method` | `method` | 所有请求 |
| `Mcp-Name` | `params.name` 或 `params.uri` | `tools/call`、`resources/read`、`prompts/get` |
| `Accept` | —— | 必须同时列出 `application/json` 和 `text/event-stream` |

一个真实的 `tools/call`：

```http
POST /mcp HTTP/1.1
Content-Type: application/json
MCP-Protocol-Version: 2026-07-28
Mcp-Method: tools/call
Mcp-Name: get_weather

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

**头和 body 必须一致。** 服务端发现不一致必须回 `400` + 错误码 `-32020`（`HeaderMismatch`）。规范解释了为什么这么严格：不同组件依赖不同的真相来源（负载均衡按 header 路由，server 按 body 执行）会引出安全漏洞。

### 状态码速查

| 情况 | 状态码 | 说明 |
| --- | --- | --- |
| 通知被接受 | `202 Accepted` | 无 body |
| 未知方法 | `404 Not Found` | 带 JSON-RPC `-32601` |
| 头/体不符、缺必需头 | `400 Bad Request` | 带 `-32020` |
| 协议版本不支持 | `400 Bad Request` | 带 `-32022`，列出 `supported` |
| `Origin` 非法 | `403 Forbidden` | |
| 老客户端发 GET / DELETE | `405 Method Not Allowed` | |

### `2026-07-28` 删掉的三样东西

| 删掉的 | 以前干什么 | 现在怎么办 |
| --- | --- | --- |
| **GET 流端点** | 客户端开长连接收服务端主动消息 | POST 一个 `subscriptions/listen` |
| **`Mcp-Session-Id`** | 会话粘性 | 没有会话了；跨调用状态用显式句柄 |
| **`Last-Event-ID` 续传** | SSE 断线重连补发 | **不支持了**。流断了就重发新请求（新 id） |

收到老客户端的这类流量时，只支持当前修订的服务端应该：GET/DELETE 回 `405`；`Mcp-Session-Id` 直接忽略、不生成也不回显；`Last-Event-ID` 忽略。

## 怎么选

```
      server 和 Host 在同一台机器上？
                │
        ┌───────┴────────┐
       是                否
        │                │
      stdio        Streamable HTTP
        │                │
        │        ┌───────┴────────┐
        │     内网/tailnet      公网
        │        │                │
   进程权限即  可用 Bearer      必须 OAuth 2.1
   鉴权边界    + mTLS/网络隔离    + TLS
```

| 场景 | 用 | 理由 |
| --- | --- | --- |
| 个人机器上的文件系统、Git | **stdio** | 零暴露，配置最短 |
| 团队共享的内部工具 | **Streamable HTTP** | 一处部署所有人用，不用每人装一遍 |
| 第三方 SaaS | **Streamable HTTP** | 人家只可能给你 HTTP 端点 |
| 需要横向扩容的 server | **Streamable HTTP** | 无状态协议 + 单端点 = 天然可水平扩展 |
| 要跑在跳板机/容器里 | **stdio**，外面套 SSH 或容器 exec | 比开端口安全 |

::: tip 无状态是这次修订送给运维的礼物
删掉会话之后，Streamable HTTP 的 MCP server 变成了**普通的无状态 HTTP 服务**：任意一个副本都能处理任意一个请求，不需要粘性会话，不需要共享 session store。

放在 K8s 后面直接起 N 个 pod 就行，扩容逻辑和普通 REST 服务没区别。

唯一的例外是 `subscriptions/listen` 那条长连接流——它天然要粘在一个副本上。[客户端接入](/06-mcp/clients)里 n8n 队列模式必须把 `/mcp*` 路由到单个副本，就是这个原因。
:::

## 鉴权

### 第一条规则：stdio 不走 OAuth

规范写得很直白：

| 传输 | 规范怎么说 |
| --- | --- |
| HTTP 类 | **应当**遵循授权规范（OAuth 2.1） |
| **stdio** | **不应当**遵循，改为**从环境变量取凭据** |
| 其他 | 必须遵循该协议自身的安全最佳实践 |

所以本地 stdio server 的"鉴权"就是：把 API key 塞进 `env`，靠进程权限隔离。别给 stdio server 套 OAuth，那是白费功夫。

```json
{
  "mcpServers": {
    "airtable": {
      "command": "npx",
      "args": ["-y", "airtable-mcp-server"],
      "env": { "AIRTABLE_API_KEY": "${AIRTABLE_API_KEY}" }
    }
  }
}
```

### 远程 server：OAuth 2.1

授权本身是**可选的**，但一旦要做，规范锁定了一整套 RFC：

| 规范 | 角色 |
| --- | --- |
| **OAuth 2.1**（draft-13） | 基础框架 |
| **RFC 9728** 受保护资源元数据 | **MCP server 必须实现**，客户端必须靠它发现授权服务器 |
| **RFC 8414** 或 **OIDC Discovery** | 授权服务器元数据，**至少实现一个** |
| **RFC 8707** Resource Indicators | **客户端必须**在授权和令牌请求里都带 `resource` |
| **RFC 6750** Bearer Token | `Authorization: Bearer <token>` |
| **RFC 9207** `iss` 校验 | 授权响应应带 `iss`，客户端必须校验 |
| Client ID Metadata Documents | **首选**的客户端注册方式 |
| ~~RFC 7591 动态客户端注册~~ | **已废弃**，仅为兼容不支持 CIMD 的授权服务器保留 |

角色对应关系：**MCP server = OAuth 2.1 资源服务器**，**MCP client = OAuth 2.1 客户端**，授权服务器可以和资源服务器同宿，也可以是独立实体。

### 完整流程

```
Client                MCP Server              Authorization Server
  │                        │                          │
  │─ 无 token 的请求 ──────▶│                          │
  │◀─ 401 ─────────────────│                          │
  │   WWW-Authenticate: Bearer                        │
  │     resource_metadata="...", scope="files:read"   │
  │                        │                          │
  │─ 取受保护资源元数据 ────▶│                          │
  │◀─ 元数据（含授权服务器）─│                          │
  │                        │                          │
  │─ 取授权服务器元数据 ─────┼─────────────────────────▶│
  │◀───────────────────────┼──────────────────────────│
  │                        │                          │
  │  生成 PKCE 参数                                    │
  │  带上 resource 参数                                │
  │  记录预期的 issuer                                 │
  │                        │                          │
  │─ 浏览器授权（code_challenge + resource）──────────▶│
  │◀─ 回调：code + iss ───────────────────────────────│
  │  校验 iss（RFC 9207）                              │
  │─ 换 token（code_verifier + resource）────────────▶│
  │◀─ access_token（+ refresh_token）─────────────────│
  │                        │                          │
  │─ 带 token 的请求 ──────▶│                          │
  │◀─ 结果 ────────────────│                          │
```

关键的强制项：`Authorization` 头**必须出现在每一个 HTTP 请求上**；**令牌绝不能放进 URL 查询串**；客户端**不得**把非本 server 授权服务器签发的令牌发给它；服务端**必须**校验令牌的 audience 是自己，**不得接受也不得转发**其他令牌。

::: danger 令牌 audience 校验是防「混淆代理」的关键
最后两条不是形式主义。一个 MCP server 如果肯接受"别处签发的令牌"，或者把收到的令牌转发给下游 API，就变成了攻击者的令牌中继站——这正是混淆代理（confused deputy）攻击。

规范用了三条连续的 **MUST** 来堵这个口子：

> MCP servers **MUST** validate that access tokens were issued specifically for them as the intended audience.
> MCP servers **MUST** only accept tokens that are valid for use with their own resources.
> MCP servers **MUST NOT** accept or transit any other tokens.

自己写远程 server 时，**校验 audience 是不可省略的一步**。攻击面分析见 [MCP 安全](/06-mcp/security)。
:::

### Bearer token：够用但要知道代价

内网场景常见的做法是跳过完整 OAuth，直接配一个静态 Bearer：

```bash
claude mcp add --transport http internal https://mcp.internal.example.com/mcp --header "Authorization: Bearer YOUR_TOKEN"
```

这不符合规范的授权流程，但在私有 ingress 后面是可以接受的工程取舍。代价要清楚：

| 问题 | 缓解 |
| --- | --- |
| token 不过期 | 定期轮换，或用短时 token + 动态头脚本 |
| 没有 scope 概念，一给就是全权 | 在 server 侧按 token 做权限映射 |
| 明文躺在配置文件里 | 用环境变量插值，别提交进 git |

Claude Code 的 `headersHelper` 就是给这个场景的——每次连接时跑脚本取新 token，见[客户端接入](/06-mcp/clients)。

### 权限不够时的 step-up

客户端已经有 token 但 scope 不够时，服务端回：

```http
HTTP/1.1 403 Forbidden
WWW-Authenticate: Bearer error="insufficient_scope",
                         scope="files:write",
                         resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource",
                         error_description="File write permission required for this operation"
```

客户端拿到之后应该：把**当前挑战里的 scope 和之前已申请的 scope 求并集**，重新走一次授权，然后重试原请求。

求并集这一步是必须的——服务端只会告诉你"这次操作缺什么"，不会带上你以前拿到的权限。只申请挑战里那几个，等于把老权限丢了。

规范也提醒服务端：**一次挑战里把该操作需要的所有 scope 一起给出**。挤牙膏式地一次报一个，会逼客户端来回授权好几轮，用户体验很差。

## 反代注意事项

远程 MCP server 放在 nginx / Traefik 后面时，SSE 流是最容易出问题的地方。

服务端侧，规范建议**开 SSE 流时带上这个头**：

```http
X-Accel-Buffering: no
```

它告诉 nginx 这类反代关掉响应缓冲。不加的话，代理会攒一批消息再发，实时性没了，长连接也可能被判定为空闲而断开。

对**长期不关的流**（尤其是 `subscriptions/listen` 的响应流），规范鼓励服务端定期发一个 SSE 注释行做保活：

```
:
```

按 SSE 规范，冒号开头的行是注释，不携带事件数据，客户端必须忽略且不能当成格式错误。

nginx 侧的完整配置（这段是 n8n 官方给 MCP 端点的，通用性很好）：

```
location /mcp/ {
    proxy_http_version          1.1;
    proxy_buffering             off;
    gzip                        off;
    chunked_transfer_encoding   off;
    proxy_set_header            Connection '';
}
```

四行各治一个病：`proxy_buffering off` 关缓冲，`gzip off` 防压缩导致的攒包，`chunked_transfer_encoding off` 避免二次分块，`Connection ''` 清掉默认的 `close` 让 HTTP/1.1 keep-alive 生效。

### 本地绑定与 Origin 校验

两条硬要求，写自己的 HTTP server 时必须实现：

| 要求 | 强度 | 说明 |
| --- | --- | --- |
| 校验 `Origin` 头 | **MUST** | 防 DNS rebinding；非法时回 `403` |
| 本地运行只绑 `127.0.0.1` | SHOULD | 别绑 `0.0.0.0` |
| 所有连接实现认证 | SHOULD | |

规范给的理由很具体：**没有这些保护，攻击者能用 DNS rebinding 从远程网页与你本机的 MCP server 交互**。你在浏览器里打开一个恶意页面，它就能调你本地 server 的工具。

## 接下来

- [MCP 安全](/06-mcp/security) — 上面的机制防住了什么，没防住什么
- [客户端接入](/06-mcp/clients) — 各客户端的传输配置写法
- [模块 8 · 组网](/08-fleet/networking) — 跨机访问的网络层方案
