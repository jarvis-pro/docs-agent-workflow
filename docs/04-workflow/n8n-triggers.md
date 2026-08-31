# 触发器全解

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

工作流从哪里开始，决定了它的可靠性上限。这一章把 n8n 的触发器分门别类讲透，重点是 Webhook 的两套 URL、定时任务错过执行怎么办，以及 `--tunnel` 没了之后本地开发怎么收公网回调。

## 触发器的五种类型

| 类型 | 机制 | 代表节点 | 延迟 | 可靠性 |
| --- | --- | --- | --- | --- |
| **Webhook 型** | 外部服务主动推给你 | Webhook、各种 App Trigger、n8n Form、Chat Trigger | 毫秒级 | 取决于对方的重试策略 |
| **定时型** | n8n 自己按时间表跑 | Schedule Trigger | 精确到秒 | 默认调度器**不补跑**错过的 |
| **轮询型** | n8n 定期去问对方"有新的吗" | Google Sheets Trigger、Airtable Trigger 等带 **Poll Times** 参数的 | 等于轮询间隔 | 有游标，但可能重复或漏 |
| **内部型** | n8n 内部事件 | Error Trigger、Execute Sub-workflow Trigger、Workflow Trigger、n8n Trigger | – | – |
| **手动** | 你自己点 | Manual Trigger | – | 只用于开发 |

**选型原则**：能用 Webhook 就别用轮询。轮询是"对方不给你推"时的降级方案，它既有延迟又浪费配额。

## Webhook 节点

### Test URL 和 Production URL 不是一回事

这是新手最大的坑，值得单独一张表：

| | **Test URL** | **Production URL** |
| --- | --- | --- |
| 路径前缀 | `/webhook-test/` | `/webhook/` |
| 什么时候注册 | 点了 **Listen for Test Event**，或对未发布的工作流点 **Execute workflow** | **发布（Publish）工作流时** |
| 有效期 | 一次性/短暂 | 一直有效，直到 Unpublish |
| 数据显示在哪 | **直接显示在画布上** | 不显示在画布，去 **Executions** 标签看 |
| 用途 | 开发调试 | 真实流量 |

::: warning 别把 Test URL 配给外部服务
把 `/webhook-test/xxx` 填进 GitHub/Stripe 的回调设置里，你会得到"调一次成功、再调就 404"的诡异体验——因为 Test URL 只在你按下监听按钮之后注册那一次。

外部服务一律配 **Production URL**，并确认工作流已经 **Publish**。

顺带说一句：**队列模式下 `/webhook-test/*` 必须路由到 main 进程**，不能走 webhook 进程。见[队列模式与扩展](/04-workflow/n8n-scale)。
:::

### 参数

| 参数 | 可选值 |
| --- | --- |
| **HTTP Method** | DELETE / GET / HEAD / PATCH / POST / PUT |
| **Path** | 默认随机生成。可手写，**支持路由参数** |
| **Authentication** | Basic auth / Header auth / **JWT auth** / None |
| **Respond** | Immediately / When Last Node Finishes / Using 'Respond to Webhook' Node / **Streaming response** |
| **Response Code** | 自定义状态码 |
| **Response Data** | All Entries / First Entry JSON / First Entry Binary / No Response Body（仅 When Last Node Finishes 生效） |

**最大载荷 16 MiB**，自建可以用 `N8N_PAYLOAD_SIZE_MAX` 改。

路由参数支持这几种形态：

```
/:variable
/path/:variable
/:variable/path
/:variable1/path/:variable2
/:variable1/:variable2
```

拿到的值在 <code v-pre>$json.params</code> 里。这让 n8n 可以当轻量 API 原型用：`/order/:orderId` 这样的路径直接就能解析。

### 四种响应模式怎么选

| 模式 | 返回什么 | 用在哪 |
| --- | --- | --- |
| **Immediately** | 状态码 + `Workflow got started` | 对方只要"收到了"这个确认，比如 Stripe/GitHub 的事件回调。**推荐默认选它** |
| **When Last Node Finishes** | 状态码 + 最后一个节点的输出 | 简单的同步 API |
| **Using 'Respond to Webhook' Node** | 由 **Respond to Webhook** 节点精确控制 | 需要自定义状态码/头/体，或在流程中途就回复 |
| **Streaming response** | 流式返回 | 下游有支持流式的节点（比如 AI Agent），做聊天接口 |

::: danger 别用同步模式做慢活
选 **When Last Node Finishes** 时，对方的 HTTP 连接会一直挂着等你的工作流跑完。工作流里有个 30 秒的 LLM 调用，对方就得等 30 秒——大多数服务的 webhook 超时是 10 秒以内，超时后它会**重试**，于是你的工作流被触发两次。

正确做法：**Immediately** 立刻回 200，后续处理异步进行。需要回结果就反向调用对方的 API，或者让对方来轮询一个状态接口。
:::

### 节点选项

| 选项 | 说明 |
| --- | --- |
| **Allowed Origins (CORS)** | 允许的跨域来源，逗号分隔，默认 `*` |
| **Binary Property** | 接收文件时写入的二进制属性名（需要 POST/PATCH/PUT） |
| **Ignore Bots** | 忽略链接预览器、爬虫的请求 |
| **IP(s) Allowlist** | IP 白名单，名单外返回 403 |
| **Only Run If** | 表达式，返回 `true` 才真的执行。不匹配的请求返回 200 但**不创建执行记录** |
| **Raw Body** | 收原始 body（验签名时需要） |
| **Response Content-Type** / **Response Headers** / **Response Data** | 自定义响应 |

**Only Run If** 是个被低估的选项：它在 IP 白名单和认证之后、创建执行之前求值，可以用来过滤噪音事件而不污染执行历史。

```javascript
{{ $json.body.action === 'opened' }}
```

注意它的失败策略是**放行**：表达式求值出错时 n8n 记一条警告然后让请求通过，不会挡住流量。

### 安全相关的两次变更

- **1.103.0 起**：Webhook 节点的 `responseData` 不再允许包含 JavaScript；HTML 响应被自动包进沙箱 `<iframe>`
- **1.109.0 起**：HTML 响应改用 **CSP 头**做沙箱，放宽了 iframe 时代的一些限制

影响：如果你用 webhook 返回 HTML 页面，相对路径（`<form action="/">`）不生效，要用绝对 URL；认证头在沙箱里也拿不到。

## Schedule Trigger

### 触发规则

**Trigger Interval** 选一个单位，其余参数跟着变：

| Interval | 参数 |
| --- | --- |
| **Seconds** | Seconds Between Triggers |
| **Minutes** | Minutes Between Triggers |
| **Hours** | Hours Between Triggers + Trigger at Minute（0–59） |
| **Days** | Days Between Triggers + Trigger at Hour + Trigger at Minute |
| **Weeks** | Weeks Between Triggers + Trigger on Weekdays + Hour + Minute |
| **Months** | Months Between Triggers + Trigger at Day of Month（1–31）+ Hour + Minute |
| **Custom (Cron)** | 一条 cron 表达式 |

**一个节点可以加多条 Trigger Rules**，各跑各的时间表。

### Cron 是六位的

n8n 的 cron 表达式**第一位是秒**（可选）：

```
(秒) 分 时 日 月 周
 *   *  *  *  *  *
```

不写秒也能跑，就是标准五位。常用示例：

| 需求 | 表达式 |
| --- | --- |
| 每 10 秒 | `*/10 * * * * *` |
| 每 5 分钟 | `*/5 * * * *` |
| 每小时整点 | `0 * * * *` |
| 每天早 6 点 | `0 6 * * *` |
| 每周一中午 | `0 12 * * 1` |
| 每月 1 号零点 | `0 0 1 * *` |
| 工作日早 9 点 | `0 9 * * 1-5` |
| 每季度首日零点 | `0 0 1 1,4,7,10 *` |

两个容易忘的细节：**`Trigger at Day of Month` 设成 30 或 31，二月就不会触发**（需要"每月最后一天"就用 cron，或者改成每天跑 + IF 判断）；**cron 表达式里用变量，只在发布那一刻求值**，之后改变量的值不会改变已发布工作流的时间表，必须 Unpublish 再 Publish 一次。

时区来源的优先级：**工作流设置的 Timezone** > **实例时区（`GENERIC_TIMEZONE`）** > **默认纽约（EDT）**。这是"定时任务半夜才跑"的头号原因。

## 错过的执行：默认调度器不会补跑

默认情况下 n8n 把定时器放在**内存**里。实例重启、崩溃、升级期间的触发时间点，**直接跳过，不补**。

n8n **2.36.0** 起提供了 **持久化调度器（durable scheduler）**，把调度搬进数据库：

```bash
export N8N_SCHEDULER_ENABLED=true
```

```bash
export N8N_USE_WORKFLOW_PUBLICATION_SERVICE=true
```

::: tip 两个变量必须一起开
只开 `N8N_SCHEDULER_ENABLED` 而不开 `N8N_USE_WORKFLOW_PUBLICATION_SERVICE`，n8n 只会打一条警告，Schedule Trigger **仍然跑在内存调度器上**——看起来配了，实际没生效。

开了之后：重启不丢待跑任务；多 main 时每个任务只被一个实例领走，不再依赖 leader。
:::

打开之后，Schedule Trigger 的 Settings 里多出两个选项（**2.36 起新增的节点才有**）：

| 选项 | 值 |
| --- | --- |
| **If Execution Is Missed** | `Don't Run Missed Executions`（默认，行为同内存调度器）/ `Run the Most Recent Missed Execution`（补跑一次最近的）/ `Run the Most Recent Missed Execution Per Rule`（每条规则各补一次） |
| **Missed Execution Grace Period (Seconds)** | 迟到多久算"错过"。`0` = 用实例设置 `N8N_SCHEDULER_MISFIRE_GRACE`（默认 60 秒）。低于实例下限会被抬高，上限 30 天 |

注意**没有任何策略会逐个重放积压**——最多补跑一次，然后时钟直接跳到下一个正常时间点。

相关变量：

| 变量 | 说明 |
| --- | --- |
| `N8N_SCHEDULER_MISFIRE_GRACE` | 全局宽限期，默认 60 秒 |
| `N8N_SCHEDULER_TRIGGER_NODE_MODE` | `legacy`（默认，按时钟边界对齐）/ `new`（从发布时刻起严格等间隔） |
| `N8N_SCHEDULER_POLL_TRIGGERS_ENABLED` | 让轮询触发器也走持久化调度（**2.33.0 起，尚不完全稳定**） |
| `N8N_POLLER_DURABLE_CURSORS_ENABLED` | 轮询游标存进独立表并与执行一起提交（2.36.0 起） |
| `N8N_METRICS_INCLUDE_SCHEDULER_METRICS` | 暴露调度器 Prometheus 指标 |

`legacy` 与 `new` 的差别只影响"每 N 秒/每 N 分钟"：`legacy` 下"每 7 秒"会在 :56 之后跳回 :00（间隔变成 4 秒），`new` 则严格保持 7 秒。

## 轮询触发器

带 **Poll Times** 参数的 App 触发器（Google Sheets Trigger、Airtable Trigger 等）属于这一类。它们的行为特点：

- 每个节点维护一个**游标**，记录上次读到哪里，所以每次只取新增的
- 默认游标存在工作流静态数据里，**和执行记录是分开保存的**——中间崩溃就会错位，导致漏处理或重复处理
- 打开 `N8N_POLLER_DURABLE_CURSORS_ENABLED` 后游标存进独立表并与执行一起提交，这个问题才彻底解决
- **错过的轮询永远跳过**，不补跑（补跑等于重复拉同一批数据）
- 2.37.0 起单次轮询超过 `N8N_SCHEDULER_POLL_TIMEOUT`（默认 45 秒）会被放弃，游标不动，下次重来

**要开就成对开。** 只开 `N8N_SCHEDULER_POLL_TRIGGERS_ENABLED` 而不开 `N8N_POLLER_DURABLE_CURSORS_ENABLED`，游标还留在工作流静态数据里，反而更容易漏数据或重复处理。官方也明确说轮询这块"还不是 100% 稳定"——生产环境要么两个一起开并盯紧，要么都别开。

## App 触发器与其他核心触发器

n8n 有几百个 App 触发器，实现上就是前面两类：能注册 webhook 的走 webhook，不能的走轮询。节点面板里带 **Poll Times** 参数的就是轮询型。

核心触发器还有这些：

| 节点 | 用途 |
| --- | --- |
| **Manual Trigger** | 编辑器里手动跑。2.0 起 **Start 节点已移除**，用它代替 |
| **Error Trigger** | 接收其他工作流的失败事件，见[错误处理](/04-workflow/n8n-error) |
| **Execute Sub-workflow Trigger**（When Executed by Another Workflow） | 被父工作流调用，见[子工作流](/04-workflow/n8n-subworkflow) |
| **n8n Form** | 生成一个表单页面，提交即触发 |
| **Chat Trigger** | 聊天入口，见下 |
| **MCP Server Trigger** | 把这个工作流暴露成 MCP server，见[模块 6](/06-mcp/) |
| **SSE Trigger** | 订阅 Server-Sent Events 流 |
| **Email Trigger (IMAP)** | 收到邮件时触发 |
| **RSS Feed Trigger** | RSS 有更新时触发 |
| **Workflow Trigger** / **Activation Trigger** / **n8n Trigger** | 工作流被更新/激活、实例事件等内部信号 |
| **Evaluation Trigger** | 跑评估数据集，见[模块 9 · 评估](/09-production/evaluation) |
| **Local File Trigger** | 监听本地文件变化。**2.0 起默认禁用**（在 `NODES_EXCLUDE` 里） |

### Chat Trigger

1.24.0 起可用（取代老的 Manual Chat Trigger）。**每条消息就是一次执行**。

| 设置 | 值 |
| --- | --- |
| **Make Chat Publicly Available** | 开启后选模式：**Hosted Chat**（n8n 托管一个聊天页）/ **Embedded Chat**（用 `@n8n/chat` npm 组件嵌进自己的站点） |
| **Authentication** | None / Basic Auth / n8n User Auth |
| **Make Available in n8n Chat** | 暴露给 Chat Hub，需要填 Agent Name 和 Description。⚠️ **Chat Hub 将在 3.0 退役** |
| **Response Mode** | When Last Node Finishes / **Using Response Nodes**（Chat 节点或 Respond to Webhook）/ **Streaming response** |

常用选项：Allowed Origin (CORS)、Input Placeholder / Title / Subtitle、**Load Previous Session**（要把 memory 子节点**同时**接到 Chat Trigger 和 Agent 上）、Require Button Click to Start Chat、Initial Message(s)。

## 本地开发怎么收公网回调

`n8n --tunnel` 在 **2.0 被移除了**。所有老教程里的 `n8n start --tunnel` 都跑不了。替代方案：

| 方案 | 适合 | 说明 |
| --- | --- | --- |
| **Cloudflare Tunnel** | **推荐**，长期用 | 免费，可以配固定域名，还能叠 Cloudflare Access 做认证 |
| **ngrok** | 临时调试 | 免费版域名每次变 |
| **localtunnel** | 临时调试 | 无需账号 |
| **Tailscale Funnel** | 已经在用 Tailscale 的 | 见[模块 8 · 组网](/08-fleet/networking) |

Cloudflare Tunnel 最快的用法：

```bash
cloudflared tunnel --url http://localhost:5678
```

拿到域名之后必须告诉 n8n，否则它生成的 webhook URL 还是 localhost：

```bash
export N8N_WEBHOOK_URL=https://你的隧道域名/
```

::: warning `N8N_TUNNEL_SUBDOMAIN` 现在有没有用，未核实
这个变量仍然出现在部署环境变量表里，但内置隧道功能已经被移除。它当前是否还有实际作用，我没有从官方文档确认。**别依赖它**，用上面表里的外部方案。
:::

## 常见问题

**Webhook 一直 404**：按顺序查 ① 工作流发布了吗（2.0 起叫 Publish）② 用的是 Production URL 还是 Test URL ③ `N8N_WEBHOOK_URL` 设的是外部能访问到的地址吗 ④ 反代有没有把 `/webhook/` 转发进来。

::: details 同一个事件触发了两次
多半是响应模式选了 **When Last Node Finishes**，工作流跑得比对方的超时长，对方重试了。改成 **Immediately**，或者在流程开头用 Data table / Remove Duplicates 做幂等去重（见[实用配方集](/04-workflow/n8n-recipes)）。
:::

## 接下来

- [错误处理与重试](/04-workflow/n8n-error) — 触发之后失败了怎么办
- [队列模式与扩展](/04-workflow/n8n-scale) — webhook 进程与路由规则
- [模块 8 · 定时与事件驱动](/08-fleet/scheduling) — 把触发器用在多机编排里
