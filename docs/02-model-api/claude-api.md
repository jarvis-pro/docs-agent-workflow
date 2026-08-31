# Claude API

> **最后实测**：2026-08-31 · **对应版本**：官方文档站 `platform.claude.com/docs`

Claude API 是本手册后面模块（尤其是[模块 5 · Agent](/05-agent/)）最常用的模型接口。这一章把它从"发第一个请求"讲到"知道自己被限流了该怎么退避"。

::: warning 文档域名已经迁过一次
Anthropic 的开发者文档现在在 **`platform.claude.com/docs/en/...`**。老的 `docs.anthropic.com` 链接大多会跳转，但训练数据里、博客里、别人的教程里还是旧域名，搜索结果也经常给旧地址。

一个很有用的技巧：**任何一页 URL 末尾加 `.md`**，会直接拿到 Markdown 原文，比渲染后的页面更适合喂给 Agent 或者 grep。

```bash
curl -s https://platform.claude.com/docs/en/about-claude/models/overview.md
```
:::

## 当前模型与定价

价格单位是**美元 / 百万 token（MTok）**，输入和输出分开计价。

| 模型 ID | 上下文 | 最大输出 | 输入 $/MTok | 输出 $/MTok | 什么时候选它 |
| --- | --- | --- | ---: | ---: | --- |
| `claude-fable-5` | 1M | 128K | 10 | 50 | 最难的推理、超长时间自主运行。能力上限最高，但贵一倍 |
| `claude-opus-5` | 1M | 128K | 5 | 25 | **默认档**。复杂 Agent、编码、长链条任务 |
| `claude-sonnet-5` | 1M | 128K | 2 | 10 | 日常对话、总结、中等难度。速度与智能的平衡点 |
| `claude-haiku-4-5` | 200K | 64K | 1 | 5 | 高频、简单、要快。但上下文只有 200K，且不支持 `effort` |

仍可用的上一代（官方标为 legacy）：`claude-opus-4-8`、`claude-opus-4-7`、`claude-opus-4-6`、`claude-sonnet-4-6`、`claude-sonnet-4-5`、`claude-opus-4-5`。

::: danger 模型 ID 不要凭记忆拼
从 4.6 那一代开始，模型 ID **本身就是一个钉死的快照**，后面不再挂日期后缀。写 `claude-sonnet-5-20251114` 这种"看起来更精确"的形式会直接报错。例外是老模型：`claude-haiku-4-5` 是别名，指向钉死的 `claude-haiku-4-5-20251001`；别名一直指向同一个快照，不会偷偷帮你升级。

不确定就调 Models API 拿真实列表，别猜：

```bash
curl -s https://api.anthropic.com/v1/models -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01"
```
:::

## 第一个请求

所有东西都走 **一个端点**：`POST /v1/messages`。工具调用、结构化输出、缓存都是这个端点上的参数，不是另外的 API。假设 `ANTHROPIC_API_KEY` 已经在环境变量里（怎么放见[密钥管理](/02-model-api/key-management)）：

```bash
curl https://api.anthropic.com/v1/messages -H "x-api-key: $ANTHROPIC_API_KEY" -H "anthropic-version: 2023-06-01" -H "content-type: application/json" -d '{"model":"claude-sonnet-5","max_tokens":1024,"messages":[{"role":"user","content":"用一句话解释什么是 KV cache"}]}'
```

三个必填 header：`x-api-key`、`anthropic-version`、`content-type`。**`anthropic-version` 少了会直接 400**，这是新手最常见的第一个坑。

Python SDK：

```bash
pip install anthropic
```

```python
from anthropic import Anthropic

client = Anthropic()  # 自动读 ANTHROPIC_API_KEY

resp = client.messages.create(
    model="claude-sonnet-5",
    max_tokens=1024,
    system="你是一个简洁的技术助手，回答不超过三句话。",
    messages=[{"role": "user", "content": "用一句话解释什么是 KV cache"}],
)

# content 是内容块数组，要先按 type 筛出文本块
print("".join(b.text for b in resp.content if b.type == "text"))
print(resp.usage)      # 花了多少 token，都在这里
```

## Messages API 的形状

理解这几条，剩下的都是细节：

| 事实 | 意味着什么 |
| --- | --- |
| **API 是无状态的** | 服务端不记得上一轮。多轮对话 = 你每次把完整历史重新发一遍。这是成本的主要来源 |
| **`system` 是顶层参数** | 不是 `messages` 里 role 为 system 的一条。放错位置不报错，但缓存行为和权威性都不对 |
| **`messages` 必须以 `user` 开头** | 连续同 role 的消息会被合并成一轮 |
| **`content` 是内容块数组** | 一条消息里可以混 `text` / `image` / `tool_use` / `tool_result` / `document` |
| **`max_tokens` 是必填的** | 它是输出上限，撞到就被截断，`stop_reason` 变成 `max_tokens` |

`max_tokens` 该给多少：非流式给 `16000` 左右（再大容易撞 SDK 的 HTTP 超时），流式可以给到 `64000`。分类这种明确很短的任务给 `256`。**注意它不影响限流计算**，所以没有"设小一点省额度"这回事。

读返回时先看 `stop_reason`：

| `stop_reason` | 含义 | 你该做什么 |
| --- | --- | --- |
| `end_turn` | 正常说完了 | 读 `content` |
| `max_tokens` | 撞上限被截断 | 调大 `max_tokens` 或改用流式 |
| `tool_use` | 想调工具 | 执行工具，把结果发回去继续 |
| `stop_sequence` | 撞到自定义停止串 | 按你的协议处理 |
| `pause_turn` | 服务端工具执行中的暂停 | 把响应原样回传继续 |
| `refusal` | 安全策略拒绝 | 读 `stop_details.category`，**别把它当成功处理**。注意 `stop_details` 只在这一种情况有值，其他时候是 `null` |

## 流式输出（streaming）

两个理由必须用流式：**有人在等**（首字延迟从几十秒变成一秒内），以及**输出很长**（`max_tokens` 超过一定规模时 SDK 会要求流式，否则 HTTP 连接先超时）。

```python
with client.messages.stream(
    model="claude-sonnet-5",
    max_tokens=64000,
    messages=[{"role": "user", "content": "写一篇 3000 字的技术分析"}],
) as stream:
    for text in stream.text_stream:
        print(text, end="", flush=True)
    final = stream.get_final_message()   # 拿完整消息对象（含 usage）
```

**别自己拼流式事件。** SDK 已经给了 `stream.text_stream`（只要文本）和 `stream.get_final_message()` / `.finalMessage()`（要完整对象）。自己监听底层事件再用 Promise 包一层，是在重造 SDK 做好的东西，而且很容易漏掉 `content_block_stop` 之类的边界情况。

## 工具调用（tool use）

工具调用不是"模型帮你执行了函数"。真实过程是：

```
你 ──请求（带 tools 定义）──▶ 模型 ──stop_reason: "tool_use"──▶ 你
                                    「我要调 get_weather({city:'北京'})」
                                                                  │
你在自己代码里真的执行 get_weather("北京") ◀────────────────────────┘
   │
   └──请求（历史 + tool_result）──▶ 模型 ──▶ 最终回答
```

**执行永远在你这边。** 模型只负责说"想调什么、参数是什么"。

```python
tools = [{
    "name": "get_weather",
    "description": "查询指定城市的当前天气。只在用户明确问天气时使用。",
    "input_schema": {
        "type": "object",
        "properties": {"city": {"type": "string", "description": "城市中文名"}},
        "required": ["city"],
        "additionalProperties": False,
    },
    "strict": True,      # 保证 input 严格符合 schema
}]

messages = [{"role": "user", "content": "北京今天天气怎么样"}]
kwargs = dict(model="claude-sonnet-5", max_tokens=2048, tools=tools)
resp = client.messages.create(messages=messages, **kwargs)

if resp.stop_reason == "tool_use":
    messages.append({"role": "assistant", "content": resp.content})
    results = [
        {"type": "tool_result", "tool_use_id": b.id,
         "content": run_my_tool(b.name, b.input)}          # 执行在你这边
        for b in resp.content if b.type == "tool_use"
    ]
    # 所有 tool_result 必须放在同一条 user 消息里
    messages.append({"role": "user", "content": results})
    resp = client.messages.create(messages=messages, **kwargs)
```

四个容易踩的点：

| 坑 | 后果 |
| --- | --- |
| 把多个 `tool_result` 拆成多条 user 消息 | 模型会逐渐学会**不再并行调工具**，Agent 变慢 |
| 工具失败时干脆不返回 `tool_result` | 对话结构断裂，下一轮直接报错。正确做法是返回 `is_error: true` |
| 用字符串匹配解析 `tool_use.input` | 新模型的 JSON 转义方式会变（Unicode、斜杠）。**永远用 `json.loads()`** |
| 对话中途增删工具 | `tools` 排在提示词最前面，动它等于让整个缓存失效 |

`strict: true` 是加在**工具定义的顶层**，不是加在 `tool_choice` 上。用它要求 schema 里有 `additionalProperties: false` 和 `required`。

工具描述**怎么写**才让模型用对，是模块 3 的内容：[工具调用原理](/03-prompting/tool-calling)。

## Prompt caching：最重要的省钱手段

### 一句话原理

> **缓存是前缀匹配。前缀里任何一个字节变了，它后面的全部失效。**

渲染顺序固定是 `tools` → `system` → `messages`。所以**稳定的内容必须物理上排在易变内容前面**。

### 价格

相对基础输入价：**读取 0.1×**，写入 5 分钟 TTL 是 1.25×、1 小时 TTL 是 2×。所以 5 分钟 TTL **两次请求就回本**，1 小时 TTL 要三次。

缓存命中会**免费刷新过期计时**，所以请求间隔小于 5 分钟时默认 TTL 能一直热着，这时用 1 小时 TTL 是纯亏。TTL 怎么选见[成本、限流与缓存](/02-model-api/cost-control)。

### 怎么写

```python
resp = client.messages.create(
    model="claude-sonnet-5",
    max_tokens=4096,
    system=[{
        "type": "text",
        "text": VERY_LONG_STABLE_PROMPT,
        "cache_control": {"type": "ephemeral"},        # 默认 5 分钟
    }],
    messages=[{"role": "user", "content": user_question}],
)
```

规则：每次请求最多 **4 个**断点；可以打在 `system` 文本块、工具定义或消息内容块（`text` / `image` / `tool_use` / `tool_result` / `document`）上；也可以在 `messages.create()` **顶层**传 `cache_control`，让系统自动把断点放在最后一个可缓存块上——多轮对话用这个最省心。

还有一条最容易翻车的：**最小可缓存长度和模型有关，短了会静默不缓存**（不报错，`cache_creation_input_tokens` 就是 0）。

| 模型 | 最小可缓存前缀 |
| --- | ---: |
| Claude Opus 5 / Fable 5 | 512 tokens |
| Claude Sonnet 5 / Opus 4.8 / Sonnet 4.6 / 4.5 | 1024 tokens |
| Claude Opus 4.7 | 2048 tokens |
| Claude Opus 4.6 / 4.5、Haiku 4.5 | 4096 tokens |

这个值**不是随代数单调递减的**：3K token 的提示词在 Opus 5 和 Sonnet 5 上能缓存，在 Opus 4.6 和 Haiku 4.5 上静默不缓存。

### 验证它真的生效了

唯一的事实来源是返回里的 `usage`：`cache_creation_input_tokens`（本次写入，付 1.25×）、`cache_read_input_tokens`（本次读取，付 0.1×）、`input_tokens`（**只是最后一个断点之后的尾巴**，不是总输入）。

总输入 = 三者之和。健康的多轮循环里 `cache_read` 随对话增长，`cache_creation` 只有上一轮新增的那一小块。

::: danger 缓存失效是静默的
最贵的缓存故障长这样：一开始写对了，几个月后有人往 system 提示词里加了个"当前时间：{now}"，从此每次请求全价——**没有报错，没有告警，只有账单变高**。

常见的静默破坏者：

| 写法 | 为什么破坏缓存 |
| --- | --- |
| system 里插 `datetime.now()` / UUID / 请求 ID | 每次前缀都不同 |
| `json.dumps(d)` 没加 `sort_keys=True` | 键顺序不确定，字节不同 |
| system 里插用户 ID / 会话 ID | 每个用户一份缓存，跨用户完全不共享 |
| `if flag: system += ...` 条件拼接 | 每种 flag 组合是一份独立前缀 |
| 每个用户构造不同的工具列表 | 工具在位置 0，等于什么都缓存不了 |

修法都一样：**把动态部分挪到最后一个断点之后**。放在第 5 轮的一条消息，不会让前 4 轮失效。

配一条集成测试断言"第二次相同前缀的请求 `cache_read_input_tokens > 0`"，比靠人眼检查可靠得多。
:::

## Extended thinking / adaptive thinking

::: warning 这块的写法变过，训练数据里的记忆多半是旧的
旧写法 `thinking: {"type": "enabled", "budget_tokens": N}` 在当前主力模型上会**直接 400**。

| 模型 | 正确写法 | `budget_tokens` |
| --- | --- | --- |
| Fable 5 | 省略 `thinking`（思考永远开着） | 传了报 400 |
| Opus 5 | `{"type": "adaptive"}`，省略也是 adaptive | 传了报 400 |
| Opus 4.8 / 4.7、Sonnet 5 | `{"type": "adaptive"}`（**省略等于不思考**） | 传了报 400 |
| Opus 4.6 / Sonnet 4.6 | `{"type": "adaptive"}` 推荐 | 已废弃，仅作过渡 |
| 更老的模型 | `{"type": "enabled", "budget_tokens": N}` | 必填，且要小于 `max_tokens` |
:::

现在控制"想多深"的旋钮是 **`effort`**，它在 `output_config` 里，不是顶层参数：

```python
resp = client.messages.create(
    model="claude-opus-5",
    max_tokens=16000,
    thinking={"type": "adaptive", "display": "summarized"},
    output_config={"effort": "high"},      # low | medium | high | xhigh | max
    messages=[{"role": "user", "content": "..."}],
)
```

五档的用法：`low` 给子 Agent、分类和高频简单任务（工具调用更少更集中，前言更短）；`medium` 是质量还扛得住时的省钱档；`high` 是默认值，大多数任务的甜点；`xhigh` 是编码与长链条 Agent 的推荐档；`max` 只在正确性比成本重要时用。

**思考过程默认是看不见的。** 在 Fable 5 / Opus 5 / Opus 4.8 / 4.7 / Sonnet 5 上，`display` 默认是 `"omitted"`——`thinking` 块照常返回，但文本是空的。做流式界面时这看起来就是"输出前卡了很久"，要显示摘要必须显式写 `display: "summarized"`。

注意：无论 `display` 是什么，思考都真的发生了，也**照样计费**。它只控制可见性。

多轮对话里，思考块要**原样回传**给同一个模型；换模型时对方会静默忽略（也不计费），不用手动剥。

## 限流：四种不同的"被拒绝"

限流按**组织**计，分档位，用量攒起来会自动升档（新组织可能先落在 Evaluation 档，限额更低）。每分钟的限额**每个模型单独计算**，所以同时用多个模型不会互相挤。

RPM = 请求数/分钟，ITPM = 输入 token/分钟，OTPM = 输出 token/分钟。

| 档位 | 月度消费上限 | Opus 5 / Sonnet 5 / Haiku 4.5（RPM · ITPM · OTPM） | Fable 5（RPM · ITPM · OTPM） |
| --- | --- | --- | --- |
| Start | $500 | 1,000 · 2M · 400K | 1,000 · 500K · 100K |
| Build | $1,000 | 5,000 · 5M · 1M | 2,000 · 1.5M · 300K |
| Scale | $200,000 | 10,000 · 10M · 2M | 4,000 · 4M · 800K |
| Custom | 无上限 | 和客户团队约定 | 和客户团队约定 |

### 缓存读取不算进 ITPM

这是个被严重低估的事实：**`cache_read_input_tokens` 不计入 ITPM**（Haiku 3.5 是例外）。计入的只有 `input_tokens` + `cache_creation_input_tokens`。

所以 200 万 ITPM 的额度、80% 缓存命中率，实际吞吐能到**每分钟 1000 万输入 token**。缓存不只省钱，还直接放大限流上限。

`max_tokens` 不参与 OTPM 计算（只算真实生成的），所以设大一点没有限流代价。

### 429 之后怎么办

响应头里有全套信息：`retry-after`（等多少秒，**早于这个时间重试一定失败**）、`anthropic-ratelimit-input-tokens-remaining` / `-requests-remaining`（还剩多少额度）、`anthropic-ratelimit-*-reset`（什么时候恢复，RFC 3339 格式）。

成熟做法是在 remaining 掉到某个水位时主动降速，而不是撞墙再退。

::: danger 撞月度消费上限时重试是无效的
撞上限也返回 429、`type` 也是 `rate_limit_error`，但：

- **没有 `retry-after` 头**
- `error.details.error_code` 是 `enforced_spend_limit_reached`

SDK 的自动重试会一直失败到耗尽 `max_retries`。你的退避逻辑必须先检查这个 `error_code`，命中就**立刻停止重试并告警**，否则就是在对着空气打三次然后报一个含义完全错误的"限流"。

另外：你自己在后台设的消费上限撞顶时返回的是 **400 `invalid_request_error`**，不是 429。
:::

完整的退避实现见[成本、限流与缓存](/02-model-api/cost-control)。

## SDK 与鉴权

官方 SDK：Python（`anthropic`）、TypeScript（`@anthropic-ai/sdk`）、Java、Go、Ruby、C#、PHP，另有一个 `ant` CLI。

凭据按 `ANTHROPIC_API_KEY` → `ANTHROPIC_AUTH_TOKEN` → `ant auth login` 存的 OAuth profile → 工作负载身份联合 → 磁盘默认 profile 的顺序解析，先命中先用。所以 **`ANTHROPIC_API_KEY` 没设 ≠ 没有凭据**。

客户端配置里最容易被忽略的两个：

| 参数 | 默认值 | 注意 |
| --- | --- | --- |
| `timeout` | 10 分钟 | **单位各 SDK 不同**：Python/Ruby 是秒，TypeScript 是**毫秒** |
| `max_retries` | 2 | 会重试 408/409/429/5xx 和连接错误 |

超时也会被重试，所以最坏情况的墙钟时间是 `timeout × (max_retries + 1)`。给 Agent 设超时时记得算这个乘积。

`base_url`（或环境变量 `ANTHROPIC_BASE_URL`）可以指向别的地址——这就是[把 Claude Code 接到 LiteLLM 网关](/02-model-api/litellm)的原理。

## 常见问题

| 症状 | 原因与解法 |
| --- | --- |
| `400 messages: at least one message is required`，或提示第一条必须是 user | `messages` 不能为空，且第一条 role 必须是 `user`。系统提示词放**顶层 `system` 参数**，不是塞进 `messages` |
| 报错说缺 version | 少了 `anthropic-version: 2023-06-01` 请求头。三个必填头缺一不可 |
| 返回被截断，结尾像话说一半 | 看 `stop_reason`。是 `max_tokens` 就是输出上限太小。别靠"让模型简短点"绕过——调大 `max_tokens`，超过 16000 改用流式 |
| 用 assistant prefill 强制输出格式，报 400 | Fable 5 / Opus 5 / Sonnet 5 和整个 4.6+ 家族**已移除 prefill**。改用 `output_config: {"format": {...}}`（旧的顶层 `output_format` 已废弃），或在 system 里写清格式要求 |
| 传了 `budget_tokens` 报 400 | 当前主力模型上这个参数已被移除，改用 `thinking: {"type": "adaptive"}` + `output_config.effort` |
| `resp.stop_details.category` 报空指针 | `stop_details` **只在 `stop_reason == "refusal"` 时有值**，其他情况是 `null`。读之前先判断 |

**加了 `cache_control` 但 `cache_read_input_tokens` 一直是 0**，按顺序排查：① 前缀短于该模型的最小可缓存长度（见上表，短了会静默不缓存）；② 前缀里有时间戳/UUID/用户 ID；③ 工具列表或序列化顺序不稳定；④ 中途换过模型（缓存按模型隔离）；⑤ 跨 workspace（缓存也按 workspace 隔离）。

最快的定位法：把连续两次请求的完整 JSON body 存下来 diff，去掉 `cache_control` 标记本身后，**重叠部分的第一处差异就是失效点**。

## 接下来

- [OpenAI 与 Gemini](/02-model-api/openai-gemini) — 另外两家的 API 长什么样，差异在哪
- [成本、限流与缓存](/02-model-api/cost-control) — 把这一章的 caching / batch / 退避串成一套省钱方案
- [模块 3 · 工具调用原理](/03-prompting/tool-calling) — 工具描述怎么写模型才用得对
- [模块 5 · Agent 解剖](/05-agent/agent-anatomy) — 把本章的 API 拼成一个会自己干活的循环
