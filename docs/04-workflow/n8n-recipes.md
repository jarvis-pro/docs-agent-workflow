# 实用配方集

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

十二个反复用得上的工作流骨架。每个给出节点串法和关键配置，直接照着搭就能跑。前面几章的概念在这里落地。

## 1. 定时抓取 → LLM 总结 → 推送

最常见的"信息助理"骨架。

```
[Schedule Trigger]        每天 08:00（Days / Trigger at Hour = 8）
      ↓
[RSS Read] × N 或 [HTTP Request]
      ↓
[Remove Duplicates]       Operation = Remove Items Processed in Previous Executions
      ↓                   去重键 = 文章 URL
[Limit]                   最多 20 条，防止某天源站抽风
      ↓
[Execute Sub-workflow]    Mode = Run once for each item  ← 绕开子节点表达式陷阱
      ↓                   子工作流内：HTTP 抓正文 → Basic LLM Chain 总结
[Aggregate]               把 N 条总结收成 1 个 item
      ↓
[Telegram / Slack]        发一条汇总消息
```

关键配置：

| 节点 | 设置 |
| --- | --- |
| Schedule Trigger | 工作流设置里的 **Timezone** 一定要设，默认是纽约 |
| Remove Duplicates | 用 **Remove Items Processed in Previous Executions**，跨执行记忆 |
| 子工作流里的 HTTP Request | **Retry On Fail** 开，`maxTries=3`；节点选项 **Timeout** 设 30000 |
| Aggregate | Aggregate = All Item Data，之后用表达式拼 Markdown |

为什么用子工作流而不是直接串 LLM Chain：**AI 子节点里的表达式只认第一个 item**（见[AI 节点体系](/04-workflow/n8n-ai-nodes)），"每 item 一次执行"是唯一干净的绕法。

## 2. 自由文本 → 结构化数据

把邮件、表单、聊天记录变成能入库的字段。

```
[n8n Form Trigger] 或 [Email Trigger (IMAP)]
      ↓
[Information Extractor]        ← 根节点，不是 Agent
      └── OpenAI Chat Model
      ↓
[Edit Fields (Set)]            规范字段名和类型
      ↓
[IF]  必填字段齐了吗？
      ├─ true  → [Postgres / Google Sheets / Data Table] 写入
      └─ false → [Telegram] 通知人工处理
```

**别用 AI Agent 干这活。** Information Extractor 是专门做这件事的根节点：你给它一个字段 schema，它按 schema 输出。比让 Agent 自由发挥快、便宜、稳定得多。

需要更强约束时，用 **Basic LLM Chain + Structured Output Parser**，输出解析失败还可以套一层 **Auto-fixing Output Parser** 让模型自己改。

## 3. 批量处理 + 并发控制

对方有限流，你不能一口气打过去。

```
[上游：N 个 item]
      ↓
[Loop Over Items]              Batch Size = 5
      ├─(loop 分支)─▶ [HTTP Request]  ← Retry On Fail 开
      │                    ↓
      │              [Wait]   Amount = 2 秒
      │                    ↓
      │              （连回 Loop Over Items 的输入）
      └─(done 分支)─▶ [Aggregate] → 后续
```

| 参数 | 怎么定 |
| --- | --- |
| **Batch Size** | 对方限流是 10 QPS 就设 5，留余量 |
| **Wait 的时长** | `批次大小 ÷ 允许QPS` 再乘个 1.5 |
| **HTTP Request 的 Retry On Fail** | 开着，`waitBetweenTries=2000`（上限 5000ms，见[错误处理](/04-workflow/n8n-error)） |

::: tip 别忘了把 done 分支接出去
**Loop Over Items 有两个输出：`done` 和 `loop`。** 新手最常见的错误是只接了 `loop`，结果循环跑完之后流程就断了，后面的汇总节点永远不执行。

`loop` 分支的末尾要连回 Loop Over Items 节点本身，`done` 分支才是循环结束后的出口。
:::

## 4. 全站统一的失败告警

建一次，所有工作流共用。

```
错误处理工作流：
[Error Trigger]
      ↓
[Edit Fields (Set)]     统一提取字段，兼容两种载荷结构
      ↓
[Telegram / Slack]      发告警
      ↓
[Data Table]            记一行，方便统计失败率
```

Edit Fields 里的表达式必须**同时兜住两种载荷结构**（普通失败 vs 触发器失败）：

```javascript
{{ $json.workflow.name }}
{{ $json.execution?.error?.message ?? $json.trigger?.error?.message ?? '未知错误' }}
{{ $json.execution?.lastNodeExecuted ?? '(触发器阶段失败)' }}
{{ $json.execution?.url ?? '(执行未保存)' }}
```

建好之后，去每个业务工作流的 **Settings → Error Workflow** 里选它。

## 5. 幂等去重

同一件事被触发两次时不重复处理。三种做法，按场景选：

| 做法 | 适合 | 怎么做 |
| --- | --- | --- |
| **Remove Duplicates 节点** | 同一次执行内、或跨执行的简单去重 | 三种 Operation：**Remove Items Repeated Within Current Input**（本次输入内去重）/ **Remove Items Processed in Previous Executions**（跨执行去重）/ **Clear Deduplication History**（清空记忆） |
| **Data Table 查表** | 需要持久、可查询、可人工干预 | 处理前 Get Row，命中就走"已处理"分支；处理后 Insert Row |
| **对方的幂等键** | 对方 API 支持 | 请求头带 `Idempotency-Key`，值用业务 ID |

Data Table 版本的串法：

```
[Webhook]
      ↓
[Data Table]   Operation = Get Row(s)，筛选 event_id = {{ $json.body.id }}
      ↓
[IF]  查到了吗？
      ├─ true  → [No Operation]      已处理，直接结束
      └─ false → [Data Table] Insert Row（标记处理中）
                       ↓
                 [真正的业务逻辑]
                       ↓
                 [Data Table] Update Row（标记完成）
```

注意 **Data tables 有每实例 200 MiB 的默认上限**（`N8N_DATA_TABLES_MAX_SIZE_BYTES`），当去重表用要定期清理老记录。

## 6. 分页拉取 API

HTTP Request 节点内置分页，不用写循环。

在 HTTP Request 节点的 **Options** 里加 **Pagination**：

| 分页方式 | 配置 |
| --- | --- |
| **页码递增** | Pagination Mode = Update a Parameter in Each Request；参数 `page` = <code v-pre>{{ $pageCount + 1 }}</code> |
| **offset** | 参数 `offset` = <code v-pre>{{ $pageCount * 100 }}</code> |
| **游标 / next 链接** | Pagination Mode = Response Contains Next URL；URL = <code v-pre>{{ $response.body.next }}</code> |

分页里能用的三个内置变量（官方文档确认的就这三个）：

| 变量 | 含义 |
| --- | --- |
| <code v-pre>$pageCount</code> | 已经取了几页 |
| <code v-pre>$request</code> | 本次发出的请求对象 |
| <code v-pre>$response</code> | 响应对象，含 `.body` / `.headers` / `.statusCode` |

拉回来之后接 **Split Out** 把 `results` 摊成多个 item。

::: warning 分页的停止条件与页数上限，选项名我没核实
官方 HTTP Request 节点文档只列出了 **Pagination Mode** 这一个参数和上面三个变量，**没有**给出"停止条件"和"最大页数"这两个选项的确切 UI 名称——节点里是有对应设置的，但我没能从文档确认它们叫什么。用之前自己在节点面板里对一下。

不管叫什么，**这两项都必须配**：停止条件写错、又没有页数上限时，分页会一直打对方的接口，直到内存爆掉或者你的 IP 被封。保底做法是在下游加一个 **Limit** 节点兜住条数。
:::

## 7. 文件处理

```
[Webhook / Google Drive Trigger]
      ↓
[HTTP Request]           下载文件，Response Format = File
      ↓
[Extract from File]      PDF / CSV / XLSX / 文本 → json
      ↓
[Code 或 Edit Fields]    处理
      ↓
[Convert to File]        转回 CSV / JSON / 文本
      ↓
[HTTP Request / S3 / Google Drive]  上传
```

::: warning 队列模式下别让大文件进 n8n
队列模式**不支持 filesystem 二进制存储**（worker 和 main 不共享文件系统），默认落到 `database`——文件内容直接进 Postgres。几个几十 MB 的文件就能把数据库撑起来。`s3` 模式是 **Enterprise 功能**。

务实的做法：**n8n 只传 URL 和元数据，文件本身让外部服务处理**。真需要在 n8n 里过一遍就限制大小，webhook 侧用 `N8N_PAYLOAD_SIZE_MAX`（默认 16 MiB）卡住。
:::

## 8. 调用外部 Agent 并等结果

n8n 是编排层，重活交给[模块 5](/05-agent/) 的 Agent 运行时。**别用同步 HTTP 等一个跑十分钟的 Agent。**

### 方案 A：回调（推荐）

```
n8n 侧（派活）                          Agent 侧
[Trigger]
   ↓
[Data Table] 建一行 task，状态 = running
   ↓
[HTTP Request] POST /run  ──────────▶  接单，返回 202 + task_id
   payload 里带 callback_url                  ↓
   = {{ $execution.resumeUrl }} 或             （干活，几分钟到几小时）
     一个专门的 webhook 地址                    ↓
   ↓                                   POST 回调 ─┐
[结束这次执行]                                      │
                                                  │
n8n 侧（收结果，另一个工作流）                        │
[Webhook] ◀───────────────────────────────────────┘
   ↓
[Data Table] 更新状态 = done
   ↓
[Telegram] 通知你
```

### 方案 B：轮询

对方不支持回调时：

```
[Schedule Trigger]  每 1 分钟
      ↓
[Data Table]  Get Rows，筛选 status = running
      ↓
[HTTP Request]  GET /status/{{ $json.task_id }}
      ↓
[Switch]  按返回状态分流
      ├─ done    → [Data Table 更新] → [Telegram 通知]
      ├─ failed  → [Telegram 告警]
      └─ running → [No Operation]（下一轮再看）
```

### 方案 C：Wait 节点

工作流中途 **Wait** 节点选 **On Webhook Call**，会给出一个 resume URL，让对方干完调它。适合等待时间不确定但不太长的场景。

**选哪个**：能回调就回调（方案 A）；对方是个只有查询接口的黑盒就轮询（方案 B）；一次性的短任务用 Wait（方案 C）。理由和权衡见[模块 8 · 任务派发模式](/08-fleet/dispatch)。

## 9. Webhook：立刻回 200，异步处理

外部服务的 webhook 超时通常在 10 秒以内，超时会重试。

```
[Webhook]
   Respond = Immediately        ← 关键
   Options → Only Run If = {{ $json.body.action === 'opened' }}   ← 过滤噪音
      ↓
[真正的处理逻辑，爱跑多久跑多久]
```

**Respond = Immediately** 让 n8n 立刻返回 200，对方不会重试，你的工作流慢慢跑。

如果必须返回处理结果，用 **Respond to Webhook** 节点放在流程靠前的位置——先回响应，再继续往下做重活。

## 10. 扇出到多台机器再汇总

"董事长模式"的核心骨架。

```
[Telegram Trigger]  收到指令
      ↓
[Code / Switch]     拆分任务、决定派给谁
      ↓
[Loop Over Items]   或者直接多分支
      ↓
[HTTP Request] ──▶ worker-1
[HTTP Request] ──▶ worker-2       ← 这些是并行分支
[HTTP Request] ──▶ worker-3
      ↓
[Merge]             Mode = Combine / Append，等所有分支
      ↓
[IF]  有失败的吗？
      ├─ true  → [重试或告警]
      └─ false → [Aggregate] → [Telegram] 汇报
```

三个注意点：

1. **每个 HTTP Request 都要单独配 Retry On Fail 和 Timeout**——一台机器挂了不该拖垮整批
2. On Error 设成 `Continue (using error output)`，把失败的分支单独收集
3. 执行顺序 v1 下分支按画布**从上到下**执行；真要并行且互不依赖，用 Merge 汇合而不是依赖顺序

完整案例见[模块 8 · 完整案例走通](/08-fleet/case-study)。

## 11. 定时补偿：捞回丢掉的任务

队列模式下 **2.0 移除了 stalled job 的自动重试**（`QUEUE_WORKER_MAX_STALLED_COUNT` 没了），worker 被 OOM kill 掉的任务不会自动重跑。自己补一个：

```
[Schedule Trigger]  每 15 分钟
      ↓
[Data Table]  Get Rows：status = running 且 updated_at 早于 30 分钟前
      ↓
[IF]  有吗？
      ├─ 有 → [Data Table] 重置状态为 pending
      │            ↓
      │       [Execute Sub-workflow] 重新派发
      │            ↓
      │       [Telegram] "捞回 N 个卡住的任务"
      └─ 没有 → [No Operation]
```

这个模式的前提是**任务状态记在 Data table 或数据库里**，而不是只存在 n8n 的执行记录里。见[模块 8 · 队列与状态机](/08-fleet/queue)。

## 12. 用 Data table 当轻量状态机

n8n 自带的表格存储（**Data Table 节点**），适合存任务状态、去重键、配置项、小规模缓存。

| 操作 | 用途 |
| --- | --- |
| **Insert Row** | 新建任务 |
| **Get Row(s)** | 按条件查 |
| **Update Row** | 改状态 |
| **Upsert Row** | 有则更新无则插入，**幂等写入首选** |
| **Delete Row** | 清理 |

表级操作：Create / Delete / List / Update Table。UI 的 **Data tables** 标签里能直接建表、**导入 CSV**、**下载 CSV**。

三条限制要记住：

- 每实例默认总量上限 **200 MiB**（`N8N_DATA_TABLES_MAX_SIZE_BYTES`），80% 警告、100% 硬停
- **不支持从 Code 节点直接编程访问**——只能通过 Data Table 节点
- 它是项目范围的，不是全局共享的

::: tip 什么时候用 Data table，什么时候上真数据库
**Data table 适合**：任务状态、去重键、开关配置、小规模映射表——总之是"n8n 自己用的元数据"。

**该上 Postgres 的信号**：数据量接近 200 MiB、需要在 n8n 之外查询、需要复杂 JOIN、需要事务。

界线其实很简单：**这份数据只有 n8n 关心 → Data table；别的系统也要读 → 真数据库。**
:::

## 接下来

- [Dify：LLMOps 平台](/04-workflow/dify) — 另一条路线，RAG 和应用编排更强
- [模块 8 · 指挥中枢设计](/08-fleet/command-center) — 把这些配方组装成一个中枢
- [模块 10 · 实战项目](/10-projects/) — 完整跑通的项目
