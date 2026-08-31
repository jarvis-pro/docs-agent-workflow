# 手写一个 MCP Server

> **最后实测**：2026-08-31 · **对应版本**：MCP spec `2026-07-28` · Python SDK `2.0.0+` · TS 包 `@modelcontextprotocol/server`

内部系统没有现成 server，就得自己写。好消息是 SDK 把协议层全包了——你只需要写函数，剩下的（JSON Schema 生成、`_meta` 处理、版本协商、传输）SDK 自己办。

::: danger SDK 的包名和 API 都变了
两个 SDK 都升到了 v2，跟着 `2026-07-28` 修订一起改。Python 要求 SDK `2.0.0`+ 和 Python 3.10+：

| | 旧的（网上教程里的） | **当前** |
| --- | --- | --- |
| Python 入口类 | `FastMCP` | **`from mcp.server import MCPServer`** |
| TS 包名 | `@modelcontextprotocol/sdk` | **`@modelcontextprotocol/server`** |
| TS 注册方法 | `server.tool(...)` | **`server.registerTool(...)`** |

本页所有代码取自官方 quickstart 的当前版本。从别处抄的代码报 `ImportError` 或 `Cannot find module`，先对一下这张表。
:::

## Python 版

### 建项目

先装 `uv`（官方 quickstart 用的就是它）：

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

```bash
uv init tickets
```

```bash
uv add "mcp[cli]"
```

`cli` 附加包提供 `mcp dev` / `mcp run` 命令行工具，只跑不调试的话装纯 `mcp` 也行。

### 完整例子

一个查内部工单的 server，`tickets.py`：

```python
import logging
from typing import Any

from mcp.server import MCPServer

logger = logging.getLogger(__name__)

mcp = MCPServer("tickets")

_DB: dict[str, dict[str, Any]] = {
    "OPS-101": {"title": "备份任务连续三天失败", "status": "open", "owner": "zhang"},
    "OPS-102": {"title": "监控告警阈值需要调整", "status": "closed", "owner": "li"},
}


@mcp.tool()
def search_tickets(status: str = "open", limit: int = 10) -> str:
    """按状态搜索工单，返回摘要列表。

    Args:
        status: 工单状态，open / closed / all
        limit: 最多返回几条，默认 10
    """
    logger.info("search_tickets status=%s limit=%s", status, limit)
    hits = [
        f"{tid}  [{t['status']}]  {t['title']}  (@{t['owner']})"
        for tid, t in _DB.items()
        if status == "all" or t["status"] == status
    ][:limit]
    if not hits:
        return f"没有状态为 {status} 的工单。可用状态：open / closed / all"
    return "\n".join(hits)


@mcp.tool()
def get_ticket(ticket_id: str) -> str:
    """取单个工单的完整内容。

    Args:
        ticket_id: 工单编号，形如 OPS-101
    """
    t = _DB.get(ticket_id.upper())
    if t is None:
        return f"找不到工单 {ticket_id}。用 search_tickets 列出可用编号。"
    return f"编号：{ticket_id.upper()}\n标题：{t['title']}\n状态：{t['status']}\n负责人：{t['owner']}"


@mcp.resource("ticket://{ticket_id}")
def ticket_resource(ticket_id: str) -> str:
    """把工单暴露成一个可读的 resource。"""
    return _DB.get(ticket_id.upper(), {}).get("title", "")


if __name__ == "__main__":
    mcp.run(transport="stdio")
```

### 这段代码里发生了什么

**你没写的东西比你写的多。** 官方原话是「不用写 JSON Schema……不用解析请求、不用写校验代码、不用处理协议」——类型注解和 docstring 就够了。

| 你写的 | SDK 生成的 |
| --- | --- |
| `def search_tickets(status: str = "open", limit: int = 10)` | `inputSchema`：属性、类型、默认值、哪些必填 |
| 函数名 / docstring 第一段 / `Args:` 段 | 工具的 `name` / `description` / 各参数说明 |
| `-> str` 和 `return` | `content: [{"type": "text", ...}]` |

**注意两个工具都返回 `str` 而不是抛异常。** 这是有意的——见后面「错误怎么返回」。

### 跑起来

开发调试（自动拉起 Inspector）：

```bash
uv run mcp dev tickets.py
```

直接跑 stdio：

```bash
uv run tickets.py
```

改用 Streamable HTTP（部署到远端时用，见[传输与鉴权](/06-mcp/transport-auth)）：

```bash
uv run mcp run tickets.py --transport streamable-http
```

::: danger stdio 模式下 `print()` 会直接搞坏连接
stdio 传输拿进程的 stdout 当 JSON-RPC 通道。`print()` 默认写 stdout，等于往协议流里插垃圾，连接立刻废掉。

| | 禁止 | 用这个（写 stderr） |
| --- | --- | --- |
| Python | `print("Processing request")` | `logger.info("Processing request")` |
| Node | `console.log("Server started")` | `console.error("Server started")` |

上面例子里 `logging.getLogger(__name__)` 就是为这个。HTTP 传输的 server 不受此限制。
:::

## TypeScript 版

### 建项目

需要 Node 20 或更新。

```bash
npm install @modelcontextprotocol/server zod
```

```bash
npm install -D @types/node typescript
```

`package.json` 加两处（`type` 和 build 脚本）：

```json
{
  "type": "module",
  "bin": { "tickets": "./build/index.js" },
  "scripts": { "build": "tsc && chmod 755 build/index.js" },
  "files": ["build"]
}
```

`tsconfig.json` 用官方 quickstart 那份即可，关键是 `"module": "Node16"` + `"moduleResolution": "Node16"` + `"outDir": "./build"` + `"rootDir": "./src"`，配合上面 `package.json` 里的 `"type": "module"`。

### 完整例子

`src/index.ts`。为节省篇幅只写一个工具，第二个工具是同样的形状：

```typescript
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

type Ticket = { title: string; status: string; owner: string };

const DB: Record<string, Ticket> = {
  "OPS-101": { title: "备份任务连续三天失败", status: "open", owner: "zhang" },
  "OPS-102": { title: "监控告警阈值需要调整", status: "closed", owner: "li" },
};

const server = new McpServer({ name: "tickets", version: "1.0.0" });

server.registerTool(
  "search_tickets",
  {
    description: "按状态搜索工单，返回摘要列表",
    inputSchema: z.object({
      status: z.enum(["open", "closed", "all"]).default("open").describe("工单状态"),
      limit: z.number().int().min(1).max(50).default(10).describe("最多返回几条"),
    }),
  },
  async ({ status, limit }) => {
    const hits = Object.entries(DB)
      .filter(([, t]) => status === "all" || t.status === status)
      .slice(0, limit)
      .map(([id, t]) => `${id}  [${t.status}]  ${t.title}  (@${t.owner})`);

    if (hits.length === 0) {
      return {
        content: [{ type: "text", text: `没有状态为 ${status} 的工单。可用状态：open / closed / all` }],
      };
    }
    return { content: [{ type: "text", text: hits.join("\n") }] };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("tickets MCP server running on stdio");
}

main().catch((error) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
```

跟 Python 版最大的差别：**schema 要自己用 zod 写**，SDK 不从类型推导。好处是能表达类型注解表达不了的约束（`min`/`max`/`enum`），坏处是啰嗦。

```bash
npm run build
```

**必须 build。** 客户端配置里指向的是 `build/index.js`，不是 `.ts` 源文件。

::: warning zod 的引入写法有两个版本在流传
官方 quickstart 页用的是 `import { z } from "zod"`（上面的代码），而 SDK 仓库 README 写的是 `import * as z from 'zod/v4'`，并注明用 **Zod v4**。

两种写法都出自官方，但可能对应不同的 SDK 小版本。**装完之后以 `node_modules/@modelcontextprotocol/server` 里的类型定义和你装到的 zod 版本为准**——TypeScript 会直接告诉你哪种能编译过。
:::

## schema 与返回结构

`inputSchema` 必须是**合法的 JSON Schema 对象**（不能是 `null`）。`2026-07-28` 放宽到允许**任意 JSON Schema 2020-12 关键字**，不写 `$schema` 时默认按 2020-12 解释。无参数工具的正确写法是 `{ "type": "object", "additionalProperties": false }`——规范推荐它而不是光写 `{ "type": "object" }`，后者会接受任何对象，包括模型瞎填的属性。

工具名：1–128 字符，只允许 `A-Z` `a-z` `0-9` `_` `-` `.`，大小写敏感，唯一性**只在单个 server 内保证**。

返回的 `content` 数组支持五种块：

| 类型 | 用途 |
| --- | --- |
| `text` | 绝大多数情况 |
| `image` / `audio` | base64 + `mimeType` |
| `resource_link` | 返回一个 URI，让客户端自己去取 |
| `resource` | 内嵌完整资源内容 |

`resource_link` 值得单独记：返回大文件时**给链接比给内容好**——内容会全量进模型上下文，链接不会。

声明了 `outputSchema` 的工具**必须**返回符合该 schema 的 `structuredContent`（`2026-07-28` 起放宽到任意 JSON 值，不限于对象）。规范建议**同时**在 `content` 里放序列化后的 JSON，兼容不认识 `structuredContent` 的旧客户端——代价是同一份数据进两次上下文，所以只在下游真需要程序化解析时才用。

### 错误怎么返回

这是新手最常写错的地方。MCP 有**两套**错误机制：

| | 协议错误 | 工具执行错误 |
| --- | --- | --- |
| 形式 | JSON-RPC `error` 对象 | 正常结果 + `isError: true` |
| 用于 | 工具不存在、请求格式非法、服务端崩了 | API 失败、参数校验不过、业务逻辑拒绝 |
| 客户端会给模型吗 | **可以**（MAY） | **应该**（SHOULD） |
| 模型能自我纠正吗 | 基本不能 | **能**——规范说它「包含语言模型可以用来自我纠正、调整参数重试的可操作反馈」 |

所以上面的例子里，`get_ticket` 找不到工单时**返回一段文字**而不是抛异常。模型看到「用 search_tickets 列出可用编号」就会去调那个工具；抛异常变成协议错误的话，模型多半只会告诉用户"出错了"。

**错误信息的写法直接决定 Agent 能不能自愈**，写法模板见[什么该做成工具](/06-mcp/tools-vs-scripts)。

## 用 MCP Inspector 调试

Inspector 是官方参考调试工具，一个包 `@modelcontextprotocol/inspector` 里装了**三个客户端**：

| 客户端 | 启动 | 用在哪 |
| --- | --- | --- |
| **Web**（默认） | 什么都不加 | 图形界面，功能最全 |
| **CLI** | 加 `--cli` | 脚本化、CI、给编码 Agent 用 |
| **TUI** | 加 `--tui` | 没有浏览器的环境 |

需要 **Node 22.19.0 或更新**，`npx` 直接跑，不用装。连本地 Node server（Python 的把参数换成 `uv run tickets.py`）：

```bash
npx @modelcontextprotocol/inspector node build/index.js
```

命令会打印一个**带一次性 session token 的 URL**，在浏览器里打开。

只想列一下工具（适合放进 CI）：

```bash
npx @modelcontextprotocol/inspector --cli node build/index.js --method tools/list
```

调一次工具并用 jq 处理：

```bash
npx @modelcontextprotocol/inspector --cli node build/index.js --method tools/call --tool-name get_ticket --tool-arg ticket_id=OPS-101 --format json | jq .result
```

连远程 HTTP server 用 `--server-url https://api.example.com/mcp --transport http`。

::: tip 模式标志只在最前面才算
`--web` / `--cli` / `--tui` 只在命令行**最前面**被识别。第一个不是模式标志的 token 之后，所有参数原样转发给你的 server——所以 `--cli node server.js --cli` 里，前一个是模式，后一个是给 `server.js` 的参数。

`--help` 也分两种：不带模式时打印启动器帮助，带模式时（`--cli --help`）打印那个客户端的完整参数表。
:::

## 接进客户端

调通之后加进 Claude Desktop（`claude_desktop_config.json`）。TypeScript 版把 `command` 换成 `node`、`args` 换成 `["/ABSOLUTE/PATH/TO/tickets/build/index.js"]`：

```json
{
  "mcpServers": {
    "tickets": {
      "command": "uv",
      "args": ["--directory", "/ABSOLUTE/PATH/TO/tickets", "run", "tickets.py"]
    }
  }
}
```

或者一条命令加进 Claude Code：

```bash
claude mcp add --transport stdio tickets -- uv --directory /ABSOLUTE/PATH/TO/tickets run tickets.py
```

**必须用绝对路径**。各客户端的配置差异见[客户端接入](/06-mcp/clients)。

## 想让工具有状态怎么办

`2026-07-28` 删掉了协议级会话，server **不能靠连接保存状态**。购物车、浏览器上下文、数据库事务这类跨调用的东西，规范给的模式是：**创建工具返回一个显式句柄，后续工具把句柄当普通参数收下**（`create_basket` 返回 `basket_id`，`add_item` 收下它）。模型负责把句柄传下去，server 按这个 key 存数据。

设计句柄时规范提醒四点：

| 要点 | 说明 |
| --- | --- |
| **授权** | 句柄是名字不是凭证。有认证的 server 每次调用都要重新校验调用方权限 |
| **不透明** | 别编码内部结构，否则会被猜；无认证场景要有足够熵（如 UUIDv4）和有限寿命 |
| **生命周期** | 把保留策略写进**创建工具的描述**里（如"购物车 24 小时无操作后过期"），模型才看得到 |
| **过期错误** | 用过期句柄调用时返回工具执行错误说明情况，模型才能自己重新创建 |

## 接下来

- [什么该做成工具](/06-mcp/tools-vs-scripts) — 工具粒度、描述、返回值的设计原则
- [传输与鉴权](/06-mcp/transport-auth) — 把它部署到远端
- [MCP 安全](/06-mcp/security) — 你写的 server 也可能成为攻击面
