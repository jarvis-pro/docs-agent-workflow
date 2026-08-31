# 其他运行时横评

> **最后实测**：2026-08-31 · 活跃度数据来自各项目 GitHub 仓库当日快照

本地推理生态里有几十个项目，但**真正值得你花时间的不到十个**。这一章帮你快速判断：谁还活着、谁适合你、谁可以直接跳过。

## 活跃度快照（2026-08-31）

判断一个开源项目值不值得依赖，最简单的信号是最近一次提交。

| 项目 | 最近提交 | Star | 状态 |
| --- | --- | --- | --- |
| [llama.cpp](https://github.com/ggml-org/llama.cpp) | 当天 | 126k | 🟢 **生态基座** |
| [vLLM](https://github.com/vllm-project/vllm) | 当天 | 91k | 🟢 生产推理标准 |
| [LocalAI](https://github.com/mudler/LocalAI) | 当天 | 49k | 🟢 活跃 |
| [Jan](https://github.com/janhq/jan) | 当天 | 44k | 🟢 活跃 |
| [SGLang](https://github.com/sgl-project/sglang) | 当天 | 33k | 🟢 活跃 |
| [whisper.cpp](https://github.com/ggml-org/whisper.cpp) | 当天 | 53k | 🟢 活跃 |
| [mlx-lm](https://github.com/ml-explore/mlx-lm) | 当天 | 6.8k | 🟢 Apple 官方 |
| [KTransformers](https://github.com/kvcache-ai/ktransformers) | 3 天前 | 19k | 🟢 活跃 |
| [llamafile](https://github.com/mozilla-ai/llamafile) | 5 天前 | 26k | 🟢 活跃（**仓库已迁到 `mozilla-ai/`**） |
| [textgen（原 text-generation-webui）](https://github.com/oobabooga/textgen) | 2 周前 | 48k | 🟢 活跃（**已改名**） |
| [faster-whisper](https://github.com/SYSTRAN/faster-whisper) | 2025-11 | 25k | 🟡 放缓约 9 个月 |
| [GPT4All](https://github.com/nomic-ai/gpt4all) | 2025-05 | 77k | 🔴 **停更约 15 个月** |
| [Text Generation Inference](https://github.com/huggingface/text-generation-inference) | 2026-03 | 11k | 🔴 **仓库已归档** |

::: danger 两个"看起来很火"但其实已经停了的项目
- **GPT4All**：77k star，很多两年前的教程还在推荐它。但仓库最后一次提交是 2025 年 5 月，**已经十五个月没动了**。新模型基本跑不了。别在新项目里用。
- **Hugging Face TGI**：曾经是 vLLM 最主要的竞争者，现在**仓库已归档（archived）**。历史文章里看到"TGI vs vLLM"的对比，直接跳过 TGI 那一半。

star 数是历史积累，不代表现在还活着。**看最近提交时间。**
:::

## 谁适合什么

| 项目 | 一句话定位 | 最适合谁 | 别用它如果 |
| --- | --- | --- | --- |
| **[Ollama](/01-local-llm/ollama)** | 最省事的本地模型管理器 | 几乎所有人的起点 | 要极致吞吐 |
| **[LM Studio](/01-local-llm/lmstudio)** | 带 GUI 的 Ollama + MLX | 新手、Mac 用户 | 要容器化、要版本化配置 |
| **[llama.cpp](/01-local-llm/llamacpp)** | 底层引擎，所有旋钮 | 要 GBNF、要细粒度 offload | Ollama 已经够用 |
| **[vLLM](/01-local-llm/vllm-sglang)** | 生产推理服务 | 多并发、多卡、批量推理 | 单人用、显存 < 24GB、Mac |
| **[SGLang](/01-local-llm/vllm-sglang)** | 同上 + RL 后端 | 前缀共享密集、做后训练 | 同上 |
| **Jan** | 开源的 LM Studio | 要 GUI 但介意闭源 | — |
| **LocalAI** | 全能自托管 AI 网关 | 一个服务同时要 LLM + 图像 + 语音 | 只需要跑个对话模型 |
| **textgen** | 参数调教实验台 | 折腾采样参数、试 LoRA | 只想要个稳定服务 |
| **llamafile** | 单文件即可执行的模型 | 分发给不懂技术的人 | 需要频繁换模型 |
| **MLX / mlx-lm** | Apple 官方框架 | Apple Silicon 追速度 | 非 Mac |
| **KTransformers** | 有限显存跑超大 MoE | 内存大显存小、想跑 671B 级模型 | 常规尺寸模型 |
| ~~GPT4All~~ | — | — | **已停更，别用** |
| ~~TGI~~ | — | — | **已归档，别用** |

## Jan

**开源的桌面 LLM 应用**，定位对标 LM Studio，但代码开源。

| 项 | 情况 |
| --- | --- |
| 界面 | 桌面 GUI，跨平台 |
| 本地 API | 提供 OpenAI 兼容的本地服务 |
| 云模型 | 可以同时接云端 API |
| 开源 | ✅（LM Studio 是闭源的） |

**什么时候选 Jan 而不是 LM Studio**：你在企业环境里，闭源软件过不了合规；或者你想改它的行为。

**什么时候不选**：LM Studio 的 MLX 支持和 `lms` CLI 更成熟，Mac 用户和需要 headless 部署的人优先 LM Studio。

::: warning Jan 的具体命令行与 API 细节未逐条核实
本页只核实了它的仓库活跃度。具体的端口、CLI、配置格式请以 [github.com/janhq/jan](https://github.com/janhq/jan) 的 README 为准。
:::

## LocalAI

**"一个服务搞定所有本地 AI"**。它不只是 LLM，还包括图像生成、语音转文字、文字转语音、嵌入、重排，全部走 OpenAI 兼容接口。

| 优势 | 代价 |
| --- | --- |
| 一套 API 覆盖多种模态 | 配置比 Ollama 复杂 |
| Docker 部署友好 | 镜像大 |
| 后端可插拔（llama.cpp、whisper.cpp 等） | 抽象层多了一层，排查问题绕 |

**什么时候选它**：你要做一个"本地 AI 中枢"，同时需要对话 + 转录 + TTS + 嵌入，不想装四个服务各占一个端口。

**什么时候不选**：只需要跑对话模型。那用 Ollama，简单得多。

::: warning LocalAI 的配置格式未逐条核实
模型配置 YAML 的字段、后端名称、端点路径请以 [github.com/mudler/LocalAI](https://github.com/mudler/LocalAI) 的文档为准。这个项目迭代很快。
:::

## textgen（原 text-generation-webui）

社区里最老牌的"什么都能调"的 Web UI。它的价值不在于跑得快，而在于**把所有采样参数、加载器、扩展都摆在界面上**。

**项目已改名**：`oobabooga/text-generation-webui` 现在重定向到 **`oobabooga/textgen`**。旧链接还能跳转，但脚本里写死旧路径的 `git clone` 建议更新。

| 适合 | 不适合 |
| --- | --- |
| 研究采样参数对输出的影响 | 当稳定的生产服务 |
| 试 LoRA / 角色卡 / 各种扩展 | 无人值守部署 |
| 对比不同加载器的行为 | 追求最简配置 |

**定位**：实验台，不是服务器。

## llamafile

llamafile 的想法很妙：**把模型权重和推理引擎打包成一个可执行文件**，双击就能跑，跨平台，不需要安装任何依赖。

**项目已迁移**：仓库从 `Mozilla-Ocho/llamafile` 迁到了 **`mozilla-ai/llamafile`**。

| 场景 | 价值 |
| --- | --- |
| 给非技术同事一个"能用的 AI" | ⭐⭐⭐⭐⭐ 发一个文件过去就完了 |
| 离线/隔离环境分发 | ⭐⭐⭐⭐ 没有网络也没有包管理器 |
| 教学、演示 | ⭐⭐⭐⭐ 零配置 |
| 日常开发使用 | ⭐⭐ 换模型要换整个文件 |

**一句话**：分发神器，不是日常工具。

## MLX 与 mlx-lm

**Apple 官方的机器学习框架**，专为统一内存架构设计。`mlx-lm` 是它的 LLM 工具包。

安装：

```bash
pip install mlx-lm
```

生成文本：

```bash
mlx_lm.generate --model mlx-community/Qwen3-8B-4bit --prompt "解释一下 RAG"
```

交互对话：

```bash
mlx_lm.chat
```

起一个服务：

```bash
mlx_lm.server
```

把 HF 模型转成 MLX 格式并量化：

```bash
mlx_lm.convert --model mistralai/Mistral-7B-Instruct-v0.3 -q
```

| 命令 | 作用 |
| --- | --- |
| `mlx_lm.generate` | 单次生成 |
| `mlx_lm.chat` | 交互式 REPL |
| `mlx_lm.server` | HTTP 服务 |
| `mlx_lm.convert` | 转换 + 量化（`-q` 开量化） |
| `mlx_lm.lora` | LoRA 微调 |
| `mlx_lm.cache_prompt` | 提示词缓存 |
| `mlx_lm.benchmark` | 基准测试 |

**Mac 上什么时候直接用 mlx-lm**

- **要微调**：`mlx_lm.lora` 是 Apple Silicon 上做 LoRA 最顺的路
- **要自己量化模型**：`mlx_lm.convert -q` 一条命令
- **只是想跑得快**：用 [LM Studio 的 MLX 运行时](/01-local-llm/lmstudio#apple-silicon-的-mlx-支持) 更省事，不用碰命令行

官方说明：大模型的内存 wiring 优化需要 **macOS 15.0 以上**。

MLX 生态的模型主要在 Hugging Face 的 `mlx-community` 组织下。**新模型的 MLX 版本通常比 GGUF 版本晚几天到几周。**

## KTransformers

一个很特别的项目：**用有限的显存跑超大 MoE 模型**。

核心思路和 llama.cpp 的 `--n-cpu-moe` 类似但更激进——把 MoE 的稀疏专家权重放在 CPU 内存，只把注意力层和常用部分放 GPU，配合内核优化把损失压到最小。

| 场景 | 适合度 |
| --- | --- |
| 内存 128GB+、显存 24GB，想跑几百 B 的 MoE | ⭐⭐⭐⭐⭐ 这就是它存在的理由 |
| 常规 7B～70B 稠密模型 | ⭐ 用 llama.cpp/vLLM 就好 |
| 生产服务 | ⭐⭐ 定位偏研究 |

::: warning KTransformers 的具体安装与配置未逐条核实
这个项目对 CUDA 版本、Python 环境、模型格式的要求比较挑，且迭代快。请以 [github.com/kvcache-ai/ktransformers](https://github.com/kvcache-ai/ktransformers) 的文档为准。

在决定投入之前，先算一下：**用同样的钱租几小时云 GPU 跑完任务，是不是比折腾几天更划算**。见[本地模型 vs 云端 API](/00-foundations/local-vs-cloud#一个容易忽略的中间选项)。
:::

## 选择路径

```
                    你想干什么？
                         │
   ┌─────────────────────┼─────────────────────┐
   │                     │                     │
   ▼                     ▼                     ▼
 跑起来就行           要图形界面            要极致性能
   │                     │                     │
   ▼                     ▼                     ▼
 Ollama            闭源可以? ──是──► LM Studio    多并发?
   │                  │                          │  │
   │                  否                        是  否
   │                  │                          │  │
   │                  ▼                          ▼  ▼
   │                 Jan                      vLLM  Mac?
   │                                          SGLang │
   │                                              是─┴─否
   │                                               │   │
   │                                               ▼   ▼
   └─── 需要 GBNF / 细粒度控制 ───────────────► MLX  llama.cpp
```

## 一个务实的建议

::: tip 别做运行时收藏家
本地推理生态每半年就冒出一批新项目。**大部分人一辈子只需要两个**：

1. **Ollama**（或 LM Studio）—— 日常跑模型
2. **vLLM** —— 真的需要扛并发的时候

其余的都是"有特定需求才去看"。特定需求包括：

| 需求 | 去看 |
| --- | --- |
| 要 GBNF 强约束 | llama.cpp |
| Mac 追速度 | MLX |
| 一个服务管多模态 | LocalAI |
| 要分发给别人 | llamafile |
| 显存不够跑超大 MoE | KTransformers |

把时间花在**模型选型**和**上下文配置**上，回报比换运行时高得多。
:::

## 接下来

- 回到主线 → [Ollama 完全指南](/01-local-llm/ollama)
- 挑模型 → [开源模型选型](/01-local-llm/model-selection)
- 语音相关的运行时（whisper.cpp、TTS）→ [本地多模态与语音](/01-local-llm/multimodal-speech)
- 统一接口 → [OpenAI 兼容层](/01-local-llm/openai-compatible)
