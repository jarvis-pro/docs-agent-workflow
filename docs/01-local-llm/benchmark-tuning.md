# 性能测试与调优

> **最后实测**：2026-08-31 · **对应版本**：llama.cpp `b10712`（`llama-bench`）· Ollama `0.33.2`

"我觉得有点慢"不是一个可以优化的问题。这一章教你**把感觉变成数字**，然后定位到具体瓶颈。

## 先搞清楚要量什么

一次 LLM 调用分两个阶段，**它们的性能特征完全不同**：

```
   发送请求
      │
      ▼
 ┌─────────────────────────┐
 │  ① 预填充（prefill）      │  处理输入的全部 token
 │  算力受限                 │  几千~几万 token 一次性算完
 │  批量并行                 │  → 决定「首 token 延迟」
 └───────────┬─────────────┘
             │  第一个 token 出来
             ▼
 ┌─────────────────────────┐
 │  ② 解码（decode）         │  一次生成一个 token
 │  内存带宽受限             │  每个 token 都要读一遍权重
 │  串行                     │  → 决定「生成速度」
 └─────────────────────────┘
```

| 指标 | 全称 | 衡量什么 | 谁最在意 |
| --- | --- | --- | --- |
| **TTFT** | Time To First Token | 从发出请求到第一个 token 返回 | **Agent**、交互式聊天 |
| **TPS / tok/s** | Tokens Per Second | 生成阶段的吞吐 | 长文本生成 |
| **PP** | Prompt Processing | 预填充速度（token/s） | 长上下文场景 |
| **端到端延迟** | — | 完整一次请求的总时间 | 用户体验 |
| **吞吐** | Throughput | 单位时间处理的总请求/token 数 | 多并发服务 |

::: danger Agent 场景要盯 TTFT，不是 tok/s
一个 Agent 循环：发几万 token 的上下文 → 模型读完 → 吐出几十个 token 的工具调用。

**时间几乎全花在"读"上。** 一个 20 轮的任务，每轮 TTFT 8 秒，光等待就是 160 秒——而生成速度是 30 还是 60 tok/s，差别只有几秒。

新手最常见的优化错误：拼命优化生成速度（降量化档），却没动 TTFT（前缀缓存、batch size）。
:::

## 最省事的方法：读 Ollama 的响应字段

Ollama 每次非流式响应（或流式的最后一个对象）都带完整的计时数据，**单位全是纳秒**：

| 字段 | 含义 |
| --- | --- |
| `load_duration` | 加载模型耗时（已在内存时接近 0） |
| `prompt_eval_count` | 输入 token 数 |
| `prompt_eval_duration` | **预填充耗时** → 算 TTFT 和 PP |
| `eval_count` | 输出 token 数 |
| `eval_duration` | **生成耗时** → 算 tok/s |
| `total_duration` | 总耗时 |

官方给的生成速度公式：

```
tokens/秒 = eval_count / eval_duration × 10^9
```

一条命令拿到全部数据：

```bash
curl -s http://localhost:11434/api/generate -d '{"model":"qwen3.6","prompt":"用三句话解释 RAG","stream":false}' | python3 -m json.tool
```

**把它包成一个小脚本**

```bash
curl -s http://localhost:11434/api/generate -d '{"model":"qwen3.6","prompt":"hello","stream":false}' | python3 -c "import sys,json; d=json.load(sys.stdin); print(f\"PP {d['prompt_eval_count']/d['prompt_eval_duration']*1e9:.1f} t/s | TG {d['eval_count']/d['eval_duration']*1e9:.1f} t/s | TTFT {d['prompt_eval_duration']/1e9:.2f}s\")"
```

**每次改配置就跑一遍，把数字记下来。** 有了对照，你才知道哪个改动真的有效。

LM Studio 更省事：REST API `v0` 直接返回 tokens/秒和 TTFT，对话界面也会显示。

## 正经基准测试：`llama-bench`

llama.cpp 自带的基准工具，**输出可以直接贴进表格**。

```bash
llama-bench -m ./model.gguf
```

默认跑 `-p 512`（预填充 512 token）和 `-n 128`（生成 128 token），重复 5 次取平均。

### 关键参数

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `-m, --model` | — | 模型文件 |
| `-hf, --hf-repo` | — | 直接从 Hugging Face 拉，如 `ggml-org/GLM-4.7-Flash-GGUF:Q4_K_M` |
| `-p, --n-prompt` | 512 | 预填充 token 数 |
| `-n, --n-gen` | 128 | 生成 token 数 |
| `-pg <pp,tg>` | — | 同时测预填充和生成 |
| **`-d, --n-depth`** | 0 | **在多深的上下文位置测**——测"上下文越长越慢"的关键参数 |
| `-b` / `-ub` | 2048 / 512 | 逻辑 / 物理批大小 |
| `-ctk` / `-ctv` | f16 | KV cache 精度 |
| `-ngl` | -1 | GPU 层数 |
| `-ncmoe` | 0 | MoE 专家放 CPU 的层数 |
| `-fa` | auto | Flash Attention |
| `-t, --threads` | 系统相关 | CPU 线程数 |
| `-r, --repetitions` | 5 | 重复次数 |
| `-o, --output` | md | 输出格式：`csv` / `json` / `jsonl` / `md` / `sql` |
| `--progress` | — | 显示进度 |
| `--list-devices` | — | 列出可用设备 |

**一个参数可以给多个值，会跑笛卡尔积**

```bash
llama-bench -m ./model.gguf -ngl 20,30,40 -c 4096,16384
```

一次跑完 3×2 = 6 种组合，输出一张对照表。**这是找最优 `-ngl` 的正确方法**，比一次改一个值试快得多。

### 测上下文长度对速度的影响

这是最有价值的一组测试，因为它直接对应 Agent 的真实负载：

```bash
llama-bench -m ./model.gguf -p 512 -n 128 -d 0,4096,16384,32768,65536
```

`-d` 让 benchmark 在指定的上下文深度上测量。你会看到：

- **生成速度随深度下降**（KV cache 越大，每个 token 要读的东西越多）
- **预填充速度也会变化**

::: warning 大多数人报的"tok/s"是零上下文时的数字
论坛上的 benchmark 基本都是空上下文跑出来的。你的 Agent 跑在 40K 上下文里，速度可能只有那个数字的一半甚至更少。

**用 `-d` 在你的真实上下文深度上测。** 这才是有意义的数字。
:::

### 输出成 CSV 存档

```bash
llama-bench -m ./model.gguf -d 0,16384,65536 -o csv
```

存下来，改配置后再跑一次，diff 两个文件。

## 批处理

### 什么是 batch / ubatch

| 参数 | 含义 | 影响 |
| --- | --- | --- |
| `-b, --batch-size`（默认 2048） | **逻辑**最大批大小：一次调度里最多处理多少 token | 调度粒度 |
| `-ub, --ubatch-size`（默认 512） | **物理**最大批大小：一次实际送进 GPU 的 token 数 | 显存占用与并行度 |

**长上下文时调大 `-ub` 通常能提升预填充速度**

预填充是算力受限的，更大的物理批能让 GPU 更饱和。代价是计算缓冲区占更多显存。

试法：

```bash
llama-bench -m ./model.gguf -p 8192 -ub 256,512,1024,2048
```

找到不 OOM 的最大值。**这是降低 Agent TTFT 最直接的一招。**

### 多请求并发的批处理

单请求调 `-b`/`-ub` 是"把一个请求切得更好"；多请求的并发批处理是另一回事：

| 运行时 | 机制 | 怎么开 |
| --- | --- | --- |
| Ollama | 并行槽位 | `OLLAMA_NUM_PARALLEL` |
| llama.cpp | 连续批处理 | `-cb`（默认开）+ `-np` 设槽位数 |
| vLLM | **连续批处理 + PagedAttention** | 默认，调 `--max-num-seqs` / `--max-num-batched-tokens` |

::: warning 并发不是免费的
Ollama 官方明确说明：内存需求按 `OLLAMA_NUM_PARALLEL` × `OLLAMA_CONTEXT_LENGTH` 缩放。

开 4 路并发 = 显存需求乘 4。开之前先算，见[硬件与显存估算](/01-local-llm/hardware)。

真的需要高并发的话，Ollama 不是合适的工具，用 [vLLM](/01-local-llm/vllm-sglang)。
:::

## 前缀缓存：Agent 场景的最大杠杆

Agent 的每一轮都会重发几乎相同的前缀（系统提示词 + 工具定义 + 之前的对话）。**如果每轮都重新计算这些，纯属浪费。**

| 运行时 | 机制 | 状态 |
| --- | --- | --- |
| llama.cpp | `--cache-prompt` | **默认开启** |
| llama.cpp | `--cache-reuse N` | 通过 KV shifting 复用缓存块的最小尺寸，默认 0（关） |
| llama.cpp | `-cram, --cache-ram N` | 缓存上限，默认 8192 MiB；`-1` 无限，`0` 禁用 |
| llama.cpp | `-sps, --slot-prompt-similarity` | 请求提示词要和槽位匹配到什么程度才复用，默认 0.10 |
| vLLM | Automatic Prefix Caching | — |
| SGLang | **RadixAttention** | 前缀共享做得最彻底 |

::: tip 怎么验证前缀缓存真的生效了
连续发两次**前缀相同**的请求，比较 `prompt_eval_duration`（Ollama）或 TTFT。

第二次应该明显更快。如果一样，说明缓存没命中——可能是：

1. 前缀里有变化的内容（时间戳、随机 ID、变动的用户名）
2. 消息顺序不稳定
3. 缓存容量不够，被挤掉了

**把易变内容挪到提示词末尾**，是提升缓存命中率最有效的手段。原理和云端的 prompt caching 一样，见[模块 2 · 成本、限流与缓存](/02-model-api/cost-control)。
:::

## 瓶颈定位

按这个顺序查，**从最常见的开始**：

### 第 1 步：模型真的全在 GPU 上吗

```bash
ollama ps
```

看 `PROCESSOR` 列：

| 显示 | 判断 |
| --- | --- |
| `100% GPU` | ✅ 继续下一步 |
| `48%/52% CPU/GPU` | ❌ **就是这个问题**，部分卸载到 CPU，速度会掉 5～10 倍 |
| `100% CPU` | ❌ 完全没用 GPU |

出现 CPU 卸载时的处理顺序：

1. 调小上下文长度（省得最多）
2. 开 KV cache 量化（`OLLAMA_KV_CACHE_TYPE=q8_0`）
3. 降一档量化（`Q4_K_M` → `IQ4_XS`）
4. MoE 模型用 llama.cpp 的 `--n-cpu-moe`
5. 换小一号模型

### 第 2 步：是预填充慢还是生成慢

```bash
curl -s http://localhost:11434/api/generate -d '{"model":"你的模型","prompt":"...","stream":false}' | python3 -m json.tool
```

比较 `prompt_eval_duration` 和 `eval_duration`：

| 情况 | 瓶颈 | 优化方向 |
| --- | --- | --- |
| 预填充占大头 | **TTFT 问题** | 前缀缓存、调大 `-ub`、缩短提示词、[上下文工程](/03-prompting/context-engineering) |
| 生成占大头 | **带宽/模型问题** | 降量化档、换小模型、投机解码 |
| `load_duration` 很大 | **模型反复加载** | 调 `keep_alive`，见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#keep-alive-模型驻留) |

### 第 3 步：上下文长度是不是过头了

```bash
llama-bench -m ./model.gguf -d 0,16384,65536,131072
```

如果 65536 到 131072 之间速度掉了一半，而你的任务其实只需要 40K，**把上下文降下来**。

上下文不是越大越好，见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#上下文越长越好吗)。

### 第 4 步：并发设置对不对

| 症状 | 检查 |
| --- | --- |
| 请求排队但 GPU 利用率低 | `OLLAMA_NUM_PARALLEL` 太小 |
| 开了并发反而更慢 / OOM | 显存被并发放大了，调回去 |
| 多个模型抢显存 | `ollama ps` 看谁在驻留，`OLLAMA_MAX_LOADED_MODELS` 调小 |

### 第 5 步：硬件层面

```bash
nvidia-smi
```

| 观察 | 含义 |
| --- | --- |
| GPU 利用率长期 < 40%，但请求在排队 | 调度问题，考虑上 [vLLM](/01-local-llm/vllm-sglang) |
| 显存用满但利用率低 | KV cache 占太多，降上下文或量化 KV |
| 功耗/频率被限制 | 散热或电源问题 |

Apple Silicon 用"活动监视器"看 GPU 历史，或 `powermetrics`。

## 优化手段速查

| 手段 | 主要改善 | 代价 | 难度 |
| --- | --- | --- | --- |
| **确保 100% GPU** | 两者 | 可能要降配置 | ⭐ |
| **前缀缓存命中** | TTFT | 提示词结构要稳定 | ⭐ |
| **`keep_alive` 常驻** | 加载时间 | 显存一直占着 | ⭐ |
| **KV cache 量化 `q8_0`** | 省显存 → 间接提速 | 极小的质量损失 | ⭐ |
| **调大 `-ub`** | 预填充 | 显存 | ⭐⭐ |
| **降量化档** | 生成速度 + 显存 | **质量**，见[量化详解](/01-local-llm/quantization) | ⭐⭐ |
| **换 MoE 模型** | 生成速度 | 需要更多显存装总参数 | ⭐⭐ |
| **缩短系统提示词** | TTFT | 要重新调提示词 | ⭐⭐ |
| **投机解码** | 生成速度 | 要额外的草稿模型 + 显存 | ⭐⭐⭐ |
| **换 vLLM** | **并发吞吐** | 部署复杂度 | ⭐⭐⭐ |
| **换硬件** | 全部 | 钱 | ⭐ |

**顺序很重要**

按上面表格从上往下试。**前四项几乎没有代价，而且经常就够了。**

新手最常见的错误是一上来就降量化档——那是有质量代价的，而且往往解决错了问题（降量化改善的是生成速度，但你的瓶颈可能在 TTFT）。

## 建立你自己的基线

::: tip 这一节的价值超过前面所有内容
在改任何配置之前，**先记录当前状态**：

| 记什么 | 怎么拿 |
| --- | --- |
| 模型名 + 量化档 | `ollama ls` |
| 实际上下文长度 | `ollama ps` 的 `CONTEXT` 列 |
| PP / TG 速度（0 深度） | `llama-bench` 或 Ollama 响应字段 |
| PP / TG 速度（你的真实上下文深度） | `llama-bench -d <深度>` |
| 真实任务的端到端时间 | 跑 5 次取中位数 |

存成一个 CSV 或者笔记。每次改配置后跑一遍，对比。

**没有基线的优化都是玄学。** 你会遇到"改了之后感觉快了"，但实际上是因为模型刚好在内存里没重新加载。
:::

## 常见问题

### 第一次请求特别慢，之后就正常了

模型加载（`load_duration`）。默认 5 分钟不用就卸载。

解法：`keep_alive` 设长或设 `-1`，并在服务启动后预热：

```bash
curl http://localhost:11434/api/generate -d '{"model":"你的模型","keep_alive":-1}'
```

### 同一个模型，别人报的速度是我的三倍

按概率排查：

1. **测试条件不同**。别人是空上下文，你在 40K 上下文里
2. **量化档不同**
3. **硬件带宽不同**（同显存不同带宽差很多，见[硬件那一章](/01-local-llm/hardware#nvidia-各档能跑什么)）
4. **有 CPU 卸载**。`ollama ps` 确认
5. **KV cache 精度不同**

用 `llama-bench` 在相同条件下测，才有可比性。

### 生成速度还行，但 Agent 一轮要等很久

TTFT 问题。见上面第 2 步。

Agent 场景的常见解法：
1. **确认前缀缓存生效**（把易变内容挪到末尾）
2. **压缩系统提示词和工具定义**——工具描述往往写得太啰嗦，见[模块 3 · 工具调用原理](/03-prompting/tool-calling)
3. **减少一次给的工具数量**，只给当前阶段需要的
4. 调大 `-ub`

### 显存还有剩余，但速度上不去

生成阶段是内存**带宽**受限的，不是容量受限。显存有剩余不代表还能更快。

剩余显存的正确用法：
- 调大上下文（提升能力，不提升速度）
- 加载草稿模型做投机解码（提升速度）
- 提高并发（提升总吞吐，不提升单请求速度）

## 接下来

- 数字不理想，重新评估硬件 → [硬件与显存估算](/01-local-llm/hardware)
- 换量化档 → [量化详解](/01-local-llm/quantization)
- 更细的参数控制 → [llama.cpp 与 llama-server](/01-local-llm/llamacpp)
- 需要高并发 → [vLLM / SGLang](/01-local-llm/vllm-sglang)
- 从提示词侧降 TTFT → [模块 3 · 上下文工程](/03-prompting/context-engineering)
- 生产环境的监控 → [模块 9 · 生产化与运维](/09-production/)
