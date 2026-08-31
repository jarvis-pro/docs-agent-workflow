# 成本、限流与缓存

> **最后实测**：2026-08-31 · **对应版本**：Anthropic 官方文档 `platform.claude.com/docs`（其他厂商的具体数字见各自官网）

这一章讲怎么让 API 账单**可预测**。不是"省钱技巧合集"，是一套有先后顺序的方法：先量，再上不损失质量的免费手段，最后才考虑降质量换钱。

## 先算清楚账单是怎么来的

```
月账单 = Σ 每次请求 (
            未命中缓存的输入 token × 输入单价
          + 写入缓存的 token     × 输入单价 × 1.25 或 2
          + 命中缓存的 token     × 输入单价 × 0.1
          + 输出 token          × 输出单价
        )
        + 失败重试白花的钱
```

新手最容易低估的两项：

### 1. 输出比输入贵好几倍

| 模型 | 输入 $/MTok | 输出 $/MTok | 倍数 |
| --- | ---: | ---: | ---: |
| Claude Opus 5 | 5 | 25 | 5× |
| Claude Sonnet 5 | 2 | 10 | 5× |
| Claude Haiku 4.5 | 1 | 5 | 5× |
| GPT-5.6 Terra | 2 | 12 | 6× |
| GPT-5.6 Luna | 0.20 | 1.20 | 6× |

所以"让模型别废话"是**真的省钱**，不只是体验问题。系统提示词里一句"直接给结论，不要复述问题"，在高频任务上一个月能差出一大截。

### 2. Agent 的成本是平方级增长的

无状态 API 意味着第 N 轮要重发前 N-1 轮的全部内容：

| 轮次 | 这一轮发送的输入量 |
| --- | --- |
| 1 | 系统提示 + 问题 |
| 2 | 系统提示 + 问题 + 第 1 轮问答 |
| ... | ... |
| 20 | 系统提示 + 前 19 轮的全部内容 |

一个 20 轮的 Agent，总输入量大约是单轮的 **200 倍**，不是 20 倍。

::: danger 这就是为什么 prompt caching 不是"优化"而是"必需"
不开缓存跑 Agent，你付的是全价的 200 倍。开了缓存，重复部分只付 0.1 倍。

**这一项的影响远大于本章其他所有手段的总和。** 如果你只做一件事，做这个。
:::

## 手段的正确顺序

按"先免费后有损"排：

| 顺序 | 手段 | 类型 | 省多少 |
| --- | --- | --- | --- |
| 1 | **Prompt caching** | 免费 | 重复前缀部分降到 10% |
| 2 | **输入卫生**（删冗余提示、砍无用上下文） | 免费 | 视情况，常有 10~30% |
| 3 | **输出卫生**（要求简洁、限制格式） | 免费 | 输出侧 10~40% |
| 4 | **循环卫生**（别让 Agent 空转、别重复调同一个工具） | 免费 | 视情况 |
| 5 | **Batch API** | 免费（但要等） | **全部 token 五折** |
| 6 | 降 `effort` | 有损 | 视任务 |
| 7 | 降模型档位 | 有损 | 成倍 |
| 8 | 多模型级联/编排 | 有损且复杂 | 视情况 |

**免费的做完之前不要碰有损的。** 这是最常见的错误顺序——很多人第一反应是"换个便宜模型"，结果质量掉了、重试变多，反而更贵。

还有一条贯穿全章的判断标准：**看「每个完成的任务花多少钱」，不是「每次请求花多少钱」**。一次便宜的请求，如果需要更多轮、更多重试才能把事办成，它并不便宜。换模型或降 effort 之前，先想清楚你用什么衡量"办成了"——没有[评估集](/09-production/evaluation)就调模型，等于蒙着眼睛开车。

## Prompt caching 实战

原理和 API 写法见 [Claude API](/02-model-api/claude-api#prompt-caching-最重要的省钱手段)，这里讲怎么用出效果。

### 价格结构

| 操作 | 相对基础输入价 |
| --- | --- |
| 缓存读取 | 0.1× |
| 写入（5 分钟 TTL） | 1.25× |
| 写入（1 小时 TTL） | 2× |

回本点：5 分钟 TTL **两次请求**回本，1 小时 TTL **三次**。

选哪个 TTL 看**共享同一前缀的两次请求之间的间隔**（从请求开始算，生成时间也算在内）：

| 间隔 | TTL |
| --- | --- |
| < 5 分钟（连续流量、Agent 循环） | 5 分钟——每次读取都会刷新计时，等于一直热着，且写入便宜 |
| 5~60 分钟（用户隔一会儿回一句） | 1 小时——只有这个区间值得付双倍写入费 |
| > 1 小时 | 都救不了。要么定时预热，要么接受冷启动 |

### 缓存还能放大限流额度

在 Claude API 上，**`cache_read_input_tokens` 不计入 ITPM**（Haiku 3.5 是例外）。

计入的只有 `input_tokens` + `cache_creation_input_tokens`。

所以 200 万 ITPM + 80% 命中率 ≈ **每分钟能处理 1000 万输入 token**。缓存同时买到省钱和提吞吐。

### 怎么确认它在工作

```python
u = resp.usage
total_in = u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens
print(f"命中率 {u.cache_read_input_tokens / total_in:.1%}  本轮写入 {u.cache_creation_input_tokens}")
```

健康的多轮循环长这样：

- `cache_read_input_tokens` 随对话增长，占绝大部分
- `cache_creation_input_tokens` 只有上一轮新增的那一小块
- `input_tokens` 只是最后一个断点之后的尾巴

如果 `cache_creation_input_tokens` 每次都接近整个对话的大小，说明前缀被上游改写了。排查方法见 [Claude API 那一章的常见问题](/02-model-api/claude-api#常见问题)。

::: danger 缓存失效不会报错，只会让账单变高
最典型的故障不是"一开始就写错了"，而是**几个月后的一次无关改动**——有人在系统提示词开头加了个当前日期，从此每次全价。

请求照常成功，日志一切正常，只有账单知道。

必须配一条**常驻检查**：一条集成测试断言"第二次相同前缀的请求 `cache_read_input_tokens > 0`"，或者对这个字段做监控告警。每次改动提示词组装逻辑之后重新确认一遍。见[模块 9 · 可观测性](/09-production/observability)。
:::

## Batch API：等得起就打五折

**所有 token 五折，包括缓存读写**，折扣可以叠加。

代价是异步：提交一批请求，轮询状态，稍后取结果。

```python
batch = client.messages.batches.create(requests=[
    {"custom_id": "doc-001", "params": {...}},
    {"custom_id": "doc-002", "params": {...}},
])

# 轮询到 processing_status == "ended"，再取结果
for result in client.messages.batches.results(batch.id):
    print(result.custom_id, result.result.type)
```

::: warning 结果的顺序是乱的
返回顺序**不保证**和提交顺序一致。永远用 `custom_id` 关联，不要按下标取。这是 batch 最经典的 bug。

每条结果的 `result.type` 是 `succeeded` / `errored` / `canceled` / `expired` 四选一，成功才有 `result.message.content`。
:::

适合 batch 的：

| 适合 | 不适合 |
| --- | --- |
| 批量文档处理、打标签 | 有人在等的交互式请求 |
| 评估集回归跑分 | 需要多轮工具循环的 Agent（batch 是单发的） |
| 数据回填 | 需要立刻拿到结果做下一步决策的 |
| 夜间定时任务 | |

Batch 的限流是**独立的一套**，和 Messages API 不共享：Start 档 1,000 RPM / 队列 20 万条，Build 档 2,000 RPM / 30 万条，Scale 档 4,000 RPM / 50 万条，单批最多 10 万条。

## 限流与退避

### 四种"被拒绝"，处理方式完全不同

| 情况 | HTTP | 有 `retry-after`？ | 正确反应 |
| --- | --- | --- | --- |
| 每分钟 RPM / ITPM / OTPM 超了 | 429 | **有** | 按它退避重试 |
| 组织月度消费上限撞顶 | 429 | **没有** | 重试无效，告警 + 停 |
| 你自己设的消费上限撞顶 | 400 | — | 去后台改 |
| 单次请求超上下文窗口 | 400 | — | 压缩上下文或换长窗口模型 |

::: danger 第二种是最坑的
撞月度上限时，`type` 也是 `rate_limit_error`，看起来和普通限流一模一样。区别在 `error.details.error_code == "enforced_spend_limit_reached"`，而且**没有 `retry-after` 头**。

SDK 的自动重试会一路失败到耗尽 `max_retries`，然后抛一个"限流"错误——含义完全是错的，你会朝着错误的方向排查半天。

退避逻辑必须先看这个 `error_code`。
:::

### 一个能用的退避实现

```python
import time, random

def call_with_backoff(fn, max_attempts=5):
    for attempt in range(max_attempts):
        try:
            return fn()
        except RateLimitError as e:
            body = getattr(e, "body", {}) or {}
            code = body.get("error", {}).get("details", {}).get("error_code")
            if code == "enforced_spend_limit_reached":
                raise                      # 重试没有意义，直接抛给告警
            wait = float(e.response.headers.get("retry-after", 0)) or min(2 ** attempt, 60)
            time.sleep(wait + random.uniform(0, 1))    # 抖动，避免多实例齐步走
        except (APIConnectionError, InternalServerError):
            time.sleep(min(2 ** attempt, 60) + random.uniform(0, 1))
    raise RuntimeError("重试次数用尽")
```

三个要点：

1. **优先用 `retry-after`**，它是服务端告诉你的准确时间。早于它重试**必定失败**，只是白白消耗你的请求配额
2. **加随机抖动**。多个 worker 同时被限流，如果都精确等 30 秒，30 秒后会再撞一次
3. **区分可重试和不可重试**。400（参数错、上下文超长）重试一万次也是 400

### 读响应头，别等到 429 才反应

| Header | 用途 |
| --- | --- |
| `anthropic-ratelimit-input-tokens-remaining` | 还剩多少输入额度 |
| `anthropic-ratelimit-requests-remaining` | 还剩多少请求数 |
| `anthropic-ratelimit-*-reset` | 什么时候恢复（RFC 3339） |

成熟做法是在 remaining 掉到某个水位时**主动降速**，而不是撞墙再退。SDK 默认 `max_retries=2`，会重试 408/409/429/5xx 和连接错误。

**超时也会被重试，注意乘积。** SDK 的 `timeout` 默认 10 分钟、`max_retries` 默认 2，最坏情况的墙钟时间是 `timeout × (max_retries + 1)` = **30 分钟**。给 Agent 或工作流设整体超时时要算上它，否则会出现"上游 5 分钟就超时了，下游还在傻等重试"。

还有一个坑：**超时单位各 SDK 不同**。Python / Ruby 是秒，TypeScript 是**毫秒**——写 `timeout: 30` 在 TS 里是 30 毫秒。

## 预算护栏：花超了要能自己停下来

**光有监控不够。** 监控告诉你花超了，护栏才能阻止它继续花。

分三层：

| 层 | 在哪设 | 作用 |
| --- | --- | --- |
| **厂商后台的消费上限** | 各家控制台 | 最后一道闸，撞到就彻底停 |
| **网关的虚拟 key 预算** | [LiteLLM](/02-model-api/litellm) `max_budget` + `budget_duration` | 按调用方隔离，某个脚本失控不影响别人 |
| **代码里的循环上限** | 你自己的 Agent 循环 | 最大轮数、最大累计 token |

::: tip 第一天就把厂商后台的上限设成一个你能笑着付掉的数
这不是"以后再说"的事。典型的翻车场景：Agent 逻辑写错进了死循环，一晚上跑了几千次。

设一个远低于你心理承受能力的月度上限。**上限撞顶的代价是任务停了，key 泄露不设限的代价是账单四位数。**

各家上限的位置：Claude 在 Console 的 Billing 页；其余厂商见[各自官网](/02-model-api/china-providers)。
:::

代码层的护栏最容易被跳过，但恰恰最有效：

```python
MAX_TURNS = 25
MAX_TOKENS_TOTAL = 500_000

spent = 0
for turn in range(MAX_TURNS):
    resp = client.messages.create(...)
    spent += resp.usage.input_tokens + resp.usage.output_tokens
    if spent > MAX_TOKENS_TOTAL:
        raise RuntimeError(f"token 预算超限，已用 {spent}")
    if resp.stop_reason != "tool_use":
        break
else:
    raise RuntimeError(f"超过 {MAX_TURNS} 轮仍未完成")
```

注意那个 `for...else`——**循环正常跑完（没 break）说明 Agent 没能收敛**，这本身就是个需要告警的信号，不该被当成正常结束。

## 有损手段：什么时候才动

免费的都做完了还是太贵，才轮到这些。

### 降 effort

Claude 的 `output_config.effort` 是第一个该动的旋钮，因为它在**同一个模型内部**换成本，不涉及换模型的迁移风险。

方法：从当前档往下扫（`high` → `medium` → `low`），每降一档跑一遍评估集，**质量掉了就退回上一档**。

编码和长链条 Agent 对 effort 敏感，值得高档位；对话、分类、高频任务往往 `low` 就够。

### 降模型档位

只有在同模型上扫到 `low` 仍然合格，才考虑降一档模型。降档之后要**重新扫一遍 effort**——不同档位的默认值和支持范围不一样（比如 Haiku 4.5 根本不支持 `effort`）。

**多模型级联往往不如「单模型 + 低 effort」。** "用便宜模型干活、遇到难题问贵模型"听起来很聪明，实际上经常输给"直接用强模型但把 effort 调低"。两个原因：**缓存是按模型隔离的**，级联意味着每换一个模型就是一份独立缓存，跨模型完全没法复用；而且新一代模型的低 effort 常常已经超过上一代的高 effort。

先测简单方案，测完再决定要不要上复杂的。

## 一份可执行的检查清单

| 项 | 做了吗 |
| --- | --- |
| 厂商后台设了月度消费上限 | ☐ |
| 主要路径开了 prompt caching，且验证过 `cache_read_input_tokens > 0` | ☐ |
| 有一条常驻断言/告警盯着缓存命中率 | ☐ |
| 退避逻辑区分了 `enforced_spend_limit_reached` | ☐ |
| 退避加了随机抖动 | ☐ |
| Agent 循环有最大轮数和 token 上限 | ☐ |
| 不着急的任务走了 Batch | ☐ |
| 每个调用方一把独立的虚拟 key，能看出谁花的钱 | ☐ |
| 有评估集，能判断降档之后质量掉没掉 | ☐ |

## 接下来

- [模型路由与降级](/02-model-api/routing-fallback) — 按成本分流是路由的一个维度
- [LiteLLM](/02-model-api/litellm) — 虚拟 key 的预算与限流怎么配
- [模块 9 · 成本监控](/09-production/cost) — 长期的用量归因与告警
- [模块 9 · 评估与回归测试](/09-production/evaluation) — 没有它就没法安全地降档
