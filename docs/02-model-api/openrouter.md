# OpenRouter：一个 Key 打天下

> **最后实测**：2026-08-31 · **对应版本**：官方文档 `openrouter.ai/docs`

OpenRouter 是一个托管的模型聚合网关。**一个账号、一把 key、一张账单，调所有家的模型。**

它解决的痛点很具体：想试五个模型，就得注册五个账号、过五次实名/绑卡、管五把 key、看五张账单。OpenRouter 把这些收成一份。

## 它到底是什么

```
                                    ┌──────────────┐
                              ┌────▶│  Anthropic   │
                              │     └──────────────┘
                              │     ┌──────────────┐
  你 ──┐                      ├────▶│   OpenAI     │
       │  一个 key            │     └──────────────┘
       ├──▶ ┌─────────────┐   │     ┌──────────────┐
       │    │ OpenRouter  │───┼────▶│   Google     │
       │    │  路由/计费    │   │     └──────────────┘
       └──▶ └─────────────┘   │     ┌──────────────┐
                              ├────▶│ 各种开源模型   │
                              │     │ 的多个托管商   │
                              │     └──────────────┘
                              │     ┌──────────────┐
                              └────▶│   ......     │
                                    └──────────────┘
```

关键点：**同一个开源模型往往有多个 provider 在托管**（价格、速度、量化精度、数据保留政策都不同）。OpenRouter 在这些 provider 之间也做路由——这是它比"只是转发"多出来的那层价值。

## 五分钟接上

接口是 **OpenAI 兼容**的，所以现有的 OpenAI 代码只要换两个东西：`base_url` 和 `api_key`。

```bash
export OPENROUTER_API_KEY=sk-or-xxxxx
```

```bash
curl https://openrouter.ai/api/v1/chat/completions -H "Authorization: Bearer $OPENROUTER_API_KEY" -H "Content-Type: application/json" -d '{"model":"~openai/gpt-latest","messages":[{"role":"user","content":"用一句话解释什么是 KV cache"}]}'
```

```python
from openai import OpenAI

client = OpenAI(
    base_url="https://openrouter.ai/api/v1",
    api_key=os.environ["OPENROUTER_API_KEY"],
)

resp = client.chat.completions.create(
    model="anthropic/claude-sonnet-5",
    messages=[{"role": "user", "content": "用一句话解释什么是 KV cache"}],
    extra_headers={
        "HTTP-Referer": "https://example.com",   # 可选，用于排行榜归属
        "X-OpenRouter-Title": "我的工作流",        # 可选，同上
    },
)
```

::: warning 那两个可选 header 的名字在改
`HTTP-Referer` 和 `X-OpenRouter-Title` 都是**可选**的，只影响你在 OpenRouter 公开排行榜上的归属，不影响功能。

老教程里普遍写的是 `X-Title`；当前文档写的是 `X-OpenRouter-Title`。两者哪个仍被接受本次未逐一验证——**它们是可选的，拿不准就直接不传**。
:::

## 模型命名

格式是 `vendor/model`，例如 `anthropic/claude-sonnet-5`、`deepseek/deepseek-v4-pro`。

还有一种**别名形式**，以 `~` 开头，指向"某家当前的旗舰"：

```
~openai/gpt-latest      → 永远解析到 OpenAI 当前的旗舰模型
```

::: danger 别名很方便，但它是个会自己变的东西
`~xxx/xxx-latest` 意味着**厂商发新旗舰的那天，你的系统换了模型，而你没有改任何代码**。

新模型可能更贵、行为不同、输出风格变了、某个你依赖的怪癖没了。生产环境里这是一类很难查的故障——"上周还好好的"。

规矩：**试验用别名，生产钉死具体版本。** 想升级就手动改，改完跑一遍你的[评估集](/09-production/evaluation)。
:::

## Provider 路由：OpenRouter 的核心能力

同一个模型可能有五个 provider 在跑。默认策略是：

1. 先剔除**最近 30 秒内出现过明显故障**的 provider
2. 在剩下的里面，按**价格的平方倒数**加权随机选（便宜的更容易被选中）
3. 选中的失败了，按顺序往下 fallback

你可以用请求体里的 `provider` 对象接管这个过程：

```json
{
  "model": "meta-llama/llama-3.3-70b-instruct",
  "messages": [{ "role": "user", "content": "Hello" }],
  "provider": {
    "order": ["anthropic", "openai"],
    "allow_fallbacks": true,
    "require_parameters": true,
    "data_collection": "deny",
    "sort": { "by": "throughput", "partition": "none" },
    "max_price": { "prompt": 1, "completion": 2 },
    "quantizations": ["fp8"],
    "zdr": true,
    "preferred_min_throughput": { "p90": 50 }
  }
}
```

| 字段 | 类型 | 默认 | 作用 |
| --- | --- | --- | --- |
| `order` | string[] | — | 按这个顺序尝试 provider |
| `allow_fallbacks` | boolean | `true` | 首选不可用时是否允许换 |
| `require_parameters` | boolean | `false` | 只用**支持你请求里全部参数**的 provider |
| `data_collection` | `"allow"` / `"deny"` | `"allow"` | 是否允许会留存数据的 provider |
| `only` | string[] | — | 白名单，只用这些 |
| `ignore` | string[] | — | 黑名单，排除这些 |
| `quantizations` | string[] | — | 按量化精度筛（`int4`、`fp8` 等） |
| `sort` | string / object | — | 按价格、吞吐或延迟排序 |
| `max_price` | object | — | 价格上限，超过的不用 |
| `zdr` | boolean | — | 只用零数据保留（Zero Data Retention）的端点 |
| `enforce_distillable_text` | boolean | — | 只用允许文本蒸馏的模型 |
| `preferred_min_throughput` | number / object | — | 倾向于吞吐达标的 provider |
| `preferred_max_latency` | number / object | — | 倾向于延迟达标的 provider |

还有两个写在模型名后面的快捷后缀：

| 后缀 | 等价于 |
| --- | --- |
| `:nitro` | 按吞吐排序，并启用优先级服务档 |
| `:floor` | 按价格排序，并启用弹性（flex）服务档 |

例如 `meta-llama/llama-3.3-70b-instruct:floor` = 我要最便宜的，慢点无所谓。

**开源模型才需要操心 provider。** `anthropic/claude-opus-5` 这种闭源模型只有原厂一个 provider，`provider` 对象基本用不上。

它真正有用的是开源模型：同一份 Llama / Qwen / DeepSeek 权重，不同托管商的价格能差好几倍，量化精度可能是 fp8 也可能是 int4（**输出质量不一样**），数据保留政策更是天差地别。

有隐私要求的话，`"data_collection": "deny"` 和 `"zdr": true` 必须**显式打开**——默认是 `allow`。

## Auto Router

`openrouter/auto` 让 OpenRouter 替你选模型。它按市场支出份额挑出头部模型作为首选，并自动带上后备链。

```json
{
  "model": "openrouter/auto",
  "messages": [{ "role": "user", "content": "..." }],
  "plugins": [{ "id": "auto-router", "cost_tier": "medium" }]
}
```

`cost_tier` 控制它在"便宜"和"强"之间怎么权衡。

我的看法：**Auto Router 适合探索期，不适合生产。** 你不知道这次跑的是哪个模型，出问题没法复现，成本也不可预测。生产环境要的是确定性——指定模型，自己配降级链。

## 模型级降级链

::: warning 未核实
OpenRouter 除了 provider 级路由，还提供**模型级**的 fallback（比如"先试 Claude，不行换 GPT"）。常见写法是在请求体里传一个 `models` 数组，或者 `route: "fallback"`。

**本次检索没能在文档里核实这两个参数的确切形式**，我读到的 model-routing 页只覆盖了 Auto Router。请以 `https://openrouter.ai/docs/guides/routing/model-fallbacks` 为准。

如果你不想依赖这个未核实的特性，[LiteLLM 的 `fallbacks`](/02-model-api/litellm) 或者[自己实现降级链](/02-model-api/routing-fallback)都是确定可行的替代。
:::

## 加成、计费与额度

::: warning 定价加成未核实
OpenRouter 的商业模式是在原厂价格上抽成（历史上是充值环节收手续费 + 部分模型加价）。**本次检索没能核实当前的具体费率结构**。

请查：
- 定价与手续费：`https://openrouter.ai/docs/faq`
- 每个模型的实时单价：模型页 `https://openrouter.ai/models`（每个 provider 的价格都单独列出）

我能确认的是**结构性事实**：它是转售，所以单价理论上不会比直连原厂便宜。你买的是便利和路由能力，不是折扣。
:::

判断划不划算的方法很简单：**看你在单一模型上的月支出**。

| 月支出 | 建议 |
| --- | --- |
| 几十块以内 | 用 OpenRouter，省下的注册和管理时间远超那点加成 |
| 稳定在某一家、金额上量了 | 那家直连，其余的仍走 OpenRouter 当备份 |
| 需要精细的成本归属、审计、内部配额 | 换成[自建 LiteLLM](/02-model-api/litellm) |

## OpenRouter vs LiteLLM

两者能力重叠，但定位不同：

| 维度 | OpenRouter | LiteLLM（自建） |
| --- | --- | --- |
| **部署** | 无，注册就能用 | 自己跑一个服务 + 数据库 |
| **账单** | 一张，OpenRouter 出 | 各家分别出，你自己汇总 |
| **加成** | 有 | 无（直连原厂价） |
| **本地模型** | 接不了（它在云上） | **可以**，Ollama 和云端同列 |
| **密钥归属** | 你的 key 在 OpenRouter | 你的 key 在你自己机器上 |
| **数据流向** | 经过 OpenRouter | 只经过你自己 |
| **provider 级路由** | **强项**（开源模型多托管商比价） | 需要自己配 |
| **虚拟 key / 预算 / 限流** | 有 | 有，且更细 |
| **适合** | 试模型、个人项目、快速起步 | 生产、编队、有隐私要求 |

**它们可以叠着用。** 一个很实用的组合：**LiteLLM 当自己的统一入口，把 OpenRouter 作为 LiteLLM 里的一个 provider。**

这样常用的几家直连原厂（省加成），冷门模型走 OpenRouter（省得单独开户），本地 Ollama 也在同一张模型表里——对上层业务来说仍然只有一个 `base_url`。配法见 [LiteLLM](/02-model-api/litellm)。

## 常见问题

| 症状 | 原因与解法 |
| --- | --- |
| 某个模型突然变慢/变贵 | 大概率路由到了不同的 provider。用 `provider.order` 或 `provider.only` 钉死，或用 `:nitro` / `:floor` 表达偏好。返回体里通常带实际服务的 provider 信息，记下来做排查 |
| 同一个开源模型，输出质量时好时坏 | 看 `quantizations`。不同 provider 可能跑 fp8 也可能跑 int4，**量化精度直接影响质量**。用 `provider.quantizations` 限定或 `provider.only` 钉死一家。影响程度见[模块 1 · 量化详解](/01-local-llm/quantization) |
| 用 `~xxx-latest` 别名，行为莫名其妙变了 | 厂商发新旗舰了。生产环境钉死具体版本 |
| 某些参数被忽略 | 该 provider 不支持你传的参数。加 `"require_parameters": true`，只路由到全支持的 provider |

## 接下来

- [LiteLLM](/02-model-api/litellm) — 想把本地模型也纳进来，或者要成本归属与审计
- [模型路由与降级](/02-model-api/routing-fallback) — 不依赖任何厂商特性，自己实现降级链
- [成本、限流与缓存](/02-model-api/cost-control) — 经过网关之后成本怎么算、怎么控
- [密钥管理](/02-model-api/key-management) — 一把总 key 权限很大，别裸奔
