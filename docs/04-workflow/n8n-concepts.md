# n8n 核心概念

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

装好之后先别急着连节点。n8n 有几个概念不搞清楚，后面 80% 的"为什么没跑起来"都源于此：**发布**、**执行顺序**、**连接类型**、**凭据归属**。

## 一个工作流由什么组成

```
   触发器节点            普通节点            普通节点
  ┌───────────┐       ┌──────────┐       ┌──────────┐
  │ Webhook   │──────▶│ IF       │──────▶│ Slack    │
  │ (Trigger) │  连接 │          │       │          │
  └───────────┘       └────┬─────┘       └──────────┘
                           │ false 分支
                           ▼
                      ┌──────────┐
                      │ NoOp     │
                      └──────────┘
```

| 组成 | 说明 |
| --- | --- |
| **节点（node）** | 一步操作。每个节点接收 item 数组、输出 item 数组 |
| **连接（connection）** | 节点之间的线，决定数据往哪流 |
| **触发器（trigger）** | 工作流的入口。**一个工作流至少要有一个触发器才能运行** |
| **凭据（credential）** | 与节点分开存储的密钥/token，加密存在数据库里 |
| **执行（execution）** | 一次完整的运行记录 |

## 节点的四大类

| 类型 | 干什么 | 例子 |
| --- | --- | --- |
| **触发器节点** | 启动工作流 | Webhook、Schedule Trigger、Telegram Trigger、Error Trigger |
| **核心节点** | 通用逻辑与数据处理，不绑定具体服务 | IF、Switch、Merge、Code、HTTP Request、Edit Fields (Set) |
| **应用节点** | 对接某个具体 SaaS | Slack、Notion、Google Sheets、Postgres |
| **集群节点（cluster nodes）** | AI 相关，由**根节点 + 子节点**组成 | AI Agent（根）+ Chat Model（子）+ Memory（子） |

集群节点是 AI 部分最容易困惑的地方：**子节点不在主数据流上**，它是挂在根节点下方的"能力插槽"。

```
              ┌─────────────────────┐
   main ─────▶│     AI Agent        │─────▶ main
              │      (根节点)        │
              └──┬────┬────┬────┬───┘
                 │    │    │    │        ← 这些不是数据流，是能力插槽
        Chat Model  Memory Tool  Tool
```

详见 [AI 节点体系](/04-workflow/n8n-ai-nodes)。

## 连接类型

主数据流走 `main` 连接，AI 集群节点各有各的连接类型：

| 连接 | 谁用 |
| --- | --- |
| `main` | 普通节点之间的数据流 |
| `ai_languageModel` | Chat Model 子节点 → 根节点 |
| `ai_memory` | Memory 子节点 → Agent |
| `ai_tool` | Tool 子节点 → Agent |
| `ai_embedding` / `ai_document` / `ai_textSplitter` | 向量库与文档加载链路 |
| `ai_outputParser` / `ai_retriever` / `ai_reranker` | 输出解析、检索、重排 |

不用背，UI 上插槽的形状和位置已经限死了能连什么。但看别人的工作流 JSON 时，`connections` 里出现的就是这些名字。

## 凭据：和节点分开的东西

凭据是**独立对象**，不属于任何一个工作流：

- 一次配置，多个工作流/多个节点共用
- 值用 `N8N_ENCRYPTION_KEY` 加密后存进数据库
- 编辑器里保存后**不再显示明文**
- 社区版**没有凭据共享**：只有实例所有者和创建者能用

::: danger 凭据是 n8n 最值钱也最危险的部分
一个跑了半年的 n8n 里通常存着：云厂商 key、数据库密码、各种 SaaS token、模型 API key。任何能进 n8n UI 的人都能拿这些凭据发请求（虽然看不到明文，但能"用"）。

所以[安全与运维](/04-workflow/n8n-security)那一章不是可选阅读。
:::

## 执行模型

### 手动执行 vs 生产执行

| | 手动执行 | 生产执行 |
| --- | --- | --- |
| 怎么触发 | 编辑器里点 **Execute workflow** | 真实触发器触发（webhook 命中、定时到点、事件到达） |
| 数据显示 | 直接显示在画布上，每个节点点开就能看 | **不显示在画布**，去 **Executions** 标签看 |
| 用的 webhook URL | Test URL（`/webhook-test/`） | Production URL（`/webhook/`） |
| 需要发布吗 | 不需要 | **需要** |

这张表解释了新手最常见的困惑："我在编辑器里跑得好好的，为什么外部调用没反应？"——因为你调的是 Test URL，而 Test URL 只在你点了 **Listen for Test Event** 之后才短暂注册。

### 节点是逐 item 执行的

一个节点收到 3 个 item，默认就执行 3 次（比如创建 3 张 Trello 卡）。这是 n8n 最核心的心智模型，[数据结构与表达式](/04-workflow/n8n-data)专门讲。

想只跑一次？节点 Settings 里开 **Execute Once**（只用第一个 item）。

## Publish / Unpublish：2.0 最容易踩的改名

::: warning "Activate" 这个词已经没有了
n8n 2.0 把工作流的启用/停用从 **Activate / Deactivate** 改名成 **Publish / Unpublish**。

改的不只是 UI 文案：

| 1.x | 2.x |
| --- | --- |
| Activate 开关 | **Publish** 按钮 |
| CLI `n8n update:workflow --active=true` | **`n8n publish:workflow --id=<id>`** |
| CLI `n8n update:workflow --active=false --all` | **`n8n unpublish:workflow --all`** |
| 外部 hook `workflow.activeChange` | **`workflow.published`**（旧的已废弃） |

所有老教程里"点右上角 Active 开关"的说法，对应现在的 **Publish**。

两个 CLI 细节：**`publish:workflow` 故意不支持 `--all`**（防止在生产环境误批量发布），只能一个个按 ID 发；而 `unpublish:workflow --all` 是有的。另外这些命令直接改数据库，**n8n 正在运行时执行需要重启才生效**。
:::

**保存 ≠ 发布。** 保存只是存草稿；只有发布之后：

- Production webhook URL 才注册
- Schedule Trigger 才开始计时
- 轮询触发器才开始轮询
- 这个工作流才能被 **Call n8n Workflow Tool** 在生产模式下调用（见 [AI Agent 节点](/04-workflow/n8n-agent-node)的坑）

## 执行顺序：v1 和 v0

多分支工作流里，n8n 有两套执行顺序：

| 版本 | 行为 |
| --- | --- |
| **v1（推荐，1.0 之后新建的工作流默认）** | **逐分支跑完**。分支顺序按它们在画布上的位置：**从上到下**；高度相同则**从左到右** |
| **v0（遗留，1.0 之前建的工作流）** | 先跑每个分支的第一个节点，再跑每个分支的第二个节点……（广度优先） |

```
v1（推荐）                        v0（遗留）
  A ─┬─▶ B1 ─▶ B2                  A ─┬─▶ B1 ─▶ B2
     └─▶ C1 ─▶ C2                     └─▶ C1 ─▶ C2

顺序：A, B1, B2, C1, C2           顺序：A, B1, C1, B2, C2
```

**为什么要在意**：如果你的两条分支有先后依赖（比如一条写数据库、另一条读它），v0 会让你写的顺序失效。**新建工作流保持 v1，别动。**

在 **工作流设置 → Execution order** 里改。

::: tip 画布位置真的会影响执行顺序
v1 下分支顺序取决于**节点在画布上的 Y 坐标**。也就是说，你把一个分支往上拖一点，执行顺序就变了。

这不是 bug 是设计。反过来说：**想让某条分支先跑，就把它摆在上面**。
:::

## 工作流设置全表

三个点菜单 → **Settings**：

| 设置 | 说明 |
| --- | --- |
| **Execution order** | v1（推荐）/ v0（遗留），见上 |
| **Error Workflow** | 本工作流失败时触发的工作流，必须以 Error Trigger 开头。见[错误处理](/04-workflow/n8n-error) |
| **This workflow can be called by** | 谁能把它当子工作流调用。见[子工作流](/04-workflow/n8n-subworkflow) |
| **Timezone** | 本工作流时区。**不设就用实例时区；实例也不设，默认是纽约（EDT）** |
| **Save failed production executions** | 失败的生产执行是否留档 |
| **Save successful production executions** | 成功的生产执行是否留档（量大时可以关，省数据库） |
| **Save manual executions** | 编辑器里手动跑的是否留档 |
| **Save execution progress** | 逐节点保存执行数据。开了之后**出错可以从断点续跑**，代价是延迟增加 |
| **Timeout Workflow** + **Timeout After** | 超过设定时间就取消这次执行 |
| **Redact production execution data** | 生产执行的节点输入输出打码（防止敏感数据留在执行历史里） |
| **Redact manual execution data** | 手动执行的数据打码。实例管理员可以强制开启并锁死 |
| **Estimated time saved** | 每次执行大约省多少分钟，喂给 Insights 统计 |
| **Custom span attributes** | 给 OpenTelemetry span 加自定义属性（自建 Enterprise） |

生产环境上线前值得逐个确认三项：**Timezone** 设成 `Asia/Shanghai`（比只设实例级更保险）；高频工作流把 **Save successful production executions** 关掉、只留失败记录，省数据库；**Timeout Workflow** 一定要开并给个上限（比如 10 分钟）——不设超时的工作流卡住时会一直占着 worker。

## 调试的几个基本动作

| 动作 | 怎么用 |
| --- | --- |
| **Pin data（钉住数据）** | 在某个节点上钉住一份输出，后面重跑时不再真的调用外部服务。调试下游节点必备 |
| **Execute step** | 只跑单个节点（用上游已有的数据） |
| **Executions 标签** | 看历史执行、每个节点的输入输出 |
| **从历史执行加载数据** | 把某次失败执行的数据拉回编辑器接着调 |

注意"复制 + 钉住执行数据"属于**注册社区版**功能（填邮箱拿免费 license key 就能解锁），未注册的纯社区版没有。

## 常见问题

::: details 定时任务不触发
按顺序查：① 发布了吗 ② 时区对吗（工作流设置 → Timezone，默认纽约）③ 实例是不是在触发时间点上正好是停机状态——默认的内存调度器**不会补跑错过的执行**。见[触发器全解](/04-workflow/n8n-triggers)里的持久化调度器。
:::

::: details 两条分支的执行顺序和我预期的不一样
v1 下按画布位置排序：上面的先跑，同高度左边的先跑。把想先跑的分支往上拖。或者干脆别依赖顺序，用 Merge 节点显式汇合。
:::

## 接下来

- [数据结构与表达式](/04-workflow/n8n-data) — item / json / binary，以及 <code v-pre>{{ }}</code> 表达式怎么写
- [触发器全解](/04-workflow/n8n-triggers) — Webhook、定时、轮询各自的脾气
- [错误处理与重试](/04-workflow/n8n-error) — 让失败可控
