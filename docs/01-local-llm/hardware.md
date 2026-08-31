# 硬件与显存估算

> **最后实测**：2026-08-31 · **对应版本**：Ollama `0.33.2` · llama.cpp `b10712`

这一章教你在**下载模型之前**算出它跑不跑得动。不是拍脑袋，是有公式的。

## 一句话结论

> **显存需求 ≈ 权重 + KV cache + 1～2 GB 开销。跑 Agent 时 KV cache 那一项经常比权重还大，而新手总是忘了算它。**

## 第一步：算权重

llama.cpp 官方给的实测数据（Llama 3.1 各尺寸，量化到 `Q4_K_M`）：

| 模型 | 原始大小（bf16） | Q4_K_M 后 |
| --- | --- | --- |
| 8B | 32.1 GB | 4.9 GB |
| 70B | 280.9 GB | 43.1 GB |
| 405B | 1625.1 GB | 249.1 GB |

三个数字除下来惊人地一致，于是有了这条速算公式：

```
Q4_K_M 权重(GB) ≈ 参数量(B) × 0.6
Q8_0   权重(GB) ≈ 参数量(B) × 1.0
bf16   权重(GB) ≈ 参数量(B) × 2.0
```

常用量化档的实际 bits/weight（llama.cpp 官方在 Llama-3.1-8B 上的实测）：

| 量化 | bits/weight | 8B 模型体积 | 每 1B 参数约 |
| --- | --- | --- | --- |
| `IQ2_M` | 2.93 | 2.74 GiB | 0.34 GB |
| `Q3_K_M` | 4.00 | 3.74 GiB | 0.47 GB |
| `IQ4_XS` | 4.46 | 4.17 GiB | 0.52 GB |
| **`Q4_K_M`** | **4.89** | **4.58 GiB** | **0.61 GB** |
| `Q5_K_M` | 5.70 | 5.33 GiB | 0.67 GB |
| `Q6_K` | 6.56 | 6.14 GiB | 0.77 GB |
| `Q8_0` | 8.50 | 7.95 GiB | 0.99 GB |
| `F16` | 16.00 | 14.96 GiB | 1.87 GB |

各档的质量代价见[量化详解](/01-local-llm/quantization)。**默认选 `Q4_K_M`**，这是社区的事实标准。

::: warning MoE 模型按总参数算显存，按激活参数算速度
现在满大街是 MoE（混合专家）模型，命名形如 `35b-a3b` —— **35B 总参数、3B 激活参数**。

- **显存**要按 35B 算（所有专家权重都得驻留）
- **速度**接近 3B（每个 token 只走一部分专家）

所以 MoE 是"用显存换速度"。你有 24GB 显存想要快，MoE 是好选择；你只有 8GB，MoE 帮不了你。
:::

## 第二步：算 KV cache（新手最常漏的一项）

每生成一个 token，模型都要把之前所有 token 的 Key/Value 向量存下来。这块内存随上下文长度**线性增长**。

```
KV cache 字节数 = 2 × 层数 × KV头数 × 头维度 × 上下文长度 × 每元素字节数
```

- 开头的 `2` 是 K 和 V 两份
- `每元素字节数`：`f16` = 2，`q8_0` = 1，`q4_0` = 0.5
- **KV 头数不等于注意力头数**。现代模型普遍用 GQA（分组查询注意力），KV 头数远小于注意力头数，这是 KV cache 能压下来的主要原因

具体到某个模型，层数和 KV 头数要查它的 `config.json`。但你不需要每次都算——

::: tip 更实用的做法：让运行时自己告诉你
加载模型后跑 `ollama ps`，`SIZE` 列就是实际占用（含 KV cache），`CONTEXT` 列是实际生效的上下文长度。

```bash
ollama ps
```

输出形如：

```
NAME             ID              SIZE      PROCESSOR    CONTEXT    UNTIL
gemma4:latest    c6eb396dbd59    9.6 GB    100% GPU     131072     2 minutes from now
```

把 `CONTEXT` 调一倍再看 `SIZE` 涨了多少，你就得到了这个模型每 K 上下文的真实开销。**这比查公式快，而且不会算错。**
:::

一个粗略的经验值：**主流 GQA 模型在 `f16` KV cache 下，大约每 1K 上下文吃 30～120 MB**，跨模型差异很大。跑 128K 上下文时这一项可能是 4～15 GB——和一个 8B 模型的权重一样大。

::: warning 并发会把 KV cache 乘上去
Ollama 官方明确说明：并行请求会让上下文按并发数放大。**内存需求 ≈ `OLLAMA_NUM_PARALLEL` × `OLLAMA_CONTEXT_LENGTH`**。

也就是说，你设了 64K 上下文 + 4 路并发，实际要按 256K 上下文准备显存。这是"设置没变、突然 OOM"的常见原因。
:::

## 第三步：加开销

除了权重和 KV cache，还要留：

| 项 | 大小 | 说明 |
| --- | --- | --- |
| 计算缓冲区 | 0.5～2 GB | 随 batch size / ubatch size 变化 |
| 多模态投影器（mmproj） | 0.2～2 GB | 只有视觉/音频模型需要 |
| 系统与显示 | 0.5～1.5 GB | 桌面系统本身要占显存 |

**留 2 GB 余量是最低限度。** 卡得刚刚好的配置，跑长上下文时会突然 OOM。

## 显存速查表

按 `Q4_K_M` + 常见上下文长度估算，**含开销**：

| 显存 | 舒服跑 | 勉强跑 | 上下文现实值 | 定位 |
| --- | --- | --- | --- | --- |
| **8 GB** | 3～8B | 12B（短上下文） | 8～16K | 分类、总结、格式转换 |
| **12 GB** | 8～12B | 14B | 16～32K | 上面全部 + 简单工具调用 |
| **16 GB** | 12～14B | 24B | 32K | 单步 Agent 任务 |
| **24 GB** | 24～32B | 30B MoE / 70B 低量化 | 32～64K | 大部分日常任务 + 中等 Agent |
| **32 GB** | 30～35B | 70B（IQ3/IQ4） | 64K | 接近可用的自主 Agent |
| **48 GB** | 70B | 100B+ MoE | 64～128K | 多轮 Agent 舒服跑 |
| **80 GB+ / 多卡** | 100B+ | 更大 | 128K+ | 生产级、多并发 |

**别只看"装得下"**

这张表说的是**装得下**。装得下不代表跑得快，也不代表这个模型会正确调用工具。三件事都要过，见[本模块导读](/01-local-llm/)。

## NVIDIA：各档能跑什么

Ollama 官方要求：**计算能力 5.0 以上，驱动 550 以上**；计算能力 5.0～6.2 的老卡需要驱动 570 以上。

| 显存档 | 典型消费卡 | 现实建议 |
| --- | --- | --- |
| **4 GB** | GTX 1650 / 1050 Ti 等入门卡 | **只能跑 3–4B**。7B 就装不下了。适合嵌入和分类，**别拿它跑 Agent** |
| 6 GB | GTX 1060 6G / 笔电 3050 | 7–8B 勉强，上下文要压到很小 |
| 8 GB | 中端笔电独显 | 只跑小模型。跑 Agent 会很痛苦 |
| 12 GB | 中端桌面卡 | 12～14B 起步档，够做工作流里的分类节点 |
| 16 GB | 中高端 | 甜点位的下限，24B 可以试 |
| 24 GB | 高端消费卡 / 上代旗舰 | **性价比甜点**。30B 级模型 + 32K 上下文很舒服 |
| 32 GB | RTX 5090（GDDR7，约 1.79 TB/s） | 2026 年 8 月消费级顶配，无更高档 |
| 48 GB+ | 专业卡 / 数据中心卡 | 70B 全速跑，或多并发 |

**带宽比算力更决定生成速度**

LLM 推理的解码阶段是**内存带宽受限**的，不是算力受限。粗略地说：

```
理论上限 tokens/秒 ≈ 显存带宽(GB/s) ÷ 每 token 需要读取的权重(GB)
```

一个 8B Q4 模型权重约 4.9 GB，在 1 TB/s 带宽的卡上理论上限约 200 tokens/秒，实际能到 60～70%。

所以：**同样 24GB 的两张卡，带宽高的那张生成速度明显快**。买卡时别只看显存数字。

多卡见下面的[多卡](#多卡)一节。

## Apple Silicon：统一内存分档

Apple 的统一内存 CPU/GPU 共享，好处是"显存"能到 64GB、128GB 这种消费级独显给不了的量，代价是带宽比高端独显低，**长上下文的预填充（prompt processing）明显慢**。

| 统一内存 | 大致能跑 | 体验 |
| --- | --- | --- |
| 16 GB | 8B Q4，短上下文 | 能用，但同时开别的应用会紧张 |
| 24 GB | 12～14B Q4 | 日常任务够用 |
| 32 GB | 24～32B Q4 | 甜点档 |
| 64 GB | 70B Q4 / 大 MoE | 舒服 |
| 128 GB+ | 100B+ 量化 | 单机能跑的上限很高 |

**默认情况下 macOS 只允许 GPU 用掉约 75% 的内存**，剩下留给系统。想调高：

```bash
sudo sysctl iogpu.wired_limit_mb=49152
```

::: warning 这条命令有三个坑
1. **单位是 MB**。上面这条是给 GPU 分 48 GB（48 × 1024）。
2. **重启后失效**，要持久化需写进 `/etc/sysctl.conf`。
3. **至少给系统留 8～16 GB**，否则整机卡死。这是未文档化的调优项，Apple 不保证行为。

键名在 macOS Sonoma(14.x) 及以后是 `iogpu.wired_limit_mb`；更老的系统是 `debug.iogpu.wired_limit`。
:::

Apple Silicon 上除了 Ollama/llama.cpp（走 Metal），还可以用 **MLX** 后端，通常更快，见[其他运行时横评](/01-local-llm/other-runtimes#mlx-与-mlx-lm)和 [LM Studio](/01-local-llm/lmstudio)。

## AMD ROCm 现状

比两年前好很多，但仍然是"能用，别指望零折腾"。

**Ollama 0.33.2 的官方支持情况**：

| 平台 | 要求 | 支持范围 |
| --- | --- | --- |
| Linux | ROCm v7 驱动 | RX 9070 系 / 7900 系 / 7000 系 / 6000 系部分、Radeon AI PRO R9700、PRO W7000 系、Ryzen AI Max+ 395 等、Instinct MI100～MI350X |
| Windows | ROCm v7 / HIP7 驱动栈 | 明显更窄：RX 7900 XTX/XT/GRE、7800 XT、7700 XT、7600 XT/7600、PRO W7000 系 |

**卡不在支持列表里？** 官方给了一条后路：用 `HSA_OVERRIDE_GFX_VERSION` 伪装成一个相近的、被支持的 gfx 目标。例如 RX 5400 是 `gfx1034`，ROCm 不支持，最接近的是 `gfx1030`：

```bash
HSA_OVERRIDE_GFX_VERSION=10.3.0 ollama serve
```

**还有第二条路：Vulkan。** Ollama 现在在 Windows/Linux 上默认启用 Vulkan 后端，覆盖 ROCm 之外的一批 AMD 和 Intel GPU。

**Vulkan 下 Ollama 可能看不准可用显存**

官方说明：Vulkan 需要额外的 capability 或 root 权限才能读到准确的可用显存数据。读不到时 Ollama 只能按模型的估算大小做调度决策，容易分配失当。

Linux 上授权的方式：

```bash
sudo setcap cap_perfmon+ep /usr/local/bin/ollama
```

指定用哪块 Vulkan GPU 用 `GGML_VK_VISIBLE_DEVICES`；彻底关掉 Vulkan 用 `OLLAMA_VULKAN=0`。核显/独显混合的机器上，如果核显不稳定，把 `GGML_VK_VISIBLE_DEVICES` 指到独显的序号。

## CPU-only：什么时候真的可行

不是不能跑，是要接受现实：

| 模型规模 | CPU 上的体感 | 用途 |
| --- | --- | --- |
| 0.5～3B | 每秒十几到几十 token，可用 | 分类、打标签、简单抽取 |
| 7～8B | 每秒几个 token | 能跑，但交互体验差；批处理可接受 |
| 14B+ | 每秒 1～2 token 或更慢 | 基本不可用 |

CPU 推理是**内存带宽 + 核心数**双重受限。双通道 DDR5 台式机大约 60～100 GB/s，比入门独显还低一个量级。

**MoE 模型 + CPU offload 是个例外**

llama.cpp 提供了 `--cpu-moe` / `--n-cpu-moe N`，把 MoE 的专家权重放 CPU、其余层放 GPU。

因为每次推理只激活一小部分专家，这种切法的性能损失远小于"按层平均切"。**显存装不下一个大 MoE 时，先试这个，再考虑降量化档。**

```bash
llama-server -m model.gguf --n-cpu-moe 20
```

## 多卡

| 场景 | Ollama | llama.cpp | vLLM / SGLang |
| --- | --- | --- | --- |
| 模型能塞进单卡 | 自动选一张卡装满，**不跨卡**（减少 PCIe 传输，最快） | `-sm none -mg <索引>` | `--tensor-parallel-size 1` |
| 模型装不下 | 自动摊到所有可用 GPU | `-sm layer`（默认，流水线）/ `-sm row`（并行） | `--tensor-parallel-size N` |
| 想指定用哪几张 | `CUDA_VISIBLE_DEVICES=0,1` | `-dev` / `--device` | `CUDA_VISIBLE_DEVICES` |
| 不均等显存 | 不可控 | `-ts 3,1`（按比例分配） | 建议同型号卡 |

**多卡不等于线性加速**

- **Ollama / llama.cpp 默认的 layer split 是流水线式的**：同一时刻只有一张卡在算，另一张在等。多卡在这里主要解决"装得下"，不解决"跑得快"。
- **真正的并行提速要靠张量并行**（vLLM 的 `--tensor-parallel-size`，llama.cpp 的 `-sm row`），但它对卡间互联带宽敏感——没有 NVLink 的消费级 PCIe 插槽上，收益可能被通信开销吃掉。
- **两张 24GB ≠ 一张 48GB**。跨卡的 KV cache 和权重切分都有额外开销。

## tokens/秒的现实预期

不给具体数字（跟卡型、模型、上下文长度强相关），给判断标准：

| 生成速度 | 体感 | 适合 |
| --- | --- | --- |
| < 5 tok/s | 每个字都在等 | 只能跑离线批处理 |
| 5～15 tok/s | 比人打字慢一点 | 可以忍受的非交互任务 |
| 15～30 tok/s | 接近正常阅读速度 | 交互式聊天可用 |
| 30～60 tok/s | 流畅 | **Agent 的舒适区** |
| 60+ tok/s | 刷屏 | 多并发有余量 |

::: tip Agent 场景要额外关注的是首 token 延迟，不是生成速度
Agent 一轮循环 = 发一大坨上下文（几千到几万 token）→ 模型读完 → 吐出一个几十 token 的工具调用。

**大部分时间花在"读"上，不是"写"上。** 这个阶段叫预填充（prompt processing / prefill），衡量指标是 TTFT（首 token 延迟）。

一个 20 轮的 Agent 任务，如果每轮 TTFT 是 8 秒，光等待就是 160 秒。怎么测、怎么优化见[性能测试与调优](/01-local-llm/benchmark-tuning)。

**降低 TTFT 最有效的手段是前缀缓存**（llama.cpp 的 `--cache-prompt` 默认开启，vLLM 的 automatic prefix caching），它让相同的前缀不必重复计算。
:::

## 一张决策图

```
                    你的机器有什么？
                          │
     ┌────────────────────┼────────────────────┐
     ▼                    ▼                    ▼
 NVIDIA 独显          Apple Silicon        AMD / Intel / 无显卡
     │                    │                    │
     ▼                    ▼                    ▼
 显存 ≥ 24GB?        内存 ≥ 32GB?         ROCm 支持列表里?
  │        │          │        │           │         │
 是       否         是       否          是        否
  │        │          │        │           │         │
  ▼        ▼          ▼        ▼           ▼         ▼
30B 级   8~14B     24~32B    8~14B      同 NVIDIA   试 Vulkan
+ 64K    + 32K     用 MLX    + 32K       降一档      或只跑 3B
上下文   上下文     更快      上下文                  或转云端
  │                                                    │
  └────────────► 能跑 Agent ◄──────────────────┘（跑不动）
```

## 常见问题

### 模型加载后 `ollama ps` 显示 `48%/52% CPU/GPU`，怎么办？

说明显存不够，一半层被卸载到了 CPU，速度会断崖式下降。

按优先级尝试：
1. **调小上下文长度**（`OLLAMA_CONTEXT_LENGTH`）——通常这一项省得最多
2. **开 KV cache 量化**（`OLLAMA_KV_CACHE_TYPE=q8_0`），见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#kv-cache-量化)
3. **换低一档量化**（`Q4_K_M` → `IQ4_XS`）
4. **换小一号模型**
5. MoE 模型：用 llama.cpp 的 `--n-cpu-moe`

别接受 CPU/GPU 混合——那通常比"换个小模型全 GPU 跑"慢得多。

### 显存明明够，为什么还是 OOM？

按概率排查：

| 原因 | 检查方法 |
| --- | --- |
| 并发放大了 KV cache | `OLLAMA_NUM_PARALLEL` 是多少？内存 ≈ 它 × 上下文长度 |
| 同时加载了多个模型 | `ollama ps` 看还有谁驻留；`OLLAMA_MAX_LOADED_MODELS` 默认是 3×GPU 数 |
| 桌面环境在吃显存 | `nvidia-smi` 看基线占用 |
| 上下文默认值变了 | Ollama 会按显存自动选默认上下文，换卡/升级后可能变 |

### 该买显存大的还是带宽高的？

**先满足显存，再看带宽。** 装不下就完全跑不了；装得下但慢，还能通过降上下文、换量化档改善。

不过一旦显存够用了，带宽就是决定生成速度的主要因素——同显存的两张卡，别只看数字一样就当等价。

## 接下来

- 硬件盘清楚了 → [Ollama 完全指南](/01-local-llm/ollama)，开始装
- 想先知道自己该跑哪个模型 → [开源模型选型](/01-local-llm/model-selection)
- 显存卡在边缘、想榨一榨 → [量化详解](/01-local-llm/quantization)
- 已经跑起来但觉得慢 → [性能测试与调优](/01-local-llm/benchmark-tuning)
- 硬件实在不够 → [模块 2 · 云端模型与网关](/02-model-api/)
