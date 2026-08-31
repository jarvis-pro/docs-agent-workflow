# 模块 4 · 确定性工作流

> **最后更新**：2026-08-31

这是整份手册的**编排层**——保证事情按流程可靠地发生。

它不负责"聪明"，它负责"靠谱"：准时触发、失败重试、并发控制、状态留痕、结果汇总。这些是[模块 5](/05-agent/) 的 Agent 干不好的活。分工的道理见[工作流 vs Agent](/00-foundations/workflow-vs-agent)。

::: danger 先看这条：n8n 已经是 2.x 了
中文圈能搜到的 n8n 教程绝大多数是 **1.x** 时代的，而 n8n 2.0 是一次**大规模破坏性升级**：

- `WEBHOOK_URL` 改名成 `N8N_WEBHOOK_URL`（2.35.0 起旧名废弃）
- `n8n --tunnel` **被删了**
- **MySQL / MariaDB 不再能作为 n8n 的后端数据库**
- `Execute Command` 和 `Local File Trigger` 节点**默认被禁用**
- Code 节点的 Python 从 Pyodide 换成了原生 Python，**写法不兼容**
- "Activate / Deactivate" 改叫 "**Publish / Unpublish**"
- 官方文档站重构过，几乎所有旧 URL 都是 404

**而且 n8n 3.0 计划 2026 年 10 月发布，将彻底取消 npm 安装方式，只支持 Docker。**

照着老教程走会在很多地方卡住，而且报错信息往往看不出根因。本模块基于 **2.36.8（stable）** 编写。
:::

## 本模块地图

| 章节 | 讲什么 |
| --- | --- |
| [n8n 部署](/04-workflow/n8n-install) | Docker Compose、Postgres、环境变量、反代 |
| [核心概念](/04-workflow/n8n-concepts) | 节点、触发器、凭据、连接、执行模型 |
| [数据结构与表达式](/04-workflow/n8n-data) | item/json/binary、<code v-pre>{{ }}</code> 语法、item linking |
| [触发器全解](/04-workflow/n8n-triggers) | Webhook、定时、轮询、事件 |
| [错误处理与重试](/04-workflow/n8n-error) | On Error、Error Workflow、Stop And Error |
| [子工作流与模块化](/04-workflow/n8n-subworkflow) | 拆分复杂流程、复用 |
| [Code 节点](/04-workflow/n8n-code) | JS / 原生 Python、task runner 架构 |
| [AI 节点体系](/04-workflow/n8n-ai-nodes) | 模型、记忆、向量库、嵌入、工具全清单 |
| [AI Agent 节点](/04-workflow/n8n-agent-node) | n8n 里的真 Agent，以及它的边界 |
| [队列模式与扩展](/04-workflow/n8n-scale) | Redis + worker，**社区版免费** |
| [安全与运维](/04-workflow/n8n-security) | 别裸奔、备份、升级 |
| [实用配方集](/04-workflow/n8n-recipes) | 常见需求的现成解法 |
| [Dify：LLMOps 平台](/04-workflow/dify) | 另一条路线，偏 RAG 与应用编排 |
| [替代方案横评](/04-workflow/alternatives) | Coze / Activepieces / Windmill / Node-RED / Zapier / Make |

## 为什么主推 n8n

| 维度 | 说明 |
| --- | --- |
| **可自建** | 完整功能能跑在自己机器上，数据不出门 |
| **节点生态** | 几百个集成，常见 SaaS 基本都有 |
| **AI 支持深** | 内置完整的 LangChain 节点体系，21 家模型提供方、13 种向量库 |
| **MCP 双向** | 既能当 MCP 客户端调外部工具，也能把自己变成 MCP Server 给 Agent 调 |
| **队列模式免费** | 多 worker 水平扩展在社区版就能用 |
| **代码逃生舱** | 节点搞不定的用 Code 节点写 JS/Python |

::: warning 许可证要看清楚
n8n 用的是 **Sustainable Use License**（fair-code），不是 OSI 意义上的开源。核心限制是：

> 只能用于**你自己的内部业务目的**，或**非商业/个人用途**。分发给他人必须免费且非商业。

个人学习和自用完全没问题。但如果你打算基于它做商业产品卖给别人，得先读许可证。

另外一个多数人不知道的细节：文件名含 `.ee.` 或目录名含 `.ee` 的源码**不在这个许可证下**，需要企业许可。
:::

## 社区版到底缺什么

自建时最容易踩的坑是不知道哪些功能被锁了。精确清单：

**免费社区版没有**：

- 自定义变量 `$vars`
- Environments（多环境）
- 外部密钥管理
- 二进制数据外部存储（S3/Azure）
- 日志流（**基础日志是有的**）
- 多主模式（HA）
- Projects（项目分组）
- SSO（SAML / LDAP）
- 工作流与凭据**共享**（只有实例所有者和创建者能访问）
- Git 版本控制

**注册社区版**（填邮箱拿免费 license key）额外解锁：

- Folders（文件夹）
- 编辑器内调试（复制 + 钉住执行数据）
- 自定义执行数据

::: tip 好消息：队列模式是免费的
很多人以为多 worker 扩展要付费。**不是。** 官方明确说明队列模式（Queue mode）包含在社区版里，被锁的只有"多主模式"（多个 main 实例做 HA）和"在设置里查看运行中的 worker"这个 UI。

对个人用户来说，一个 main + 若干 worker 完全够用，而且免费。见[队列模式与扩展](/04-workflow/n8n-scale)。
:::

## n8n 在你的编队里扮演什么角色

回到你的目标——手机发指令、多台机器干活：

```
   你（手机 Telegram）
        │
        ▼
┌───────────────────────────────────────────────┐
│  n8n（中枢机器）                                │
│                                               │
│  [Telegram Trigger] 接收指令                   │
│         ↓                                     │
│  [Switch] 判断派给谁                           │
│         ↓                                     │
│  [HTTP Request] ──▶ worker-1 的 OpenClaw      │
│  [HTTP Request] ──▶ worker-2 的 Claude Code   │
│         ↓                                     │
│  [Merge] 汇总结果                              │
│         ↓                                     │
│  [IF] 失败？ ──▶ [重试] ──▶ [告警]             │
│         ↓                                     │
│  [Telegram] 回报给你                           │
└───────────────────────────────────────────────┘
```

n8n 在这里是**总机**：它不干活，它派活、盯着、收结果、汇报。

具体怎么接见[模块 8 · 指挥中枢设计](/08-fleet/command-center)。

## 保持内容不过期的技巧

n8n 每周二发一个 minor 版本，文档变得很快。有个很好用的办法：

**官方文档站的每一页都提供 Markdown 版本，URL 后加 `.md` 就行。**

```
https://docs.n8n.io/build/work-with-data/understand-n8ns-data-structure.md
```

还有两个给 AI 用的索引：

```
https://docs.n8n.io/llms.txt          # 全站页面索引
https://docs.n8n.io/llms-full.txt     # 全文语料
```

需要核实某个细节时，直接让你的 Agent 去抓这些地址，比看二手教程可靠得多。

## 接下来

- [n8n 部署](/04-workflow/n8n-install) — 从这里开始动手
