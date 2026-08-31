# OpenAI 兼容层

> **最后实测**：2026-08-31 · **对应版本**：Ollama `0.33.2` · llama.cpp `b10712` · vLLM `0.28.0` · LM Studio `lms 0.0.47`

这一章讲一件事：**为什么你所有的模型调用都应该走同一个接口形状，以及各家在这个形状上的偏差在哪。**

第一句是共识，第二句才是这一章真正的价值——**偏差都藏在工具调用和结构化输出上，恰好是 Agent 最依赖的部分。**

## 为什么统一接口

OpenAI 的 `/v1/chat/completions` 事实上成了行业通用协议。所有本地运行时和几乎所有云厂商都提供了兼容层。

这意味着你的代码只需要两个变量：

```python
from openai import OpenAI

client = OpenAI(base_url=BASE_URL, api_key=API_KEY)
resp = client.chat.completions.create(model=MODEL, messages=[...])
```

| 换什么 | 改什么 |
| --- | --- |
| Ollama → llama.cpp | `base_url` |
| 本地 → 云端 | `base_url` + `api_key` |
| 27B → 8B | `model` |
| 加一个降级链 | 在网关里配，代码不动 |

**这不是过度设计，是必需品**

本地模型半年换一茬（见[模型选型](/01-local-llm/model-selection)那一章开头的警告）。你的 Agent 代码不该跟着换。

**把"用哪个模型"从代码里挪到配置里**，是本地部署里回报最高的一个决定。等你第一次遇到"这个模型突然不好用了"的时候，你会庆幸自己这么干了。

## 各运行时的端点对照

| 端点 | Ollama | llama.cpp | LM Studio | vLLM |
| --- | --- | --- | --- | --- |
| 默认端口 | `11434` | `8080` | `1234` | `8000` |
| `/v1/chat/completions` | ✅ | ✅ | ✅ | ✅ |
| `/v1/completions` | ✅ | ✅ | ✅ | ✅（不支持 `suffix`） |
| `/v1/models` | ✅ | ✅ | ✅ | ✅ |
| `/v1/embeddings` | ✅ | ✅ | ✅ | ✅（仅嵌入模型） |
| `/v1/responses` | ✅（v0.13.3+，非有状态） | ✅ | ✅ | ✅ |
| Anthropic `/v1/messages` | ✅ | ✅ | ✅ | — |
| 重排端点 | ❌ | ✅（`--rerank`） | — | — |
| `/v1/audio/transcriptions` | ❌ | — | — | ✅（ASR 模型） |

**端口冲突是真实存在的**

`8080` 是最常见的端口，很多东西都在抢它（[n8n](/04-workflow/n8n-install)、各种 Web 服务）。

建议在自己的机器上固定一套约定，比如：

| 服务 | 端口 |
| --- | --- |
| Ollama | 11434（默认，别改） |
| llama-server | 8081 |
| LM Studio | 1234（默认） |
| LiteLLM 网关 | 4000 |

写进笔记，不然三个月后你会忘。

## 认证

| 运行时 | 默认 | 怎么开 |
| --- | --- | --- |
| Ollama | **无认证** | 没有内置认证，必须在前面套反向代理 |
| llama.cpp | 无 | `--api-key KEY` 或 `--api-key-file FNAME`（一行一个） |
| LM Studio | 无 | 应用内启用认证 |
| vLLM | 无 | `--api-key` 或 `VLLM_API_KEY` |

::: danger 三条必须记住的安全事实
**1. Ollama 完全没有内置认证。** 一旦 `OLLAMA_HOST=0.0.0.0`，同网段任何人都能用你的显卡、看你的模型列表、发任意请求。

**2. vLLM 的 `--api-key` 只保护一部分路径。** 官方文档明确警告：它只认证 `/v1`、`/v2`、`/inference` 前缀下的端点，**`/invocations` 等端点不受保护**，而后者暴露的推理能力和 `/v1` 完全一样。

**3. 客户端的 `api_key` 字段通常被忽略。** Ollama 官方示例里写的是 `api_key='ollama'  # required but ignored`——SDK 要求这个字段非空，服务端根本不看。**别以为填了就有认证。**

正确做法：本地服务只监听 `127.0.0.1`，需要跨机访问时统一走一个带认证的反向代理或 [LiteLLM 网关](/02-model-api/litellm)。见[安全基线](/00-foundations/security-baseline)。
:::

## 兼容性的真相：坑都在这里

单轮对话谁都兼容。**下面这些才是会让你半夜调试的地方。**

### 差异总表

| 特性 | Ollama | llama.cpp | vLLM | 说明 |
| --- | --- | --- | --- | --- |
| `tools` | ✅ | ✅ | **需显式开启** | 见下 |
| **`tool_choice`** | ❌ | 部分 | ✅（`auto`/`required`/`none`/具名） | **最大的坑** |
| `parallel_tool_calls` | 未文档化 | — | ✅（默认 `true`） | — |
| `response_format` | ✅ | ✅（JSON Schema） | ✅ | — |
| `seed` | ✅ | ✅ | ✅ | — |
| `logprobs` | ❌ | — | — | 想做置信度判断的注意 |
| `logit_bias` | ❌ | ✅（`--logit-bias`） | — | — |
| `n`（多候选） | ❌ | — | — | 想要 best-of-N 的注意 |
| `user` | ❌ | — | 被忽略 | 想做用户级追踪的注意 |
| `stream_options.include_usage` | ✅ | — | — | 流式统计 token 数 |
| 图片输入 | ✅ **仅 base64** | ✅ | ✅ | **不支持图片 URL** |
| `reasoning_effort` | ✅（`high`/`medium`/`low`/`max`/`none`） | ✅（另有 `minimal`/`xhigh`） | — | 各家取值范围不同 |
| 设上下文长度 | ❌ | 启动参数 `-c` | 启动参数 `--max-model-len` | 见下 |
| 传厂商私有参数 | `options`（原生 API） | 启动参数 | `extra_body` | — |

### 坑 1：`tool_choice` 不通用

::: danger 这是本地 Agent 最常见的翻车点
很多 Agent 框架会发 `tool_choice: "required"` 强制模型必须调用工具。

**Ollama 的 `/v1` 端点不支持这个字段**，行为退化成 `auto`——模型可以选择不调工具，直接输出自然语言。框架期待 `tool_calls`，拿到 `content`，解析崩溃。

更糟的是它**不报错**，只是安静地忽略。你的日志里什么异常都没有，只有莫名其妙的解析失败。

| 需求 | 方案 |
| --- | --- |
| 用 Ollama 又需要强制工具调用 | 系统提示词里明确要求 + 应用层校验重试 |
| 需要真正的强制 | 换 [vLLM](/01-local-llm/vllm-sglang)（支持 `required`） |
| 需要绝对保证格式 | [llama.cpp 的 GBNF / JSON Schema 约束](/01-local-llm/llamacpp#gbnf-语法约束输出) |
:::

### 坑 2：vLLM 不加参数就永远没有工具调用

```bash
vllm serve <model> --enable-auto-tool-choice --tool-call-parser <解析器名>
```

不加这两个参数，vLLM 会把模型输出的工具调用当**普通文本**放进 `content`。请求成功、状态码 200、就是没有 `tool_calls`。

解析器名要**按模型家族选**，选错等于没开。对照表见 [vLLM 那一章](/01-local-llm/vllm-sglang#工具调用-必须显式开启)。

### 坑 3：`/v1` 设不了上下文长度

OpenAI 的 API 规范里没有"上下文窗口"这个参数。所以：

| 运行时 | 上下文长度在哪设 |
| --- | --- |
| Ollama | 服务级 `OLLAMA_CONTEXT_LENGTH`，或做一个带 `PARAMETER num_ctx` 的 Modelfile 副本 |
| llama.cpp | 启动参数 `-c` |
| vLLM | 启动参数 `--max-model-len` |
| LM Studio | 加载模型时的滑块 |

**都是启动时决定的，运行时改不了。** 这就是为什么[上下文配置](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)必须在部署阶段做对。

### 坑 4：原生 API 和 `/v1` 的消息格式不一样

以 Ollama 为例，工具结果消息的格式：

| 项 | Ollama 原生 `/api/chat` | OpenAI `/v1/chat/completions` |
| --- | --- | --- |
| 工具结果消息 | `{"role":"tool","tool_name":"...","content":"..."}` | `{"role":"tool","tool_call_id":"...","content":"..."}` |
| `arguments` 类型 | JSON **对象** | JSON **字符串**（需要 `json.loads`） |

**这是"照着 Ollama 文档写完，换成 OpenAI SDK 就崩"的原因。**

::: tip 结论：永远用 `/v1`，别用原生 API
除非你需要某个 `/v1` 没有的能力（比如 Ollama 的 `/api/embed`、`/api/ps`），否则一律走 `/v1`。

好处：换运行时、换厂商时代码不用改。多花的那点功夫在第一次换模型时就赚回来了。
:::

### 坑 5：图片只能传 base64

Ollama 官方文档明确列出：图片内容支持 base64 编码，**不支持 `image_url` 形式的 URL**。

也就是说，这样是不行的：

```json5
{ "type": "image_url", "image_url": "https://example.com/pic.png" }
```

必须先下载再编码成 `data:image/png;base64,...`。

::: warning 顺带一个安全提醒
"让模型去访问一个 URL"这件事本身就是风险点——URL 可能来自用户输入或工具返回，指向内网地址就是 SSRF。

本地运行时不支持图片 URL，某种意义上帮你堵了这个洞。**自己实现下载时记得做地址校验。** 见[提示注入防御](/09-production/prompt-injection)。
:::

## 无缝切换本地/云端

### 最小可行做法：环境变量

```python
import os
from openai import OpenAI

client = OpenAI(
    base_url=os.environ["LLM_BASE_URL"],
    api_key=os.environ["LLM_API_KEY"],
)
MODEL = os.environ["LLM_MODEL"]
```

```bash
LLM_BASE_URL=http://localhost:11434/v1 LLM_API_KEY=ollama LLM_MODEL=qwen3.6-64k python app.py
```

切云端只改这三个环境变量。**够用，但只能一次用一个。**

### 推荐做法：中间放一个网关

```
                你的代码
                    │
         base_url = http://gateway:4000/v1
                    │
                    ▼
         ┌────────────────────────┐
         │   LiteLLM 网关          │
         │   ─ 统一模型列表          │
         │   ─ 按名字路由            │
         │   ─ 失败自动降级          │
         │   ─ 成本与调用日志        │
         └──┬────────┬────────┬───┘
            │        │        │
            ▼        ▼        ▼
       Ollama   llama.cpp   云端 API
      (11434)    (8081)    Claude/GPT
```

好处：

| 能力 | 说明 |
| --- | --- |
| **一个模型列表** | 本地和云端模型在 `/v1/models` 里长得一样 |
| **按名字路由** | `local-fast` / `local-smart` / `cloud-strong` 这样的语义化名字 |
| **自动降级** | 本地服务挂了自动切云端，代码无感 |
| **统一认证** | 一把 key，网关负责往下游转 |
| **成本可见** | 所有调用都有日志和统计 |

搭建方法见[模块 2 · LiteLLM](/02-model-api/litellm)，路由策略见[模型路由与降级](/02-model-api/routing-fallback)。

**语义化模型名是个好习惯**

不要在业务代码里写 `qwen3.6:27b-q4_K_M`。写 `local-agent`，在网关里映射。

理由：三个月后你换成 `qwen4:30b` 时，只改网关配置一行，不用全局搜索替换。

## 迁移前的兼容性验证清单

换运行时或换厂商前，**逐条实测**，别看文档说支持就信：

| # | 测什么 | 怎么测 |
| --- | --- | --- |
| 1 | 基础对话 | 发一条 `messages`，看 `content` |
| 2 | 流式 | `stream: true`，看是否正常分块 |
| 3 | token 统计 | 看响应里有没有 `usage` |
| 4 | **工具调用** | 发一个 `tools`，看有没有 `tool_calls`，`arguments` 能不能解析 |
| 5 | **多工具选择** | 给 8 个工具，看选得对不对 |
| 6 | **多轮工具循环** | 把结果喂回去，跑 5 轮 |
| 7 | `tool_choice` | 发 `required`，看是否真的强制 |
| 8 | 结构化输出 | 发 `response_format` 的 JSON Schema |
| 9 | 长上下文 | 塞满上下文，看会不会截断或报错 |
| 10 | 并发 | 同时发 5 个请求 |

::: tip 把这个清单写成一个脚本
一次投入，长期受益。以后每次换模型、换运行时、升级版本，跑一遍几分钟出结果。

第 4～7 条是 Agent 场景的生死线，务必包含。评估方法论见[模块 3 · 提示词评估与迭代](/03-prompting/eval)。
:::

## 常见问题

### 工具明明传了，但模型不调用，直接回答了

按概率排查：

1. **模型不支持工具调用** → 在 [ollama.com/search](https://ollama.com/search) 确认有 `tools` 标签
2. **vLLM 没加 `--enable-auto-tool-choice`** → 见[坑 2](#坑-2-vllm-不加参数就永远没有工具调用)
3. **传了 `tool_choice: required` 但运行时不支持** → 见[坑 1](#坑-1-tool-choice-不通用)
4. **工具描述写得太模糊**，模型觉得不需要调 → 见[模块 3 · 工具调用原理](/03-prompting/tool-calling)
5. **上下文太短**，工具定义被截断了 → 查 `ollama ps` 的 `CONTEXT` 列

### 换了个"OpenAI 兼容"的服务，单轮好用，Agent 就崩

几乎一定是工具调用的兼容差异。跑上面清单的第 4～7 条。

最常见的三种：`arguments` 是对象不是字符串、`tool_call_id` 字段缺失、`tool_choice` 被忽略。

### 客户端报 "api_key must be set"

OpenAI SDK 要求这个字段非空，即使服务端不校验。随便填一个非空字符串：

```python
client = OpenAI(base_url="http://localhost:11434/v1", api_key="ollama")
```

**注意：这不是认证。** 服务端真的没在看它。

### 想同时用 Ollama 和 vLLM，代码里怎么区分

不区分。两个都挂到 [LiteLLM](/02-model-api/litellm) 后面，用不同的语义化模型名区分。代码里只有一个 `base_url`。

## 接下来

- 搭统一网关 → [模块 2 · LiteLLM](/02-model-api/litellm)
- 路由与降级策略 → [模块 2 · 模型路由与降级](/02-model-api/routing-fallback)
- 工具调用的原理和写法 → [模块 3 · 工具调用原理](/03-prompting/tool-calling)
- 结构化输出的完整方法 → [模块 3 · 结构化输出](/03-prompting/structured-output)
- 把本地模型接到 Agent → [模块 5 · 接入模型](/05-agent/openclaw-models)
