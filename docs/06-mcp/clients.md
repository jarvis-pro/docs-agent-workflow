# 客户端接入

> **最后实测**：2026-08-31 · **对应版本**：MCP spec `2026-07-28` · Claude Code `2.1.247` · n8n `2.36.x` · OpenClaw `2026.8.1`

这一页是查表用的：你用哪个 Host，就翻哪一节，照着配。

## 先理解一件事：配置格式基本是同一套

绝大多数客户端的配置最后都长成这个样子：

```json
{
  "mcpServers": {
    "服务器名": {
      "command": "启动命令",
      "args": ["参数"],
      "env": { "KEY": "value" }
    }
  }
}
```

这不是巧合——Claude Desktop 最早用了这个形状，后来大家都抄了。所以你在一个客户端里写好的配置，**改改路径基本能直接搬到另一个客户端**。

区别主要在三处：**文件位置**（每个客户端存在不同地方）、**远程 server 的写法**（有的用 `"type": "http"`，有的用 `"url"`，有的两者都要）、**作用域**（只有部分客户端区分「本项目 / 全局 / 团队共享」）。

## Claude Code

Claude Code 的 MCP 支持是几个客户端里最完整的：有 CLI 命令、有三级作用域、有内建 OAuth 登录。

### 加一个本地 stdio server

```bash
claude mcp add --transport stdio db -- npx -y @bytebase/dbhub --dsn "postgresql://readonly:pass@prod.db.com:5432/analytics"
```

**`--` 是必须的**，用来分隔 Claude 自己的参数和要传给 server 的参数。少了它，`--dsn` 会被 Claude 当成自己的选项解析。

带环境变量：

```bash
claude mcp add --env AIRTABLE_API_KEY=YOUR_KEY --transport stdio airtable -- npx -y airtable-mcp-server
```

### 加一个远程 HTTP server

```bash
claude mcp add --transport http github https://api.githubcopilot.com/mcp/ --header "Authorization: Bearer YOUR_GITHUB_PAT"
```

### 三级作用域

| 作用域 | 谁能用 | 存在哪 | 适合 |
| --- | --- | --- | --- |
| `local`（默认） | 只有当前项目，只有你 | `~/.claude.json` 的项目条目下 | 个人试验、带密钥的 |
| `project` | 当前项目，**随 git 共享** | 项目根的 `.mcp.json` | 团队统一的工具 |
| `user` | 你的所有项目 | `~/.claude.json` 顶层 | 通用工具（时间、搜索） |

```bash
claude mcp add --transport http shared-server --scope project https://example.com/mcp
```

### `.mcp.json` 的完整形状

```json
{
  "mcpServers": {
    "api-server": {
      "type": "http",
      "url": "https://api.example.com/mcp",
      "headers": {
        "Authorization": "Bearer ${API_KEY}"
      }
    },
    "local-db": {
      "type": "stdio",
      "command": "/path/to/server",
      "args": ["--config", "${CLAUDE_PROJECT_DIR}/config.json"],
      "env": {
        "DB_URL": "${DB_CONNECTION_STRING:-postgresql://localhost}"
      }
    }
  }
}
```

::: tip `.mcp.json` 里千万别写死密钥
它会被提交进 git。用 `${VAR}` 环境变量插值，支持 `${VAR:-默认值}` 语法，在 `command`、`args`、`env`、`url`、`headers` 里都能用。

密钥本身放 `.env`（记得 gitignore）或者系统 keychain。
:::

### 管理与鉴权

```bash
claude mcp list
```

`claude mcp get <name>` 看单个，`claude mcp remove <name>` 删除。

远程 server 走 OAuth 时，在会话里敲 `/mcp` 选中 server 完成浏览器授权，或者用命令行：

```bash
claude mcp login <name>
```

无浏览器环境（比如 SSH 上的机器）加 `--no-browser`，它会打印 URL 让你复制到别处打开。`claude mcp logout <name>` 退出登录。

### 动态鉴权头

内部系统的 token 经常是短时的。`headersHelper` 让你指定一个脚本，每次连接时执行它拿头：

```json
{
  "mcpServers": {
    "internal-api": {
      "type": "http",
      "url": "https://mcp.internal.example.com",
      "headersHelper": "/opt/bin/get-mcp-auth-headers.sh"
    }
  }
}
```

脚本输出一个 JSON 对象即可：

```bash
echo '{"Authorization": "Bearer '$(get-token)'"}'
```

### 两个有用的环境变量

工具返回内容太大被截断时：

```bash
MAX_MCP_OUTPUT_TOKENS=50000 claude
```

server 启动慢导致超时时用 `MCP_TIMEOUT=10000 claude`。单个 server 的工具调用超时在 `.mcp.json` 里写 `"timeout": 600000`（毫秒）。

### 反过来：Claude Code 当 server 用

```bash
claude mcp serve
```

这会把 Claude Code 自己变成一个 stdio MCP server，别的 Host 可以把它当工具调。做机器编队时这是个有意思的选项，见[模块 8](/08-fleet/)。

## Claude Desktop

配置文件位置：

| 系统 | 路径 |
| --- | --- |
| macOS | `~/Library/Application Support/Claude/claude_desktop_config.json` |
| Linux | `~/.config/Claude/claude_desktop_config.json` |
| Windows | `%AppData%\Claude\claude_desktop_config.json` |

文件不存在就自己建。内容：

```json
{
  "mcpServers": {
    "weather": {
      "command": "uv",
      "args": [
        "--directory",
        "/ABSOLUTE/PATH/TO/PARENT/FOLDER/weather",
        "run",
        "weather.py"
      ]
    }
  }
}
```

::: warning Claude Desktop 的三个经典坑
1. **必须用绝对路径**。Claude Desktop 启动 server 时的工作目录不是你想的那个。
2. **`command` 可能也要写绝对路径**。官方明确提到这一点——GUI 应用继承的 `PATH` 和你终端里的不一样。用 `which uv` / `where uv` 拿全路径。
3. **改完配置必须完全重启应用**，关窗口不算。

配好之后，只有至少一个 server 连接成功，UI 上的 MCP 入口才会出现。看不到入口 = 一个都没连上。
:::

从 Claude Desktop 把配置导进 Claude Code：

```bash
claude mcp add-from-claude-desktop --scope user
```

只在 macOS 和 WSL 上可用，且服务器名里带 `-` `_` 之外特殊字符的导不进去。

## OpenClaw

OpenClaw 把 MCP 当一等公民，配置在 `~/.openclaw/openclaw.json`（**JSON5 格式**，能写注释和尾逗号）的 `mcp` 段：

```json5
{
  mcp: {
    servers: {
      // 每个 key 是一个 server 名
    },
  },
}
```

配套 CLI：

```bash
openclaw mcp
```

::: warning 未核实
`mcp.servers.<name>` 下**具体有哪些字段**（是 `command`/`args`/`env` 还是别的命名，远程 server 怎么写 URL 和鉴权），我没有从官方文档逐字确认。

配之前请查 [docs.openclaw.ai](https://docs.openclaw.ai) 或者直接导出实时 schema：

```bash
openclaw config schema
```

这条命令导出的是当前二进制真正接受的 JSON Schema，比任何文档都准。
:::

配好后记得重启 gateway：

```bash
openclaw gateway restart
```

OpenClaw 的工具策略（`tools.allow` / `tools.deny`）**在模型调用之前生效**，这一点对 MCP 工具同样适用——被策略拿掉的工具，模型那一轮根本收不到它的 schema。细节见[模块 5 · 权限与沙箱](/05-agent/openclaw-security)。

## n8n

n8n 里 MCP 相关的东西有**四个**，别搞混。前两个是 n8n 当客户端，后两个是 n8n 当服务端。

| # | 名称 | 节点类型 | 角色 |
| --- | --- | --- | --- |
| 1 | **MCP Client Tool** | `n8n-nodes-langchain.toolmcp`（子节点） | 客户端 |
| 2 | **MCP Client** | `n8n-nodes-langchain.mcpclient`（核心节点） | 客户端 |
| 3 | **MCP Server Trigger** | `n8n-nodes-langchain.mcptrigger` | 服务端（单工作流） |
| 4 | **实例级 MCP server** | Settings > Instance-level MCP | 服务端（整个实例） |

### 1. MCP Client Tool（子节点）

挂在 **AI Agent 节点**的工具输入上，把外部 MCP server 的工具交给 agent 自主调用。这是最常见的用法。

### 2. MCP Client（核心节点）

把 MCP 工具当**普通工作流步骤**调用——不经过 agent，你自己指定调哪个工具、传什么参数。

参数：

| 参数 | 取值 |
| --- | --- |
| Server Transport | 传输方式 |
| MCP Endpoint URL | server 地址 |
| 认证 | Bearer / 单 header / 多 header / OAuth2 / None |
| Tool | 调哪个工具 |
| Input Mode | Manual（表单填参）或 JSON |

选项里还有 Convert to Binary 和 Timeout。

**什么时候用它而不是 Client Tool**：流程是确定的、你知道该调哪个工具的时候。让 agent 去"决定"一件本来就确定的事，只是白白增加不确定性和成本。

### 3. MCP Server Trigger（把工作流暴露成 server）

一个工作流 = 一个 MCP server。

| 项 | 说明 |
| --- | --- |
| 支持的传输 | **SSE 和 Streamable HTTP**，**不支持 stdio** |
| 认证 | Bearer 或 Header |
| URL | 有 Test 和 Production 两个，语义同 webhook |
| 能连什么 | 只能连工具节点 |
| Instructions 字段 | 2.36 起新增，会在 MCP `initialize` 响应里发送 |

**注意 `initialize` 这个说法**——它本身就说明 n8n 当前实现的是 **legacy 协议代**（有握手的那一代，`2025-11-25` 及更早）。按[协议原理](/06-mcp/protocol)的兼容矩阵，**只支持 modern 的客户端连 legacy 服务端会直接失败**。接 n8n 的 MCP 端点前，确认你的客户端是双栈实现。

### 4. 实例级 MCP server

整个 n8n 实例一个连接，集中认证，工作流逐个选择加入。

内置工具：`search_workflows`（只预览，按用户权限范围）、`execute_workflow`（默认生产模式，支持 `manual`），**2.13.0 起**还有构建和编辑工作流的工具。

关键约束：**只有已发布、且带 webhook / form / schedule / chat 触发器的工作流才有资格**加入。

支持 OAuth（Claude Code、Codex、Gemini CLI、Claude.ai、ChatGPT、Cursor、VS Code、Windsurf）或 API key。

相关环境变量：

| 变量 | 作用 |
| --- | --- |
| `N8N_MCP_BASE_URL` | 实例级 MCP server 的公开 base URL |
| `N8N_MCP_SERVER_RATE_LIMIT` | 限流，默认 100 请求 / IP / 5 分钟 |
| `N8N_DISABLED_MODULES=mcp` | **完全关掉 MCP 模块** |

### n8n 走反代必须改的配置

SSE 和 Streamable HTTP 都怕缓冲。nginx 里 `/mcp/` 这一段要单独配：

```
location /mcp/ {
    proxy_http_version          1.1;
    proxy_buffering             off;
    gzip                        off;
    chunked_transfer_encoding   off;
    proxy_set_header            Connection '';
}
```

::: danger 队列模式下 MCP 会莫名其妙断线
跑多个 webhook 副本时，必须把**所有 `/mcp*` 流量路由到同一个专用 webhook 副本**。

否则长连接的 SSE / Streamable HTTP 请求会被负载均衡分到不同副本上，连接直接断。这个症状表现为"MCP 时好时坏"，非常难查。
:::

更多 n8n AI 侧的内容见[模块 4 · n8n AI 节点](/04-workflow/n8n-ai-nodes)。

## Cursor / VS Code

::: warning 未核实
Cursor 和 VS Code 的 MCP 配置文件路径与字段，我这轮**没有从官方文档核实**，检索预算用在协议规范和 SDK 上了。

已知的事实只有一条（来自 n8n 官方文档）：n8n 的实例级 MCP server **在 OAuth 客户端列表里点名支持 Cursor 和 VS Code**，说明两者都实现了 MCP 的 OAuth 流程。

配置前请查各自官方文档确认。两者的配置形状大概率仍是 `mcpServers` 那一套（整个生态都是抄 Claude Desktop 的），但**路径、作用域和远程 server 的字段名请自行验证**，别照抄本页。
:::

## 通用排查表

| 症状 | 大概率原因 | 怎么查 |
| --- | --- | --- |
| Host 里完全看不到工具 | server 根本没启动 | 用 Inspector 单独跑一遍，见[手写 Server](/06-mcp/build-server) |
| server 启动即退出 | 命令或路径不对 | 在终端里手动跑一遍那条命令 |
| 连上了但工具列表是空的 | server 没实现 `tools/list`，或权限过滤掉了 | Inspector 的 `--method tools/list` |
| stdio server 报 JSON 解析错误 | **server 往 stdout 打了日志**，把协议流搞脏了 | [手写 Server](/06-mcp/build-server) 里的 stdout 那节 |
| 远程 server 401 | token 过期或 audience 不对 | [传输与鉴权](/06-mcp/transport-auth) |
| 连不上、报未知方法 | **两边协议代不同**（legacy vs modern） | [协议原理](/06-mcp/protocol) 的兼容矩阵 |
| 时好时坏 | 反代缓冲，或负载均衡打散了长连接 | 见上面 n8n 那节 |

## 接下来

- [常用 Server 清单](/06-mcp/servers) — 现在配什么进去
- [MCP 安全](/06-mcp/security) — 装第三方 server 之前必读
- [手写一个 MCP Server](/06-mcp/build-server) — 没有现成的就自己写
