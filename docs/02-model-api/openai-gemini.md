# OpenAI 与 Gemini

> **最后实测**：2026-08-31 · **对应版本**：OpenAI 文档站 `developers.openai.com/api/docs` · Gemini 文档站 `ai.google.dev/gemini-api/docs`

另外两家主流云端模型。这一章的重点不是"谁更强"——排行榜每个月都在变——而是**它们的 API 形态差在哪**，因为这决定了你的代码要写几套。

## 一张表看清三家的差异

| 维度 | Claude | OpenAI | Gemini |
| --- | --- | --- | --- |
| **主端点** | `POST /v1/messages` | Responses API（当前推荐）/ Chat Completions（兼容） | `generateContent` / `streamGenerateContent` |
| **系统提示词** | 顶层 `system` 参数 | 消息数组里的一条（或 `instructions`） | 顶层 `systemInstruction` |
| **多轮状态** | 无状态，每次发全量历史 | Responses API 可服务端保存对话 | 无状态（SDK 提供 chat session 封装） |
| **工具调用** | `tools` + `tool_use` / `tool_result` 块 | `tools` + `function_call` | `tools` + `functionCall` / `functionResponse` |
| **图片输入** | `image` 内容块 | 支持 | 支持，且原生支持视频/音频 |
| **OpenAI 兼容层** | 官方无（靠网关转） | **它就是标准本身** | 有官方兼容端点 |
| **思考/推理控制** | `thinking` + `output_config.effort` | 推理参数（形式与 Claude 不同） | 各代不同 |

::: tip 这就是为什么要有网关
三家的请求体、内容块结构、工具调用字段名全都不一样。你**不应该**在业务代码里写三套适配。

做法是让所有调用都说 **OpenAI 方言**，把翻译工作交给 [LiteLLM](/02-model-api/litellm) 或 [OpenRouter](/02-model-api/openrouter)。这样加一家、换一家、降级到本地模型，都只改配置。
:::

## OpenAI

### 当前模型与定价

::: warning 文档站换过域名
`platform.openai.com/docs/*` 现在 301 跳转到 **`developers.openai.com/api/docs/*`**。旧链接还能用，但直接记新域名省一跳。
:::

| 模型 | 模型 ID | 定位 | 上下文 | 最大输出 | 输入 $/MTok | 输出 $/MTok |
| --- | --- | --- | --- | --- | --- | --- |
| GPT-5.6 Sol | `gpt-5.6-sol` | 旗舰，复杂专业工作 | 1.05M | 128K | 4 | 20 |
| GPT-5.6 Terra | `gpt-5.6-terra` | 智能与成本的平衡 | 1.05M | 128K | 2 | 12 |
| GPT-5.6 Luna | `gpt-5.6-luna` | 成本敏感的高并发场景 | 1.05M | 128K | 0.20 | 1.20 |

三者的知识截止都是 **2026-02-16**。

专用模型（这几类 Claude 和 Gemini 的覆盖情况各不相同，需要时按官网查）：

| 用途 | 模型 ID |
| --- | --- |
| 图像生成 | `gpt-image-2` |
| 实时语音 | `gpt-realtime-2.1`、`gpt-realtime-2.1-mini`、`gpt-realtime-translate` |
| 语音转写 | `gpt-transcribe`、`gpt-live-transcribe`、`gpt-4o-transcribe` |
| 安全领域 | `gpt-5.6-cyber`、`gpt-daybreak-red-latest`、`gpt-daybreak-blue-latest` |

### Responses API vs Chat Completions

官方现在把 **Responses API** 作为访问这些模型的标准接口。Chat Completions 仍然可用，而且是整个生态的事实标准——**几乎所有第三方兼容层实现的都是它**。

实践建议：

| 情况 | 用哪个 |
| --- | --- |
| 只用 OpenAI，想要服务端状态、内置工具等新能力 | Responses API |
| 要经过网关、要能随时换成别家或本地模型 | **Chat Completions**，兼容性最好 |
| 已有代码跑在 Chat Completions 上 | 别为了"更新"去改，它没被废弃 |

本手册后面的网关章节一律用 Chat Completions 形态，因为那是[本地模型](/01-local-llm/openai-compatible)也能说的方言。

```bash
pip install openai
```

```python
from openai import OpenAI

client = OpenAI()   # 读 OPENAI_API_KEY

resp = client.chat.completions.create(
    model="gpt-5.6-terra",
    messages=[
        {"role": "system", "content": "你是一个简洁的技术助手。"},
        {"role": "user", "content": "用一句话解释什么是 KV cache"},
    ],
)
print(resp.choices[0].message.content)
print(resp.usage)
```

### OpenAI 的强项

| 强项 | 说明 |
| --- | --- |
| **生态最广** | 几乎所有框架、工具、教程的默认对接对象。遇到问题搜得到答案 |
| **接口即标准** | 它的 Chat Completions 格式被所有人抄，包括[本地模型运行时](/01-local-llm/openai-compatible)和国内厂商 |
| **多模态齐全** | 图像生成、实时语音、转写都在同一个账号下 |
| **低价档很便宜** | Luna 的 $0.20 / $1.20 让"用大模型做高频简单任务"变得可行 |

## Gemini

### 当前模型

::: warning 定价与上下文长度未核实
下面的模型 ID 来自官方模型页，但**这次检索没能拿到各模型的定价、上下文窗口和知识截止**。这几项请以官网为准：

- 模型与规格：`https://ai.google.dev/gemini-api/docs/models`
- 定价：`https://ai.google.dev/gemini-api/docs/pricing`

Gemini 的免费额度和付费档规则变动比较频繁，**尤其别照抄任何教程里的价格数字**。
:::

| 类别 | 模型 ID |
| --- | --- |
| 文本 / 通用 | `gemini-3.7-flash`、`gemini-3.6-flash`、`gemini-3.5-flash`、`gemini-3.1-pro-preview` |
| 图像生成 | `gemini-3.1-flash-image`、`gemini-3-pro-image` |
| 实时 / 语音 | `gemini-3.1-flash-live-preview`、`gemini-3.1-flash-tts-preview`、`gemini-3.5-transcribe` |
| 视频 | `gemini-omni-1.1-flash`、`veo-3.1-generate-preview` |
| 嵌入 | `gemini-embedding-2-preview`、`gemini-embedding-001` |

官方对 `gemini-3.7-flash` 的定位是"为复杂编码、Agent 工作流和可靠的多步执行而生"。Flash-Lite 系列强调"最快"和"最省"。

### Gemini 的强项

| 强项 | 说明 |
| --- | --- |
| **原生多模态** | 视频、音频是一等公民，不是靠外挂转写。做"分析一段录屏"这类任务优势明显 |
| **超长上下文** | 一直是这条线上最激进的一家 |
| **有免费额度** | 学习和原型阶段成本可以是 0（额度规则请查官网） |
| **嵌入模型好用** | 做 [RAG](/07-rag-memory/) 时是常见选择 |

### 接入注意

Gemini 提供**官方的 OpenAI 兼容端点**，这意味着你可以用 OpenAI SDK 直接调它，只需换 `base_url` 和 key。

::: warning 兼容端点不等于功能等价
OpenAI 兼容层是一层翻译。Gemini 的原生能力——视频输入、某些安全设置、部分工具形态——**在兼容端点上可能缺失或行为不同**。

判断标准很简单：
- 只用「文本进、文本出、函数调用」→ 走兼容端点，能进网关，随时可换
- 要用视频输入、原生多模态这些特色能力 → 用官方 SDK 直连，接受这部分代码是 Gemini 专属的

具体的兼容端点 URL 与限制以官网 `https://ai.google.dev/gemini-api/docs/openai` 为准，本次未核实。
:::

## 该用谁：一个务实的分法

不要纠结排行榜。按**任务性质**分：

| 任务 | 倾向 | 为什么 |
| --- | --- | --- |
| 长链条自主 Agent、复杂编码 | Claude Opus 5 | 长上下文 + 工具调用可靠性，这条线上投入最深 |
| 高频、简单、量大 | OpenAI Luna 档 / [国内厂商](/02-model-api/china-providers)的便宜档 / [本地小模型](/01-local-llm/) | 单价决定一切 |
| 视频、音频、原生多模态 | Gemini | 别的家要先转写再处理，链路更长更容易错 |
| 生态对接、别人写好的工具 | OpenAI | 默认支持它的东西最多 |
| 数据不能出境 | 国内厂商或[本地模型](/00-foundations/local-vs-cloud) | 这是合规问题，不是技术问题 |

::: tip 至少准备两家
不是为了对比效果，是为了**别人挂的时候你不挂**。

任何一家都会有宕机、区域性故障、限流收紧、模型下线。手上有第二家 key + 一条配好的降级链，成本几乎为零，收益是"半夜出事不用爬起来"。

怎么配见[模型路由与降级](/02-model-api/routing-fallback)。
:::

## 一个反复出现的误区

新手常问："我该学哪家的 API？"

**都不该"学"。** 这三家的 API 细节半年就变一次，值得花时间的是下面这些不变的东西：

- 无状态对话意味着什么（成本从哪来）
- 工具调用的三段式循环（模型说 → 你执行 → 结果回传）
- 流式输出的事件模型
- 缓存的前缀匹配原理
- 限流的分类与退避

这些概念在三家（以及所有[国内厂商](/02-model-api/china-providers)和[本地运行时](/01-local-llm/)）之间是通用的。API 字段名查文档就行，概念错了才是真的卡住。

## 接下来

- [国内模型厂商](/02-model-api/china-providers) — DeepSeek、百炼、GLM、Kimi、方舟、MiniMax
- [OpenRouter](/02-model-api/openrouter) — 不想开三个账号？一个 key 全都能调
- [LiteLLM](/02-model-api/litellm) — 把三家 + 本地模型收进同一个入口
- [成本、限流与缓存](/02-model-api/cost-control) — 三家的省钱手段有共性
