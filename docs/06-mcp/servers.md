# 常用 Server 清单

> **最后实测**：2026-08-31 · **对应版本**：MCP spec `2026-07-28`

先说结论：**官方维护的参考 server 只剩 7 个**，而且大部分中文教程还在推荐的那些（GitHub、Slack、Postgres、Puppeteer）**已经被归档了**。这一页讲现在真正该用什么，以及怎么自己找。

## 官方参考实现（当前的全部 7 个）

来自 `modelcontextprotocol/servers` 仓库：

| Server | 官方描述 | 干什么 |
| --- | --- | --- |
| **Everything** | Reference / test server with prompts, resources, and tools | 把三个原语全实现了一遍，**写客户端时拿它当靶子** |
| **Fetch** | Web content fetching and conversion for efficient LLM usage | 抓网页，转成适合喂模型的格式 |
| **Filesystem** | Secure file operations with configurable access controls | 带路径白名单的文件读写 |
| **Git** | Tools to read, search, and manipulate Git repositories | 本地 Git 仓库操作 |
| **Memory** | Knowledge graph-based persistent memory system | 基于知识图谱的持久记忆 |
| **Sequential Thinking** | Dynamic and reflective problem-solving through thought sequences | 引导模型分步推理 |
| **Time** | Time and timezone conversion capabilities | 时间与时区换算 |

这 7 个由 MCP 指导委员会维护，是**协议行为的事实标准**。写自己的 server 时，遇到"这个字段该怎么填"的问题，去翻 Everything 的源码比翻文档快。

::: danger 这 13 个已经被归档了，别再照着老教程装
以下 server 已从参考仓库移出，转到 [`servers-archived`](https://github.com/modelcontextprotocol/servers-archived)：

**AWS KB Retrieval、Brave Search、EverArt、GitHub、GitLab、Google Drive、Google Maps、PostgreSQL、Puppeteer、Redis、Sentry、Slack、SQLite**

归档意味着**不再维护**——不修 bug，不跟协议修订。而 `2026-07-28` 是一次破坏性修订，归档的实现大概率停在 legacy 协议代。

这里面 GitHub、Slack、PostgreSQL、Puppeteer 恰好是中文教程里出现频率最高的四个。看到教程让你 `npx -y @modelcontextprotocol/server-github`，说明那篇教程至少落后一年。

**替代路径**：这些服务大多有厂商自己维护的官方 MCP server（比如 GitHub 自己的 `https://api.githubcopilot.com/mcp/`），去各家官网找，别用归档版。
:::

## 按类别怎么选

下面这张表讲的是**选型逻辑**，不是具体包名——包名变得太快，我只列了本轮实际核实过的那几个。

| 类别 | 你实际需要的能力 | 核实过的选项 | 选型要点 |
| --- | --- | --- | --- |
| **文件系统** | 让 Agent 读写指定目录 | 官方 **Filesystem** | 必须能配路径白名单。没有白名单的一律不要 |
| **Git / 代码仓库** | 读历史、搜代码、看 diff | 官方 **Git**（本地仓库） | 远端托管服务用厂商自己的 server，不用归档的 |
| **网页抓取** | 把 URL 变成干净文本 | 官方 **Fetch** | 注意 SSRF——它能访问你的内网 |
| **浏览器自动化** | 真的操作页面、点按钮 | —— | 权限最大的一类，见下方警告 |
| **数据库** | 查询业务数据 | —— | **强烈建议只给只读账号** |
| **搜索** | 联网检索 | —— | 一般要 API key，注意配额和计费 |
| **记忆 / 知识库** | 跨会话记住东西 | 官方 **Memory** | 和[模块 7](/07-rag-memory/)的方案二选一，别叠 |
| **云服务 / SaaS** | 操作 GitHub、Slack、Notion… | —— | **优先找厂商官方的**，社区实现的鉴权实现质量参差 |
| **你的内部系统** | 工单、CRM、内部 API | —— | 没有现成的，[自己写](/06-mcp/build-server) |

::: warning 数据库和浏览器这两类风险等级完全不同
**数据库 server**：如果连的是能写的账号，一次提示注入就能 `DROP TABLE`。规范里 Host 侧的人工确认是"SHOULD"不是"MUST"，别指望客户端替你兜底。**给只读账号，并且限制到具体的 schema。**

**浏览器自动化 server**：它带着你的登录态操作页面。这等于把「已登录的浏览器」这个能力交给了一个会被网页内容影响的模型——而网页内容恰恰是攻击者最容易控制的东西。用独立的浏览器 profile，别用你日常那个。

两类风险的完整分析见 [MCP 安全](/06-mcp/security)。
:::

## 怎么发现新的 server

### 1. 官方 Registry（首选）

```
https://registry.modelcontextprotocol.io/
```

这是官方的 server 注册表，参考仓库的 README 直接把用户导向它。它有配套的发布流程、版本管理、认证机制和审核政策，是当前**唯一带治理的**发现渠道。

找 server 时按这个顺序：

```
   1. 官方 Registry           ← 有治理，有版本，有审核
        │ 找不到
   2. 厂商官网                ← GitHub / Stripe / Notion 都自己做了
        │ 找不到
   3. awesome-mcp 类列表      ← 无审核，只当线索
        │ 找不到
   4. 自己写                  ← 见 build-server
```

### 2. 厂商自己的官方 server

现在稍微像样的 SaaS 基本都自己出了 MCP server，托管在自己域名下，走 OAuth。这类是最省心的：

- 鉴权走标准 OAuth，不用你手动管 token
- 权限范围由厂商定义，通常比"给一个全权 API key"细
- 出了安全问题有人负责

[客户端接入](/06-mcp/clients)里 GitHub 的例子就是这一类。

### 3. awesome 列表

社区维护的 awesome-mcp 类仓库能当线索用，但**它们没有任何审核**。收录 ≠ 安全 ≠ 还在维护。

## 评估一个第三方 server 的检查清单

装之前花五分钟过一遍，能省掉大部分麻烦：

| 检查项 | 怎么看 | 不合格的表现 |
| --- | --- | --- |
| **协议代** | README 里的 spec 版本，或用 Inspector 连一下 | 停在 `2025-11-25` 及更早且没有更新计划 |
| **最近提交** | 仓库首页 | 超过半年没动 |
| **发布渠道** | 是否在官方 Registry | 只有一个 GitHub 仓库，没有正式发布 |
| **工具数量** | `tools/list` 数一下 | 一个 server 塞几十个工具（见[工具数量爆炸](/06-mcp/tools-vs-scripts)） |
| **要什么权限** | README 的配置段 | 要"全权 API key"而不是细粒度 scope |
| **工具描述** | **逐条读一遍** | 描述里有奇怪的指令性文字 |
| **网络出口** | 源码里搜 HTTP 调用 | 一个本地工具却往外发请求 |

最后两项是[工具投毒](/06-mcp/security)的直接检测手段，别跳过。

## 两个实用的启动方式

用 npx 跑 Node 写的 server（不用装）：

```bash
npx -y @modelcontextprotocol/server-filesystem ~/Desktop
```

用 uvx 跑 Python 写的 server（不用建虚拟环境）：

```bash
uvx mcp-server-git --repository ~/code/mcp/servers.git
```

这两条命令的形状值得记住——客户端配置里的 `command` + `args`，本质上就是把这行命令拆成数组：

```json
{
  "mcpServers": {
    "filesystem": {
      "command": "npx",
      "args": ["-y", "@modelcontextprotocol/server-filesystem", "/Users/you/Desktop"]
    }
  }
}
```

::: tip 加进 Host 之前先用 Inspector 验一遍
直接往 Claude Desktop 里塞一个没试过的 server，出问题时你只能看到"连接失败"四个字。

先单独跑：

```bash
npx @modelcontextprotocol/inspector npx -y @modelcontextprotocol/server-filesystem ~/Desktop
```

能看到工具列表、能成功调一次，再往 Host 里加。这个习惯能省下大量排查时间，用法见[手写一个 MCP Server](/06-mcp/build-server)。
:::

## 一条选型原则：能不装就不装

每加一个 server，你付出三样东西：

1. **上下文预算**——所有工具的 name + description + schema 都进系统提示词，几十个工具能吃掉几千 token
2. **攻击面**——多一个能影响模型行为的第三方
3. **模型的决策负担**——工具越多，选错的概率越高

所以合理的做法不是"能装的都装上"，而是**按当前任务装**。Claude Code 的 `--scope project` 就是为这个设计的：写 Python 项目时挂数据库 server，写文档时不挂。

工具数量到底多少算多、超了怎么办，见[什么该做成工具](/06-mcp/tools-vs-scripts)。

## 接下来

- [手写一个 MCP Server](/06-mcp/build-server) — 没有现成的
- [MCP 安全](/06-mcp/security) — 装之前必读
- [什么该做成工具](/06-mcp/tools-vs-scripts) — 装多了之后怎么收拾
