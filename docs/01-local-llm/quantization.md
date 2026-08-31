# 量化详解

> **最后实测**：2026-08-31 · **对应版本**：llama.cpp `b10712`（数据取自官方 `tools/quantize/README.md`）

量化是"用一点质量换一大堆显存"。这一章告诉你**换多少、值不值、怎么选**——全部基于 llama.cpp 官方发布的实测数据，不是感觉。

## 一句话结论

> **默认选 `Q4_K_M`。显存差一点选 `IQ4_XS`。显存富裕选 `Q6_K`。别碰 `Q2_K`。**

理由在下面。

## 量化在干什么

模型权重原本是 16 位浮点数（bf16/f16）。量化把它压成更少的位数：

```
bf16:  每个权重 16 bit  ──►  8B 模型 ≈ 15 GB
Q8_0:  每个权重  8 bit  ──►  8B 模型 ≈  8 GB
Q4_K_M:每个权重 ~4.9 bit ──►  8B 模型 ≈  4.6 GB
Q2_K:  每个权重 ~3.2 bit ──►  8B 模型 ≈  3.0 GB
```

**"K-quant" 不是简单地把所有权重压到同一位数。** `Q4_K_M` 里的 `K` 表示按块（block）做量化并保存缩放因子，`M` 表示混合——对模型里更敏感的张量（注意力的 V、FFN 的 down 投影等）用更高精度。这就是为什么 `Q4_K_M` 的实际 bits/weight 是 4.89 而不是 4.00。

## GGUF 各档：官方实测数据

llama.cpp 在 Llama-3-8B 上给出的困惑度（perplexity, ppl）增量——**数字越小质量越接近原模型**：

| 量化 | bits/weight | 体积 | ppl 增量 | 评价 |
| --- | --- | --- | --- | --- |
| `Q2_K` | 3.16 | 2.95 GiB | **+3.5199** | ❌ 坏了 |
| `Q2_K_S` | 2.97 | 2.78 GiB | +3.1836 | ❌ 坏了 |
| `Q3_K_S` | 3.64 | 3.41 GiB | +1.6321 | ⚠️ 明显退化 |
| `Q3_K_M` | 4.00 | 3.74 GiB | +0.6569 | ⚠️ 可感知退化 |
| `Q3_K_L` | 4.30 | 4.02 GiB | +0.5562 | ⚠️ 同上 |
| `Q4_0` | — | 4.34 GiB | +0.4685 | 旧格式，别用 |
| `Q4_K_S` | 4.67 | 4.36 GiB | +0.2689 | ✅ 可用 |
| **`Q4_K_M`** | **4.89** | **4.58 GiB** | **+0.1754** | ✅ **推荐默认** |
| `Q5_K_S` | 5.57 | 5.21 GiB | +0.1049 | ✅ 更保险 |
| `Q5_K_M` | 5.70 | 5.33 GiB | +0.0569 | ✅ 很接近原模型 |
| `Q6_K` | 6.56 | 6.14 GiB | +0.0217 | ✅ 几乎无损 |
| `Q8_0` | 8.50 | 7.95 GiB | +0.0026 | ✅ 无损，但性价比低 |
| `F16` | 16.00 | 14.96 GiB | 基准 | 原始精度 |

::: tip 从这张表能读出的三件事
1. **`Q8_0` 相对 `Q6_K` 多花 30% 显存，只换回 0.02 的 ppl**。几乎没有理由用 `Q8_0` 跑对话模型。
2. **`Q4_K_M` 到 `Q3_K_M` 是断崖**：ppl 增量从 0.175 跳到 0.657，翻了近 4 倍，而体积只省了 18%。**这条线就是"实用底线"。**
3. **`Q2_K` 的 +3.52 是灾难级的**。省 36% 显存，换来一个根本不是同一个模型的东西。
:::

## IQ 系列：更聪明的低位量化

`IQ`（importance-aware quant）用了更复杂的编码方式，在同样的 bits/weight 下质量更好。代价是**推理时解码开销略高**，某些硬件上速度会慢一点。

llama.cpp 官方在 Llama-3.1-8B 上的实测（同一台机器）：

| 量化 | bits/weight | 体积 | 预填充 t/s @512 | 生成 t/s @128 |
| --- | --- | --- | --- | --- |
| `IQ2_M` | 2.93 | 2.74 GiB | 787.68 | 74.44 |
| `IQ3_M` | 3.76 | 3.52 GiB | 768.70 | 70.15 |
| **`IQ4_XS`** | **4.46** | **4.17 GiB** | 771.80 | 77.51 |
| `IQ4_NL` | 4.68 | 4.38 GiB | 806.03 | 76.63 |
| `Q4_K_M` | 4.89 | 4.58 GiB | 821.81 | 71.93 |
| `Q6_K` | 6.56 | 6.14 GiB | 812.01 | 58.67 |
| `Q8_0` | 8.50 | 7.95 GiB | 865.09 | 50.93 |
| `F16` | 16.00 | 14.96 GiB | 923.49 | 29.17 |

::: warning 这张表推翻了一个常见误解
"量化越低越快"——**只有生成阶段是这样，预填充阶段反过来。**

看 `F16` 那一行：预填充 923 t/s（**最快**），生成 29 t/s（**最慢**）。

原因：
- **生成**是内存带宽受限的，每个 token 都要把权重读一遍，权重越小越快
- **预填充**是算力受限的，量化格式需要额外的解码步骤，反而拖慢

对 [Agent 场景](/01-local-llm/hardware#tokens-秒的现实预期)（输入几万 token、输出几十 token）来说，这意味着**低量化档带来的速度收益比你想象的小**。省显存是主要收益，提速是次要的。
:::

**`IQ4_XS` 的位置很有价值**：比 `Q4_K_M` 小 9%，生成速度还更快一点。显存卡在临界点时优先试它。

## imatrix：低成本提质量

`--imatrix`（importance matrix，重要性矩阵）是在量化前跑一遍校准数据，统计出哪些权重对输出影响大，然后在量化时给它们分配更多精度。

```bash
llama-quantize --imatrix imatrix.gguf input-model-f32.gguf output-Q4_K_M.gguf q4_k_m 8
```

| 特点 | 说明 |
| --- | --- |
| 成本 | 只在量化时多花一次计算，**推理时零开销** |
| 收益 | 位数越低收益越大。`IQ2` / `IQ3` 档基本**必须**配 imatrix 才可用 |
| 文件大小 | 不变 |

**下载模型时优先选带 imatrix 的版本**

Hugging Face 上很多量化仓库会在说明里标注"imatrix quants"或在文件名里带 `-imat`。**同样的量化档，带 imatrix 的质量更好、体积一样、速度一样。**

没有理由不选它。

还可以精确控制 imatrix 只作用于某些张量：

```bash
llama-quantize --imatrix imatrix.gguf --include-weights attn_v --include-weights ffn_down input.gguf out.gguf q4_k_m 8
```

`--include-weights` 和 `--exclude-weights` **不能混用**。

## 自己量化一个模型

两步：转 GGUF，再量化。

第一步，从 Hugging Face 仓库转成高精度 GGUF：

```bash
python convert_hf_to_gguf.py --outfile model-bf16.gguf --outtype bf16 --remote org/model-name
```

第二步，量化：

```bash
./build/bin/llama-quantize model-bf16.gguf model-Q4_K_M.gguf Q4_K_M
```

多模态模型还要单独转投影器（mmproj）：

```bash
python convert_hf_to_gguf.py --mmproj --outfile mmproj-Q8_0.gguf --outtype q8_0 --remote org/model-name
```

::: warning mmproj 不要跟着降精度
官方明确建议：多模态组件（视觉/音频编码器和投影层）通常保持 **bf16 或 q8** 高精度。

理由：它们负责把图像/音频转成给 LLM 的输入表示。这一步偏了，后面 LLM 再强也白搭。而这些组件本身很小，**用低量化省不了多少显存，质量损失却是全局的**。
:::

### 常用选项

| 选项 | 作用 |
| --- | --- |
| `--imatrix FILE` | 用重要性矩阵 |
| `--leave-output-tensor` | 输出层不量化，体积略大但质量更好 |
| `--pure` | 关闭 K-quant 混合，所有张量同一档 |
| `--output-tensor-type` / `--token-embedding-type` | 单独指定输出层 / 词嵌入层的精度 |
| `--allow-requantize` | 允许对已量化的模型再量化（**质量会严重下降，尽量避免**） |
| `--tensor-type 模式=类型` | 正则匹配张量名，逐张量指定精度 |
| `--keep-split` | 保持输入文件的分片结构 |

**不想自己编译？用 GGUF-my-repo**

官方提供了一个 Hugging Face Space：[ggml-org/gguf-my-repo](https://huggingface.co/spaces/ggml-org/gguf-my-repo)，网页上填仓库名就能生成量化版本，**每 6 小时从 llama.cpp main 分支同步一次**。

绝大部分人不需要本地跑量化流程。

## 磁盘/内存需求参考

llama.cpp 官方给的 Llama 3.1 各尺寸对照：

| 模型 | 原始大小 | Q4_K_M |
| --- | --- | --- |
| 8B | 32.1 GB | 4.9 GB |
| 70B | 280.9 GB | 43.1 GB |
| 405B | 1625.1 GB | 249.1 GB |

**转换过程需要装得下原始模型**

量化前要先有一份 bf16 的 GGUF。405B 模型意味着你要有 1.6 TB 的磁盘和足够的内存来处理它。

**这就是为什么大部分人应该直接下载别人量化好的版本。**

## GGUF 之外：AWQ / GPTQ / FP8

GGUF 是 llama.cpp 生态（Ollama / LM Studio）的格式。**vLLM / SGLang 用的是另一套。**

| 格式 | 生态 | 特点 | 什么时候用 |
| --- | --- | --- | --- |
| **GGUF** | llama.cpp / Ollama / LM Studio | 档位最多、CPU 也能跑、社区量化版本最全 | 单机、消费级硬件 |
| **AWQ** | vLLM / SGLang / HF | 4-bit，激活感知量化，推理快 | vLLM 上跑 4-bit |
| **GPTQ** | vLLM / SGLang / HF | 4-bit，出现更早，生态成熟 | 同上，看哪个版本可用 |
| **FP8** | vLLM / SGLang / TensorRT | 8-bit 浮点，**需要 Hopper(H100) 及以后的硬件原生支持** | 数据中心卡上的首选 |
| **NVFP4** | 新硬件 | NVIDIA 4-bit 浮点 | Blackwell 及以后 |
| **MXFP4 / MXFP8** | 新硬件 | 微缩放浮点格式 | 同上 |
| **MLX 4bit/8bit** | Apple MLX | Apple Silicon 专用 | Mac |

**格式选择其实是被运行时决定的**

你不需要"选一个量化格式"，你只需要：

1. 先定运行时（[Ollama](/01-local-llm/ollama) / [vLLM](/01-local-llm/vllm-sglang) / [MLX](/01-local-llm/other-runtimes#mlx-与-mlx-lm)）
2. 用那个运行时支持的格式

**Ollama 用户永远只需要关心 GGUF。** AWQ/GPTQ/FP8 是你上 vLLM 之后才需要考虑的事。

FP8 的额外说明：它需要硬件原生支持才有意义。在不支持 FP8 的卡上强行用，会走软件模拟路径，**又慢又没省到显存**。检查你的卡是否支持再决定。

## KV cache 量化：另一个维度

上面讲的都是**权重**量化。KV cache 是另一块可以单独压缩的内存，而且在长上下文场景下它可能比权重还大。

| 运行时 | 怎么设 | 可选值 |
| --- | --- | --- |
| Ollama | `OLLAMA_KV_CACHE_TYPE`（全局） | `f16` / `q8_0` / `q4_0` |
| llama.cpp | `-ctk` / `-ctv`（K 和 V 可分开设） | `f32` `f16` `bf16` `q8_0` `q4_0` `q4_1` `iq4_nl` `q5_0` `q5_1` |
| vLLM | `--kv-cache-dtype` | 见官方文档 |

**`q8_0` 是最佳性价比**：内存减半，官方描述为"极小的精度损失，通常对模型质量无可感知影响"。

::: warning 两个前提
1. **需要 Flash Attention**。Ollama 里用 `OLLAMA_FLASH_ATTENTION=1` 确保开启。
2. **GQA 分组数高的模型受影响更大**。官方点名了 Qwen2 这类模型——设完要实测，别默认没事。

细节见 [Ollama 进阶调优 · KV cache 量化](/01-local-llm/ollama-advanced#kv-cache-量化)。
:::

## tag 后缀速查

Ollama 模型库的 tag 后缀含义（以 `qwen3.6` 和 `gemma4` 当日的实际 tag 为例）：

| 后缀 | 含义 | 例子 |
| --- | --- | --- |
| `q4_K_M` / `q8_0` | GGUF 量化档 | `qwen3.6:27b-q4_K_M` |
| `bf16` | 未量化 | `qwen3.6:27b-bf16` |
| `qat` | **量化感知训练**的权重——训练时就考虑了量化，同档位质量通常优于事后量化 | `gemma4:12b-it-qat` |
| `it` | instruction-tuned，指令微调版 | `gemma4:31b-it-q4_K_M` |
| `mtp` | 带多 token 预测张量，配合[投机解码](/01-local-llm/llamacpp#投机解码)提速 | `qwen3.6:27b-mtp-q4_K_M` |
| `mlx` | Apple MLX 格式 | `gemma4:26b-mlx` |
| `nvfp4` / `mxfp8` | 新硬件的浮点量化格式 | `gemma4:31b-nvfp4` |
| `coding` | 编码方向微调 | `qwen3.6:27b-coding` |
| `a<数字>b` | **MoE 激活参数量** | `qwen3.6:35b-a3b` = 35B 总 / 3B 激活 |
| `cloud` | 云端托管，不下载到本地 | `gemma4:cloud` |

**有 `qat` 就选 `qat`**

量化感知训练是在训练阶段就模拟量化误差，让模型"学会"在低精度下工作。**同样是 Q4，QAT 版本的质量通常明显更好，体积一样。**

Google 的 Gemma 系列提供了完整的 QAT 档位（`e2b-it-qat` 到 `31b-it-qat`），这是选 Gemma 的一个实际理由。

## 决策流程

```
        算一下显存够不够（见 hardware 那一章）
                     │
      ┌──────────────┼──────────────┐
      ▼              ▼              ▼
   富裕 30%+      刚好够          差 10~20%
      │              │              │
      ▼              ▼              ▼
   Q6_K          Q4_K_M         IQ4_XS
   （几乎无损）   （默认）      （+ imatrix）
                                   │
                                差 30%+
                                   │
                                   ▼
                    换小一号模型，或用 MoE，
                    或 --n-cpu-moe，或降上下文
                    ↑
              别降到 Q3 以下去硬塞
```

::: danger 跑 Agent 时的量化底线
社区里被反复验证的经验：**量化对"格式正确性"的伤害早于对"聊天质量"的伤害**。

低量化档的模型闲聊时看起来还不错，但工具名拼错、JSON 括号不闭合的概率明显上升。因为结构化输出要求模型在特定位置精确选中特定 token，而量化恰恰模糊了这种精确性。

**做 Agent 的量化底线是 `Q4_K_M`。** 显存不够就换小模型，别降量化。
:::

## 常见问题

### Q4_K_S 和 Q4_K_M 差在哪？

`S` = small，`M` = medium。指的是"混合精度里高精度张量的比例"。

`Q4_K_M` 给注意力的 V 投影和 FFN 的 down 投影用了更高精度，所以 bits/weight 是 4.89 而不是 4.67，体积大 5%，ppl 增量从 0.269 降到 0.175。

**多 5% 体积换 35% 的质量提升，选 M。**

### 为什么同一个模型的 Q4_K_M 在不同仓库体积不一样？

可能的原因：

1. 有没有用 imatrix
2. `--leave-output-tensor` 有没有开
3. `--token-embedding-type` 设了什么
4. 词表大小差异（多语言模型的词嵌入层很大）

体积差个几百 MB 是正常的。**优先选带 imatrix 的版本。**

### 我的模型只有 AWQ 版本，能用 Ollama 跑吗？

不能直接跑。Ollama 用 GGUF。

选项：
1. 找同一个模型的 GGUF 版本（通常有）
2. 从原始权重自己转（见[自己量化一个模型](#自己量化一个模型)）
3. 换 [vLLM](/01-local-llm/vllm-sglang)，它原生支持 AWQ

### 量化会让模型变笨还是变傻？

更准确的说法是"变得不精确"。

| 影响 | 表现 |
| --- | --- |
| 轻度（Q4~Q6） | 偶尔用词略差，长文本一致性稍降 |
| 中度（Q3） | 结构化输出开始出错，长推理链容易断 |
| 重度（Q2） | 事实性错误明显增加，可能输出重复或语无伦次 |

**判断标准别用感觉，用[你自己的四关体检](/01-local-llm/model-selection#三分钟工具调用体检)。** 同一个模型的不同量化档跑一遍，通过率的差异一目了然。

## 接下来

- 算清楚自己需要哪一档 → [硬件与显存估算](/01-local-llm/hardware)
- 挑模型 → [开源模型选型](/01-local-llm/model-selection)
- 自己动手量化 → [llama.cpp 与 llama-server](/01-local-llm/llamacpp)
- KV cache 量化的完整设置 → [Ollama 进阶调优](/01-local-llm/ollama-advanced#kv-cache-量化)
- 测一下量化前后差多少 → [性能测试与调优](/01-local-llm/benchmark-tuning)
