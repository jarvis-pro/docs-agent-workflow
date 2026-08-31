# 错误处理与重试

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

工作流的价值不在于跑通一次，而在于失败时你知道、能重来、不丢数据。n8n 的错误处理分三层，把这三层配全，才算能上生产。

## 三层防线

```
┌─────────────────────────────────────────────────────┐
│ 第 3 层：实例级                                       │
│   执行历史、告警、日志、监控指标                        │
├─────────────────────────────────────────────────────┤
│ 第 2 层：工作流级                                     │
│   Error Workflow（失败时跑另一个工作流）                │
│   Timeout Workflow（超时就掐掉）                       │
├─────────────────────────────────────────────────────┤
│ 第 1 层：节点级                                       │
│   Retry On Fail（重试）                               │
│   On Error（失败之后往哪走）                           │
│   Always Output Data（空结果不算失败）                 │
└─────────────────────────────────────────────────────┘
```

顺序很重要：**先在节点级把可恢复的错误吃掉，剩下真正的失败才交给 Error Workflow 告警。** 反过来做的话，一个偶发的 502 就会给你发一条告警。

## 节点级设置

打开任意节点 → **Settings** 标签：

| UI 标签 | 说明 | 工作流 JSON 里的键 |
| --- | --- | --- |
| **Always Output Data** | 节点没有输出时也输出一个空 item，让流程继续 | `alwaysOutputData` |
| **Execute Once** | 只用第一个 item 执行一次 | `executeOnce` |
| **Retry On Fail** | 失败时自动重试 | `retryOnFail` |
| ↳ **Max Tries** | 最多尝试几次 | `maxTries` |
| ↳ **Wait Between Tries (ms)** | 每次之间等多久 | `waitBetweenTries` |
| **On Error** | 失败后的走向，三选一 | `onError` |
| **Custom Span Attributes** | OpenTelemetry span 属性（自建 Enterprise） | – |

`onError` 的三个取值：

| UI 选项 | JSON 值 | 行为 |
| --- | --- | --- |
| **Stop Workflow** | `stopWorkflow` | 默认。整个执行标记为失败并停止 |
| **Continue** | `continueRegularOutput` | 带着最后一份有效数据从**正常输出**继续往下走 |
| **Continue (using error output)** | `continueErrorOutput` | 节点长出**第二个输出口**，错误从那条分支流出 |

`continueOnFail` 是被 `onError` 取代的**遗留**键，老工作流 JSON 里还会见到，新的别写。

::: tip 重试的默认值和上下限（读源码确认）
- `maxTries` 默认 **3**，会被夹到 **[2, 5]** 区间——填 1 会变成 2，填 10 会变成 5
- `waitBetweenTries` 默认 **1000 ms**，会被夹到 **[0, 5000]** 区间

也就是说 n8n 的节点级重试**最多 5 次、最长每次等 5 秒**。想要指数退避或者更长的等待，得自己用 Wait 节点 + Loop Over Items 搭，见[实用配方集](/04-workflow/n8n-recipes)。
:::

### 错误输出分支怎么用

选 `Continue (using error output)` 之后节点会多出一个输出口：

```
              ┌───────────────┐   ✅ 成功
   ─────────▶ │ HTTP Request  │──────────▶ [处理结果]
              │               │
              │               │   ❌ 失败
              └───────────────┘──────────▶ [记录到 Data table] ─▶ [Slack 告警]
```

错误分支流出的 item 里带着 `error` 字段，可以直接拿来发告警。**这是做"失败不中断、但要留痕"最干净的写法**，比 `Continue` 好——`Continue` 会让失败的数据混进正常流程，下游节点拿到一堆残缺字段还继续跑。

### Always Output Data 的正确用法和陷阱

有些节点查不到东西时输出 0 个 item，下游节点因此完全不执行。开 **Always Output Data** 让它输出一个空 item，流程就能继续（下游用 IF 判断为空再分流）。

n8n 会在 **IF 节点**上对这个选项发警告——因为 IF 拿到空 item 后可能一直往同一个分支走，配合循环就成了死循环。

## 工作流级：Error Workflow

在 **工作流设置 → Error Workflow** 里选一个工作流。本工作流失败时，它会被调用。

**被选中的工作流必须以 Error Trigger 节点开头。**

搭建步骤：

1. 新建工作流，第一个节点选 **Error Trigger**
2. 后面接你的告警手段（Telegram / Slack / 邮件 / 写数据库）
3. 保存，起个名字比如 `Error Handler`
4. 回到业务工作流 → Settings → Error workflow → 选它

一个 Error Workflow 可以给多个工作流共用——**建议就建一个，全站复用**。

### Error Trigger 收到的数据

正常情况（错误发生在中途某个节点）：

```json
[
  {
    "execution": {
      "id": "231",
      "url": "https://n8n.example.com/execution/231",
      "retryOf": "34",
      "error": {
        "message": "Example Error Message",
        "stack": "Stacktrace"
      },
      "lastNodeExecuted": "Node With Error",
      "mode": "manual"
    },
    "workflow": {
      "id": "1",
      "name": "Example Workflow"
    }
  }
]
```

字段可用性：

| 字段 | 什么时候没有 |
| --- | --- |
| `execution.id` | 执行没被保存进数据库时；错误发生在触发器节点时 |
| `execution.url` | 同上 |
| `execution.retryOf` | 只有当这次执行是重试时才有 |

::: warning 触发器自己出错时，载荷结构是另一套
如果失败发生在**触发器节点本身**（比如 webhook 注册失败、凭据过期导致轮询挂了），`execution{}` 里信息很少，取而代之的是 `trigger{}`：

```json
{
  "trigger": {
    "error": {
      "context": {},
      "name": "WorkflowActivationError",
      "cause": { "message": "", "stack": "" },
      "timestamp": 1654609328787,
      "message": "",
      "node": {}
    },
    "mode": "trigger"
  },
  "workflow": { "id": "", "name": "" }
}
```

**后果**：如果你的 Error Handler 里直接写 <code v-pre>{{ $json.execution.error.message }}</code>，遇到触发器错误时会拿到 `undefined`，告警发出去是空的。

正确写法是两边都兜住：

```javascript
{{ $json.execution?.error?.message ?? $json.trigger?.error?.message ?? '未知错误' }}
```
:::

想换用别的节点类型当错误触发器，改 `NODES_ERROR_TRIGGER_TYPE`（默认 `n8n-nodes-base.errorTrigger`）。

## 主动失败：Stop And Error 节点

业务上判定"这不应该发生"时，用 **Stop And Error** 节点主动让执行失败——这样它会进执行历史的失败列表，也会触发 Error Workflow。

典型用法：

```
[HTTP Request] ─▶ [IF: 返回的 status 是 ok 吗]
                     │ true  ─▶ 继续正常流程
                     │ false ─▶ [Stop And Error: "上游返回 " + status]
```

比起让流程默默走完，这样做的好处是**失败可见、可统计、可告警**。

## 超时

| 层级 | 怎么设 |
| --- | --- |
| **工作流** | 工作流设置 → **Timeout Workflow** 打开，填 **Timeout After**（时/分/秒） |
| **实例默认** | 环境变量控制的全局工作流超时（见官方 "Configure workflow timeouts"） |
| **单个 HTTP 调用** | HTTP Request 节点选项里的 **Timeout**（毫秒） |

n8n **没有**通用的"节点级超时"设置。想给某一步加时限，要么用该节点自己的 timeout 选项，要么把它拆进子工作流再给子工作流设超时。

::: danger 不设超时的工作流会一直占着 worker
一个卡在等待外部服务的执行，在队列模式下会一直占着一个 worker 并发位。几个这样的执行就能把整个实例堵死，表现是"新任务全在排队但 CPU 是空的"。

**每个会调用外部服务的工作流都该设 Timeout Workflow。** 给个比正常耗时大 3–5 倍的值即可。
:::

## 重试之前先想清楚幂等

自动重试的前提是**这个操作重复执行是安全的**。

| 操作 | 能不能无脑重试 |
| --- | --- |
| GET 查询 | ✅ 可以 |
| 幂等的 upsert（按唯一键） | ✅ 可以 |
| 发消息 / 发邮件 | ❌ 会重复发 |
| 创建订单 / 扣款 | ❌ 会重复创建 |
| 追加写文件 / 追加行 | ❌ 会重复 |

不幂等的操作有两条路：

1. **对方支持幂等键**：在请求里带一个稳定的 `Idempotency-Key`（比如用 <code v-pre>$execution.id</code> 或业务 ID）
2. **自己做去重**：写之前先用 **Data table** 或 **Remove Duplicates** 节点查一下这条有没有处理过

配方见[实用配方集](/04-workflow/n8n-recipes)的"去重"和"失败告警"两节。

## 一套推荐配置

给"调外部 API 然后写库"这类典型工作流的默认配置：

| 位置 | 设置 |
| --- | --- |
| HTTP Request 节点 | **Retry On Fail** 开，`maxTries=3`，`waitBetweenTries=2000`；节点选项里 **Timeout** 设 30000 ms |
| 写入节点（数据库/SaaS） | **On Error** = `Continue (using error output)`，错误分支接告警 |
| 查询类节点 | **Always Output Data** 开，下游用 IF 判空 |
| 工作流设置 | **Error Workflow** 指向全站统一的 `Error Handler`；**Timeout Workflow** 开，给 10 分钟 |
| 工作流设置 | **Save failed production executions** 开（默认就是开的，别关） |

## 常见问题

::: details 重试次数填了 10，实际只试了 5 次
n8n 会把 `maxTries` 夹在 [2, 5]。需要更多次数就自己用 Loop Over Items + Wait 节点实现，或者靠外层的重试机制（比如让调用方重试）。
:::

::: details Error Workflow 没被触发
① 目标工作流第一个节点是 **Error Trigger** 吗 ② 业务工作流的 Settings 里选对了吗 ③ 出错的节点是不是设了 `On Error = Continue`——那样执行不算失败，自然不触发 ④ 手动执行默认也会触发，但如果关了"保存手动执行"，`execution.id` 会是空的。
:::

## 接下来

- [子工作流与模块化](/04-workflow/n8n-subworkflow) — 把易错的部分隔离出去
- [实用配方集](/04-workflow/n8n-recipes) — 幂等去重、失败告警的现成写法
- [模块 9 · 可靠性设计](/09-production/reliability) — 更宏观的失败处理策略
