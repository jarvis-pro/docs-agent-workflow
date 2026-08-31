# vLLM / SGLang：高吞吐推理

> **最后实测**：2026-08-31 · **对应版本**：vLLM `0.28.0`（2026-08-26）· SGLang `0.5.18`（2026-08-22）

这两个是**生产级推理引擎**。它们解决的不是"我能不能跑模型"，而是"我要同时服务几十上百个请求，怎么把 GPU 榨到极限"。

## 先说：你可能不需要它

::: danger 别在单人使用的场景上 vLLM
| 你的情况 | 该用什么 |
| --- | --- |
| 一个人用，偶尔跑几个请求 | [Ollama](/01-local-llm/ollama) / [LM Studio](/01-local-llm/lmstudio) |
| 显存 < 24GB | Ollama。vLLM 会预分配大块显存，小显存上反而更容易 OOM |
| 只有 Mac | **vLLM/SGLang 都不是给 Apple Silicon 用的**，走 [MLX](/01-local-llm/lmstudio#apple-silicon-的-mlx-支持) |
| 要跑 GGUF 量化模型 | Ollama / llama.cpp。vLLM 主要吃 safetensors + AWQ/GPTQ/FP8 |
| 想快速换模型试效果 | Ollama。vLLM 一个进程一个模型，换模型要重启 |

**vLLM 的适用场景只有三个**：多用户并发、批量离线推理、需要把一台 A100/H100 的吞吐榨干。
:::

## 为什么它们能快这么多

关键不在于"算得快"，而在于**显存利用率和调度**。

### PagedAttention：KV cache 的虚拟内存

传统做法给每个请求预留一整块连续显存，按"可能的最大长度"分配。实际请求往往用不满，浪费掉的显存高达 60～80%。

PagedAttention 借用了操作系统虚拟内存分页的思路：

```
传统：每个请求预留一大块连续显存
  请求A [████████░░░░░░░░░░░░░░░░]  ← 浪费 60%
  请求B [███░░░░░░░░░░░░░░░░░░░░░]  ← 浪费 85%

分页：KV cache 切成固定大小的块，按需分配，不要求连续
  块池 [A][A][B][A][B][C][A][C][ ][ ]
       ↑ 用多少给多少，还能在请求间共享相同前缀
```

带来三个直接收益：

| 收益 | 说明 |
| --- | --- |
| **能装下更多并发请求** | 省下来的显存全部变成更大的批 |
| **前缀自动共享** | 相同的系统提示词只算一次、只存一份 |
| **无需预估长度** | 请求可以随意增长直到上限 |

SGLang 的对应机制叫 **RadixAttention**——用基数树组织 KV cache，前缀共享做得更彻底，对"同一份长系统提示词 + 大量不同用户输入"的场景特别友好。

### 连续批处理

传统批处理要等一批里最慢的请求结束才能开下一批。连续批处理（也叫动态批处理）让完成的请求立刻退出、新请求立刻插进来，GPU 不空转。

vLLM 的 V1 引擎里 **chunked prefill 默认开启**：调度器优先处理解码请求，把所有待解码的请求先批起来，再用剩余的 token 预算调度预填充；单个预填充放不下就自动切块。

**效果**：长提示词的请求不会把短请求堵死。这对 Agent 场景很重要——Agent 的提示词通常很长。

## vLLM 快速上手

安装（需要 NVIDIA GPU + CUDA，具体版本要求见官方安装文档）：

```bash
pip install vllm
```

启动服务：

```bash
vllm serve Qwen/Qwen3-8B --api-key token-abc123
```

默认端口 **8000**。调用方式和其他 OpenAI 兼容服务一样：

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:8000/v1", api_key="token-abc123")
resp = client.chat.completions.create(
    model="Qwen/Qwen3-8B",
    messages=[{"role": "user", "content": "Hello!"}],
)
```

### 支持的端点

| 端点 | 说明 |
| --- | --- |
| `/v1/completions` | **不支持 `suffix`** |
| `/v1/chat/completions` | 主力；`user` 参数被忽略 |
| `/v1/chat/completions/batch` | 批量 |
| `/v1/responses`（含 `/{id}`、`/{id}/cancel`） | OpenAI Responses API |
| `/v1/embeddings` | 仅嵌入模型 |
| `/v1/audio/transcriptions` | 仅 ASR 模型 |
| `/v1/audio/translations` | 仅 ASR 模型 |

::: danger `--api-key` 只保护一部分端点
vLLM 官方文档明确警告：`--api-key`（或 `VLLM_API_KEY`）**只认证 `/v1`、`/v2`、`/inference` 前缀下的端点**。

同一个 HTTP 服务上的其他端点**不受保护**——尤其是 `/invocations`，它暴露的推理能力和 `/v1` 完全一样。

**别把 `--api-key` 当成安全边界。** 正确做法是放在反向代理后面，由代理做认证和路径白名单。完整清单见 vLLM 文档的 Security 页。
:::

### 核心参数

| 参数 | 作用 | 什么时候调 |
| --- | --- | --- |
| `--tensor-parallel-size N` | 张量并行度，把权重切到 N 张卡 | 单卡装不下，或想提高单卡可用的 KV cache |
| `--pipeline-parallel-size N` | 流水线并行 | 张量并行已到效率上限、或要跨节点 |
| `--gpu-memory-utilization` | 预分配显存比例 | 出现 preemption 时调高；和别的进程共享 GPU 时调低 |
| `--max-model-len` | 上下文上限 | 默认读模型配置；显存不够时调小 |
| `--max-num-seqs` | 最大并发序列数 | KV cache 不够时调小 |
| `--max-num-batched-tokens` | 单批 token 预算 | 追吞吐时调大，官方建议 **> 8192**（尤其小模型 + 大显卡） |
| `--enable-expert-parallel` | MoE 层用专家并行代替张量并行 | 跑大 MoE 模型 |
| `--dtype` | 权重精度 | 一般 `auto` |
| `--quantization` | 量化方式 | 见[量化详解](/01-local-llm/quantization) |
| `--generation-config vllm` | **不采用** HF 仓库里的 `generation_config.json` | 发现采样参数莫名其妙被覆盖时 |
| `--enable-request-id-headers` | 支持 `X-Request-Id` 头 | 做链路追踪 |

::: warning 看到 `Sequence group N is preempted` 就是 KV cache 不够了
vLLM 官方给的处理顺序：

1. **调高 `gpu_memory_utilization`** —— 预留更多显存给 KV cache
2. **调小 `max_num_seqs` 或 `max_num_batched_tokens`** —— 减少同时在批里的请求
3. **调高 `tensor_parallel_size`** —— 权重摊到多卡，每张卡剩下更多空间给 KV cache（但会引入同步开销）

顺序别反。第 3 条代价最大。
:::

### 工具调用：必须显式开启

::: danger 不加这两个参数，vLLM 永远不会返回 `tool_calls`
这是接 Agent 时最常见的翻车点。

```bash
vllm serve meta-llama/Llama-3.1-8B-Instruct --enable-auto-tool-choice --tool-call-parser llama3_json --chat-template examples/tool_chat_template_llama3.1_json.jinja
```

三件事缺一不可：

| 要素 | 说明 |
| --- | --- |
| `--enable-auto-tool-choice` | 打开自动工具选择 |
| `--tool-call-parser <name>` | **按模型家族选解析器**，选错等于没开 |
| `--chat-template <file>` | 部分模型需要专门的工具调用模板 |

不加的话，模型会把工具调用当普通文本吐在 `content` 里，Agent 框架拿不到 `tool_calls`，然后你会花两小时怀疑模型不会调工具。
:::

vLLM 文档里列出的解析器（按模型家族）：

| 解析器 | 适用模型家族 |
| --- | --- |
| `hermes` | Hermes 系、Qwen 系等 |
| `mistral` | Mistral 系（可能还需要 `--tokenizer_mode hf --config_format hf --load_format hf`） |
| `llama3_json` | Llama 3.x |
| `llama4_pythonic` | Llama 4 |
| `granite` / `granite4` / `granite-20b-fc` | IBM Granite 各代 |
| `deepseek_v3` / `deepseek_v31` | DeepSeek 系 |
| `internlm` / `jamba` / `xlam` | 对应家族 |
| `openai` | OpenAI 开源权重模型 |

也可以用 `--tool-parser-plugin` 注册自定义解析器。

**完整、最新的对照表以官方 [Tool Calling 文档](https://docs.vllm.ai/en/latest/features/tool_calling/)为准**——每次新模型发布这张表都会加行。

`tool_choice` 方面，vLLM 支持 `auto`、`required`、`none` 和具名函数调用；`parallel_tool_calls` 默认 `true`（设 `false` 保证最多返回一个工具调用）。**这比 Ollama 强**，Ollama 的 `/v1` 不支持 `tool_choice`。

### 传 OpenAI 规范之外的参数

vLLM 支持一些 OpenAI 没有的参数（如 `top_k`），通过 `extra_body` 传：

```python
completion = client.chat.completions.create(
    model="Qwen/Qwen3-8B",
    messages=[{"role": "user", "content": "hi"}],
    extra_body={"top_k": 50},
)
```

结构化输出也走这里：

```python
extra_body={"structured_outputs": {"choice": ["positive", "negative"]}}
```

## SGLang

定位和 vLLM 高度重合，取舍点不同。

官方列出的核心特性：RadixAttention 前缀缓存、零开销 CPU 调度器、prefill-decode 分离、投机解码、连续批处理、paged attention、张量/流水线/专家/数据并行、结构化输出、chunked prefill、量化（FP4/FP8/INT4/AWQ/GPTQ）、多 LoRA 批处理。

硬件覆盖：NVIDIA（GB200/B300/H100/A100/Spark/5090）、AMD（MI355/MI300）、Intel Xeon CPU、Google TPU、Ascend NPU。

**SGLang 的差异化优势**

- **RadixAttention 的前缀共享更激进**。系统提示词长、并发用户多的场景（典型的 Agent 服务）收益明显
- **新模型的 day-0 支持很快**。官方 README 里列了对 Kimi K3、DeepSeek-V4 等模型的零日支持记录
- **RL / 后训练生态**。被 AReaL、Miles、slime、Tunix、verl 等训练框架用作 rollout 后端

如果你只是做推理服务，vLLM 的文档和社区更厚；如果你在做强化学习后训练，SGLang 是更主流的选择。

::: warning SGLang 的具体启动参数本页未逐条核实
SGLang 的服务端参数（`python -m sglang.launch_server ...` 的完整选项）迭代很快，本页没有逐条核实。

请以 [docs.sglang.io](https://docs.sglang.io/) 的 Install / Quick Start / Backend Tutorial 为准。它同样兼容 OpenAI API，接入方式和 vLLM 一样是换 `base_url`。
:::

## vLLM vs SGLang vs Ollama

| 维度 | Ollama | vLLM | SGLang |
| --- | --- | --- | --- |
| 定位 | 单人 / 开发 | 生产推理服务 | 生产推理服务 + RL 后端 |
| 上手难度 | 低 | 中 | 中 |
| 单请求延迟 | 好 | 好 | 好 |
| **多并发吞吐** | 弱 | **强** | **强** |
| 前缀缓存 | 有 | Automatic Prefix Caching | **RadixAttention（最强）** |
| 模型格式 | GGUF | safetensors + AWQ/GPTQ/FP8 等 | 同 vLLM |
| GGUF 支持 | 原生 | 有限 | 有限 |
| 多模型共存 | ✅ 自动换 | ❌ 一进程一模型 | ❌ 一进程一模型 |
| Apple Silicon | ✅ | ❌ | ❌ |
| CPU 推理 | ✅ | 有限 | Intel Xeon |
| 工具调用 | 开箱可用，但无 `tool_choice` | **要显式配解析器**，支持 `tool_choice` | 支持 |
| 显存开销模式 | 按需 | **预分配一大块** | 预分配 |
| 适合的机器 | 任何 | ≥24GB 独显 / 多卡 | 同 vLLM |

## 什么时候该从 Ollama 迁到 vLLM

出现下面任意两条，就该考虑了：

- [ ] 同时有 **3 个以上**请求方在打同一个模型
- [ ] GPU 利用率长期低于 40%，但请求还在排队
- [ ] 有多张 24GB 以上的卡，想跑单卡装不下的模型
- [ ] 要做批量离线推理（跑几万条数据）
- [ ] Agent 框架需要 `tool_choice: "required"`

只满足一条的话，先试试调大 Ollama 的 `OLLAMA_NUM_PARALLEL`，见 [Ollama 进阶调优 · 并发](/01-local-llm/ollama-advanced#并发)。

## 部署形态

vLLM 官方提供 Docker 镜像，也支持 Kubernetes / Helm / Ray Serve 部署。生产部署的完整讨论见[模块 9](/09-production/)。

一个务实的混合拓扑：

```
             ┌──────────────────────────┐
             │   LiteLLM 网关            │
             │   一个 base_url 对外        │
             └───┬──────────┬─────────┬──┘
                 │          │         │
    高并发主力 ───┘          │         └─── 云端兜底
    vLLM (H100)             │              Claude / GPT
    大模型 · 多用户           │
                            │
              轻量任务 ──────┘
              Ollama (消费卡)
              分类 / 嵌入 / 快速响应
```

见[模块 2 · LiteLLM](/02-model-api/litellm) 和[模型路由与降级](/02-model-api/routing-fallback)。

## 常见问题

### 启动就 OOM，但 Ollama 跑同一个模型没问题

vLLM 会按 `--gpu-memory-utilization`（默认较高）**预分配**一大块显存给 KV cache 池，Ollama 是按需分配。

处理：
1. 调低 `--gpu-memory-utilization`（比如 `0.85`）
2. 调小 `--max-model-len`
3. 确认没有别的进程在占显存

### 模型的采样参数好像被改了

vLLM 默认会应用 HF 模型仓库里的 `generation_config.json`，模型作者推荐的值会覆盖默认值。

关掉：

```bash
vllm serve <model> --generation-config vllm
```

### 传了 `tools` 但返回的是一段文本，没有 `tool_calls`

99% 是没加 `--enable-auto-tool-choice --tool-call-parser <name>`。见上面[工具调用](#工具调用-必须显式开启)。

加了还不行，就是解析器选错了——去官方 Tool Calling 文档查你的模型家族对应哪个解析器。

### 关掉 chunked prefill 后启动就崩

官方说明：chunked prefill 关闭时，`max_num_batched_tokens` **必须大于** `max_model_len`，否则 vLLM 可能在启动时崩溃。

一般没必要关它，V1 引擎默认开启是有道理的。

## 接下来

- 模型格式和量化方式怎么配 → [量化详解](/01-local-llm/quantization)
- 接口差异一览 → [OpenAI 兼容层](/01-local-llm/openai-compatible)
- 压测方法 → [性能测试与调优](/01-local-llm/benchmark-tuning)
- 放到网关后面 → [模块 2 · LiteLLM](/02-model-api/litellm)
- 生产部署与监控 → [模块 9 · 生产化与运维](/09-production/)
