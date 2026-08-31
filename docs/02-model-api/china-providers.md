# 国内模型厂商

> **最后实测**：2026-08-31 · **对应版本**：DeepSeek 官方文档 `api-docs.deepseek.com`（其余厂商见页内说明）

国内厂商在三件事上有实打实的优势：**价格、网络可达性、数据不出境**。这一章讲怎么挑、怎么接。

::: danger 本章只有 DeepSeek 一家是核实过的
检索预算有限，本次只完整核实了 DeepSeek 的模型 ID、定价和接入方式。

**其余五家（阿里百炼、智谱、Kimi、火山方舟、MiniMax）的模型 ID 与定价一律以官网为准**，本页只给定位、接入形态和官网地址。国内厂商的模型名和价格调整频率比国外还高——有些是按月调的——照抄任何教程里的数字都会出事。
:::

## 六家速览

| 厂商 | 品牌 / 模型系列 | 开发者平台 | 定位 |
| --- | --- | --- | --- |
| **DeepSeek** | DeepSeek V4 系列 | `https://platform.deepseek.com` | 价格屠夫，推理与代码强，文档极简干净 |
| **阿里云** | 百炼 / 通义千问（Qwen） | `https://bailian.console.aliyun.com` | 模型最全，云生态整合最深，开源版可自部署 |
| **智谱 AI** | GLM 系列 | `https://open.bigmodel.cn` | 老牌，工具调用与 Agent 场景投入多 |
| **月之暗面** | Kimi / Moonshot | `https://platform.moonshot.cn` | 长上下文起家，中文长文档处理口碑好 |
| **字节跳动** | 火山方舟 / 豆包（Doubao） | `https://www.volcengine.com/product/ark` | 企业级配额与稳定性，火山云生态 |
| **MiniMax** | MiniMax 系列 | `https://platform.minimaxi.com` | 语音/多模态是特色 |

## DeepSeek

唯一一家我完整核实过的，也是最适合当"第一个国内 key"的。

### 模型与接入

| 模型 ID | 说明 | 上下文 |
| --- | --- | --- |
| `deepseek-v4-pro` | 强档，复杂推理与代码 | 1M |
| `deepseek-v4-flash` | 快档，高频任务 | 1M |
| `deepseek-v4-flash-vision-exp` | 带视觉的实验版本 | 1M |

**两种接口形态都官方支持**，这一点很少见：

| 形态 | base_url |
| --- | --- |
| OpenAI 兼容 | `https://api.deepseek.com` |
| Anthropic 兼容 | `https://api.deepseek.com/anthropic` |

Anthropic 兼容端点的实际意义是：**很多为 Claude 写的工具（包括 Claude Code）可以直接改 `base_url` 指过来**，不用改代码。

```bash
export DEEPSEEK_API_KEY=sk-xxxxx
```

```python
from openai import OpenAI

client = OpenAI(
    api_key=os.environ["DEEPSEEK_API_KEY"],
    base_url="https://api.deepseek.com",
)

resp = client.chat.completions.create(
    model="deepseek-v4-pro",
    messages=[{"role": "user", "content": "用一句话解释什么是 KV cache"}],
)
print(resp.choices[0].message.content)
```

### 定价

单位是**美元 / 百万 token**。DeepSeek 的价目表有三个维度：模型档位、**是否命中缓存**、**是否高峰时段**。

| 模型 | 输入（缓存命中） | 输入（缓存未命中） | 输出 |
| --- | --- | --- | --- |
| `deepseek-v4-flash` | $0.007 ~ $0.014 | $0.22 ~ $0.44 | $0.66 ~ $1.32 |
| `deepseek-v4-pro` | $0.022 ~ $0.044 | $0.66 ~ $1.32 | $1.98 ~ $3.96 |
| `deepseek-v4-flash-vision-exp` | $0.007 ~ $0.014 | $0.22 ~ $0.44 | $0.66 ~ $1.32 |

每格里**前一个数是非高峰价，后一个是高峰价**——非高峰时段是高峰价的 **5 折**。

两个值得注意的地方：

1. **缓存命中比未命中便宜约 30 倍**，比 Claude 的 10 倍还激进。这让"把长系统提示词/长文档钉在前缀里"的收益极大。缓存的工作原理和[前缀匹配的坑](/02-model-api/claude-api#prompt-caching-最重要的省钱手段)是通用的。
2. 和 [Claude Opus 5](/02-model-api/claude-api)（$5 / $25）比，`deepseek-v4-pro` 高峰价的输出是它的 **1/6 左右**，非高峰不到 1/12。

::: warning 高峰时段窗口请自己确认
官方文档写明高峰时段为 **UTC 周一至周五 01:00–04:00 与 06:00–10:00**，其余时间按非高峰计价。

但这个窗口 DeepSeek 调整过不止一次，而且**换算成北京时间要 +8 小时**，很容易算错。跑定时批量任务想蹭折扣的话，**每次都去 `https://api-docs.deepseek.com/quick_start/pricing` 确认一遍**，别把窗口硬编码在脚本里。
:::

### 什么时候选 DeepSeek

| 适合 | 不适合 |
| --- | --- |
| 大批量文本处理、批注、分类 | 需要成熟多模态（图像生成、语音）的场景 |
| 代码相关任务 | 对海外合规有要求的项目 |
| 成本敏感的常驻 Agent | 需要国内顶级 SLA 保障的企业场景（选方舟/百炼） |
| 想用 Claude 生态工具但预算有限（走 Anthropic 兼容端点） | |

## 其余五家：怎么挑

::: warning 以下不含具体模型 ID 与价格
本次未核实。看到具体型号名和价格数字的教程，请一律去官网对照。
:::

### 阿里云百炼 / 通义千问

**选它的理由**：模型最全的一家。文本、多模态、语音、嵌入、重排都在同一个平台，做 [RAG](/07-rag-memory/) 时不用东拼西凑。而且通义千问系列**有开源版本**，这意味着你可以先用 API 验证效果，量大了之后把同一个模型[部署到本地](/01-local-llm/model-selection)，行为基本一致。

**代价**：阿里云的控制台对新手不友好，开通、授权、计费的概念层级比较多。

官网：`https://bailian.console.aliyun.com` · 文档：`https://help.aliyun.com/zh/model-studio/`

### 智谱 GLM

**选它的理由**：在工具调用和 Agent 场景上投入比较多，做[工作流](/04-workflow/)和 Agent 时候选。老牌厂商，API 稳定性口碑不错。

官网：`https://open.bigmodel.cn` · 文档：`https://docs.bigmodel.cn`

### Kimi / Moonshot

**选它的理由**：长上下文起家，中文长文档（合同、论文、财报）处理的口碑很好。要"把一本书扔进去问问题"这类任务，值得先试它。

官网：`https://platform.moonshot.cn`

### 火山方舟 / 豆包

**选它的理由**：字节的企业级基础设施，配额和稳定性是卖点，适合真的要上生产、需要谈 SLA 的场景。和火山云其他产品（对象存储、CDN、可观测）整合紧密。

官网：`https://www.volcengine.com/product/ark` · 控制台：`https://console.volcengine.com/ark`

### MiniMax

**选它的理由**：语音合成和多模态是它的差异化点。做[语音交互](/01-local-llm/multimodal-speech)类应用时值得对比。

官网：`https://platform.minimaxi.com`

## OpenAI 兼容性：一个必须验证的点

**几乎所有国内厂商都宣称"兼容 OpenAI 接口"。这句话的含金量差别很大。**

兼容分四个层次，从容易到难：

| 层次 | 内容 | 兼容情况 |
| --- | --- | --- |
| 1 | `POST /chat/completions`、`model` / `messages` / `temperature` | 基本都支持 |
| 2 | 流式（SSE，`stream: true`） | 大多支持，但 `[DONE]` 标记、事件粒度可能有出入 |
| 3 | **工具调用**（`tools` / `tool_calls` / `tool` role） | **差异最大，必须实测** |
| 4 | 结构化输出、JSON schema 严格模式、并行工具调用 | 参差不齐 |

::: tip 接一家新厂商时，先跑这四步再写业务代码
不要相信文档里的"完全兼容"。花十分钟按顺序验证：

1. 发一个最简单的 `chat.completions.create` — 通了说明层次 1 没问题
2. 加 `stream=True` 再发一次 — 通了说明层次 2 没问题
3. **定义一个工具让它调**，检查返回的 `tool_calls` 结构、`finish_reason` 是不是 `tool_calls`
4. **把 `tool_result` 发回去**，看能不能正常续上第二轮

第 3、4 步是绝大多数"兼容"翻车的地方：有的厂商 `tool_calls` 字段名不同，有的不支持并行调用，有的第二轮回传的消息结构要求不一样。

**Agent 完全依赖这两步。** 层次 3、4 不通的厂商，只能拿来做单轮任务，不能当 Agent 的模型。
:::

## 什么场景选谁

| 场景 | 推荐 | 理由 |
| --- | --- | --- |
| 大批量文本处理，成本第一 | DeepSeek（非高峰时段） | 单价最低，且缓存折扣极大 |
| 做 RAG，要嵌入 + 重排 + 生成一条龙 | 阿里百炼 | 一个平台配齐，省得对接三家 |
| 中文超长文档理解 | Kimi | 长上下文是它的立身之本 |
| Agent / 工具调用密集 | 智谱 GLM、DeepSeek | 先按上面四步实测再定 |
| 要谈 SLA、上生产、走公司采购 | 火山方舟、阿里百炼 | 企业侧支持体系完整 |
| 语音、多模态交互 | MiniMax、阿里百炼 | 差异化能力在这 |
| 数据绝对不能出内网 | **哪家 API 都不行** → [本地模型](/01-local-llm/) | 这是合规问题 |

## 混着用才是常态

国内厂商和国外厂商不是二选一。成熟的配置通常长这样：

```
                       ┌────────────────────┐
     任务  ───────────▶ │  LiteLLM 网关       │
                       └─────────┬──────────┘
                                 │
        ┌────────────────┬───────┴────────┬────────────────┐
        ▼                ▼                ▼                ▼
  ┌───────────┐   ┌────────────┐   ┌────────────┐   ┌────────────┐
  │ 本地 Ollama │   │  DeepSeek  │   │  Claude    │   │  百炼/GLM   │
  │ 隐私 & 高频 │   │  批量 & 省钱│   │ 难任务/Agent│   │  多模态/备份 │
  └───────────┘   └────────────┘   └────────────┘   └────────────┘
```

分流依据：**敏感数据走本地，量大的走 DeepSeek，难的走 Claude，其余当备份**。

实现方式见 [LiteLLM](/02-model-api/litellm) 和[模型路由与降级](/02-model-api/routing-fallback)。

::: warning 别忘了 key 也要分开管
六家厂商就是六把 key。它们的过期策略、轮换方式、后台位置都不一样，很容易出现"某个 key 半年前建的，没人记得在哪，也不敢删"。

从第一天就按[密钥管理](/02-model-api/key-management)里的做法登记：每把 key 的用途、所在环境、创建时间、谁在用。
:::

## 接下来

- [LiteLLM](/02-model-api/litellm) — 把这几家收进一个统一入口，顺便做预算限流
- [模型路由与降级](/02-model-api/routing-fallback) — 敏感度/成本/可用性怎么分流
- [成本、限流与缓存](/02-model-api/cost-control) — 缓存在国内厂商这边收益更大
- [模块 1 · 开源模型选型](/01-local-llm/model-selection) — 通义千问、GLM 这些都有开源版可自部署
