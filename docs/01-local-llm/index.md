# 模块 1 · 本地大模型

> **最后实测**：2026-08-31 · **对应版本**：Ollama `0.33.2` · llama.cpp `b10712` · vLLM `0.28.0` · SGLang `0.5.18`

这一模块解决一个具体问题：**把一个能跑 Agent 的模型，稳定地跑在你自己的机器上，并且用统一的接口暴露出去。**

不是"装个 Ollama 聊两句"。聊两句谁都会，难的是：上下文窗口够不够、工具调用可不可靠、并发会不会炸、换模型要不要改代码。这四件事没解决，本地模型就只是个玩具。

## 本模块地图

| 章节 | 讲什么 | 谁该看 |
| --- | --- | --- |
| [硬件与显存估算](/01-local-llm/hardware) | VRAM 估算公式、各档硬件能跑什么、tokens/秒的现实预期 | **所有人先看这一章**，决定后面怎么走 |
| [Ollama 完全指南](/01-local-llm/ollama) | 安装、模型库、CLI、REST API、`/v1` 兼容端点 | 新手主线 |
| [Ollama 进阶调优](/01-local-llm/ollama-advanced) | **上下文长度**、Modelfile、并发、KV cache 量化、`keep_alive`、环境变量全表 | **要跑 Agent 的必看** |
| [LM Studio](/01-local-llm/lmstudio) | GUI 起步、`lms` CLI、headless 守护进程、MLX | 喜欢图形界面 / Mac 用户 |
| [llama.cpp 与 llama-server](/01-local-llm/llamacpp) | 什么时候需要它、关键参数、GBNF 语法约束 | Ollama 不够用的时候 |
| [vLLM / SGLang](/01-local-llm/vllm-sglang) | 高吞吐推理、PagedAttention、什么场景才需要 | 有 A100/H100/多卡、要做生产 |
| [其他运行时横评](/01-local-llm/other-runtimes) | Jan / LocalAI / textgen / llamafile / MLX / KTransformers，谁还活着 | 选型阶段扫一眼 |
| [开源模型选型](/01-local-llm/model-selection) | **能不能可靠做工具调用**、各家模型的尺寸档位与硬件要求 | **所有人必看**，也是最容易过期的一章 |
| [量化详解](/01-local-llm/quantization) | GGUF 各档、imatrix、AWQ/GPTQ/FP8、怎么选 | 想榨干显存的 |
| [OpenAI 兼容层](/01-local-llm/openai-compatible) | 为什么所有调用都走这个接口、各运行时的兼容差异 | **所有人必看** |
| [嵌入与重排模型](/01-local-llm/embeddings-rerank) | bge / Qwen / nomic / jina / gte，维度与性能取舍 | 要做 RAG 的 |
| [本地多模态与语音](/01-local-llm/multimodal-speech) | Whisper 系、本地 TTS、本地 VLM，在 Agent 里怎么用 | 要做语音/图像入口的 |
| [性能测试与调优](/01-local-llm/benchmark-tuning) | 怎么量 tokens/秒和首 token 延迟、瓶颈定位 | 觉得"慢"但说不出多慢的 |

## 学完本模块你应该能

- 拿到一台机器，**算出**它能跑多大的模型、跑多长的上下文、大概多少 tokens/秒——而不是装完才发现跑不动
- 起一个 Ollama（或 llama.cpp / LM Studio）服务，把上下文窗口调到 Agent 真正够用的长度
- 用 `curl` 打通 `/v1/chat/completions`，并且**成功发出一次带 `tools` 的请求、拿到结构正确的 `tool_calls`**
- 说清楚 `Q4_K_M` 和 `Q8_0` 差在哪、什么时候值得多花一倍显存
- 本地跑起一套嵌入 + 重排，供[模块 7](/07-rag-memory/) 的 RAG 用
- 把本地模型挂到[模块 2](/02-model-api/litellm) 的网关后面，和云端模型长得一模一样

## 四个必须先建立的判断

### 1. "装得下"和"跑得动"和"跑得好"是三件事

这是新手最贵的一课。

| 层次 | 判断标准 | 卡在这里的表现 |
| --- | --- | --- |
| **装得下** | 权重 + KV cache + 开销 < 显存 | 加载报 OOM，或者悄悄卸载到 CPU 变得极慢 |
| **跑得动** | tokens/秒够快，首 token 延迟能忍 | 模型能答，但 Agent 一轮要等 5 分钟 |
| **跑得好** | 模型真的会按格式调用工具 | Agent 循环里模型把工具名拼错、参数不是 JSON、一直重试 |

大部分"本地模型不行"的抱怨，其实卡在第三层。[开源模型选型](/01-local-llm/model-selection)专门讲这个。

### 2. 上下文窗口是本地部署的头号坑

Ollama 会根据显存自动决定默认上下文长度，**显存小于 24 GiB 时默认只给 4K**。

4K 上下文跑 Agent 是什么体验？系统提示词 + 几个工具定义就吃掉一大半，跑三四轮工具调用就开始"失忆"——模型忘了自己刚才干过什么，于是重复调用同一个工具，或者干脆开始胡说。

**这不是模型能力问题，是配置问题。** 官方文档明确写着：网页搜索、Agent、编码这类任务应该至少设到 64000 tokens。怎么设见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)。

### 3. 接口统一比选对模型重要

本地模型半年换一茬（这一模块的[模型选型章](/01-local-llm/model-selection)是全站过期最快的页面）。你的业务代码不该跟着换。

所以本模块反复强调同一件事：**所有运行时都暴露 OpenAI 兼容接口，你的代码只认 `base_url` + `model` 两个变量。**

换模型 = 改一行配置。换运行时（Ollama → vLLM）= 改一行配置。切到云端 = 还是改一行配置。

细节见 [OpenAI 兼容层](/01-local-llm/openai-compatible)，那一章还列了各家**不兼容**的地方——那才是真正会让你半夜调试的部分。

### 4. 先跑通，再优化

如果你现在没有好显卡，**别死磕本地**。先用[模块 2](/02-model-api/) 的云端 API 把整套系统跑通，你会很快看清哪些环节是高频的、哪些是隐私敏感的——那些环节再换本地。

反过来做，很容易在环境问题上卡三天，正事一点没干。判断依据见[本地模型 vs 云端 API](/00-foundations/local-vs-cloud)。

## 和其他模块的关系

```
                        模块 1 · 本地大模型（本模块）
        ┌──────────────────────────────────────────────────┐
        │  运行时          Ollama / llama.cpp / LM Studio     │
        │                 vLLM / SGLang / MLX               │
        │  ────────────────────────────────────────────────  │
        │  模型            对话模型 · 嵌入模型 · 重排模型        │
        │                 VLM · Whisper · TTS                │
        │  ────────────────────────────────────────────────  │
        │  统一出口        OpenAI 兼容 /v1                    │
        └────────────────────────┬─────────────────────────┘
                                 │
             ┌───────────────────┼───────────────────┐
             │                   │                   │
             ▼                   ▼                   ▼
     模块 2 · 网关          模块 5 · Agent        模块 7 · RAG
     LiteLLM 把本地和       OpenClaw / Claude     本地嵌入 + 重排
     云端并成一张模型表      Code 接本地模型        建索引不花钱
```

| 关系 | 说明 |
| --- | --- |
| **← [模块 0](/00-foundations/local-vs-cloud)** | 模块 0 讲"什么任务该走本地"，本模块讲"工程上怎么落地" |
| **→ [模块 2](/02-model-api/)（云端 API）** | 本模块让本地模型说 OpenAI 方言，模块 2 的网关才能把本地和云端放进同一张模型表，做混合路由 |
| **→ [模块 5](/05-agent/)（Agent）** | Agent 是对本模块最苛刻的消费方：要长上下文、要可靠工具调用、要几十轮不崩。本模块的[上下文设置](/01-local-llm/ollama-advanced)和[模型选型](/01-local-llm/model-selection)直接决定 Agent 跑不跑得起来 |
| **→ [模块 7](/07-rag-memory/)（RAG）** | [嵌入与重排](/01-local-llm/embeddings-rerank)是 RAG 的底座。建索引要跑上万次嵌入，这件事本地做最划算 |
| **→ [模块 8](/08-fleet/)（多机编排）** | 多台机器各跑一份本地模型，是编队里最省钱的 worker 形态 |

::: tip 推荐的学习顺序
**只想快点跑起来**：[硬件估算](/01-local-llm/hardware) → [Ollama](/01-local-llm/ollama) → [Ollama 进阶（只看上下文那一节）](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)，三章就能用了。

**要跑 Agent**：上面三章 + [模型选型](/01-local-llm/model-selection) + [OpenAI 兼容层](/01-local-llm/openai-compatible)。工具调用不通，后面全白搭。

**要做 RAG**：[Ollama](/01-local-llm/ollama) + [嵌入与重排](/01-local-llm/embeddings-rerank)，其他可以先跳。

**vLLM / SGLang 那一章，没有 24GB 以上独显就别看了**，那是给多并发生产环境准备的。
:::

## 开工前先备齐

| 要准备的 | 说明 | 卡住了看 |
| --- | --- | --- |
| **一块能用的加速器** | NVIDIA 独显 / Apple Silicon / AMD（ROCm 或 Vulkan）。纯 CPU 也能跑，但只适合 3B 以下。**先算清楚自己这块能干什么**，别按最大档准备 | [硬件与显存估算](/01-local-llm/hardware) · [硬件规划](/00-foundations/hardware-planning) |
| **足够的磁盘** | 按你实际跑得动的档位算：一个 30B 级模型的 Q4 约 18～23 GB，一个 3B 的只要 2 GB。**模型是最容易吃爆磁盘的一项**，定期 `ollama list` 清一遍 | [硬件规划 · 盯住磁盘](/00-foundations/hardware-planning#windows-上的三个具体配置) |
| **`curl` 与 Python（或 Node）** | 验证接口必备 | [环境准备](/00-foundations/env-setup) |
| **能连上 Hugging Face / ollama.com** | 国内网络需要自行解决 | — |
| **（可选）Docker** | LocalAI、vLLM 用容器部署最省事 | [Docker 速成](/00-foundations/docker-primer) |

## 三个新手最常见的误判

| 误判 | 实际情况 |
| --- | --- |
| **"参数量越大越好"** | 一个 30B 模型跑在 4K 上下文里，做 Agent 的表现会输给 8B 模型跑在 64K 上下文里。**先把上下文调对，再考虑换大模型** |
| **"量化会毁掉模型"** | `Q4_K_M` 相对 F16 在 Llama-3-8B 上的困惑度只升了约 0.175，体感几乎无差；但 `Q2_K` 升了 3.5，那才是真的坏了。取舍见[量化详解](/01-local-llm/quantization) |
| **"本地模型不会工具调用"** | 2026 年的主流开源模型（打了 `tools` 标签的那些）大多会。**更常见的原因是上下文太短，或者运行时没开对参数**——比如 vLLM 不加 `--enable-auto-tool-choice` 就永远不会返回 `tool_calls` |

::: warning 这一模块的信息半衰期很短
模型每个月都在换。本模块给出的所有模型名、尺寸、版本号都是 **2026-08-31 当天从官方来源核实的**，但你读到的时候很可能已经变了。

判断一页内容是否还新鲜，看页首的"最后实测"日期。超过三个月的，命令可能还对，模型名多半已经不对了——去 [ollama.com/search](https://ollama.com/search) 看当前有什么。
:::

## 自己核实用的权威来源

这一模块的内容全部来自下面这几处。**发现本站和它们对不上时，以它们为准**，并按[维护约定](/appendix/contributing)提个修正。

| 主题 | 权威来源 | 小技巧 |
| --- | --- | --- |
| Ollama 命令 / 环境变量 / API | `docs.ollama.com` | **页面 URL 后面加 `.md` 直接拿原始 Markdown**；`llms.txt` 是全站索引 |
| 当前有哪些模型 | `ollama.com/search` | 用 `Tools` / `Vision` / `Embedding` 标签筛，模型 tags 页有体积和上下文窗口 |
| llama.cpp 参数 | 仓库里的 `tools/server/README.md` | 参数表是自动生成的，比任何博客都准 |
| 量化档的质量数据 | 仓库里的 `tools/quantize/README.md` | 有官方实测的困惑度增量和 bits/weight |
| vLLM 参数与工具解析器 | `docs.vllm.ai` | Tool Calling 那一页每次新模型发布都会更新 |
| LM Studio | `lmstudio.ai/docs` | — |
| 嵌入模型的维度 | 模型在 Hugging Face 上的 `config.json` | 看 `hidden_size` 和 `max_position_embeddings` |

**最可靠的核实方式其实是本机实测**：`ollama ps` 告诉你上下文和显存的真值，`llama-bench` 告诉你速度的真值。文档会过期，你的机器不会骗你。

## 接下来

- **从零开始** → [硬件与显存估算](/01-local-llm/hardware)，先搞清楚你的机器能干什么
- **机器已经够用，想直接装** → [Ollama 完全指南](/01-local-llm/ollama)
- **装完了但 Agent 老"失忆"** → [Ollama 进阶调优](/01-local-llm/ollama-advanced)
- **在纠结用哪个模型** → [开源模型选型](/01-local-llm/model-selection)
