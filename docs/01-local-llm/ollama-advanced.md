# Ollama 进阶调优

> **最后实测**：2026-08-31 · **对应版本**：Ollama `0.33.2`

上一章让你把模型跑起来了。这一章解决"跑起来了但不好用"——**尤其是 Agent 跑几轮就失忆的问题，90% 出在这一章的第一节。**

## 上下文长度：新手第一大坑

### 症状

你接了一个 Agent，前两轮很正常，第三、四轮开始：

- 模型重复调用刚调过的工具
- 忘了用户最初的要求
- 引用了不存在的中间结果
- 输出突然变得语无伦次

你以为是模型太笨，换了个更大的模型，**问题一模一样**。

### 原因

Ollama 的默认上下文长度不是固定值，**它按你的显存自动决定**：

| 显存 | 默认上下文 |
| --- | --- |
| < 24 GiB | **4K** |
| 24 ～ 48 GiB | 32K |
| ≥ 48 GiB | 256K |

大部分人的机器落在第一档。**4K token 是什么概念？**

```
系统提示词                        ~500 token
5 个工具的 JSON Schema 定义        ~1500 token
用户请求                          ~100 token
────────────────────────────────────────────
剩给对话历史                       ~1900 token
```

一轮"调用工具 → 返回结果"大概吃掉 300～800 token（工具返回的文件内容、搜索结果往往更长）。**三轮就满了**。满了之后旧消息被截断——模型是真的"看不见"自己刚才干了什么。

::: danger 官方给了明确建议，但默认值不是这个
Ollama 官方文档原话：需要大上下文的任务（网页搜索、Agent、编码工具）**应该至少设到 64000 tokens**。

而默认值在多数机器上是 4000。**这个差距要你自己去填。**
:::

### 三种设置方式

**方式一：改服务级默认值（推荐，一次搞定）**

```bash
OLLAMA_CONTEXT_LENGTH=65536 ollama serve
```

作为常驻服务时，按下面[环境变量怎么设](#环境变量怎么设)一节写进 systemd / launchctl。

**方式二：交互模式里临时改**，在 `ollama run` 的提示符下输入 `/set parameter num_ctx 65536`。

**方式三：API 请求里传**

```bash
curl http://localhost:11434/api/generate -d '{"model":"qwen3.6","prompt":"你好","options":{"num_ctx":65536}}'
```

### 走 `/v1` 时怎么办

OpenAI 的 API 规范里根本没有"上下文长度"这个参数，所以 `/v1/chat/completions` 传不了 `num_ctx`。官方给的解法：**做一个预设好上下文长度的模型副本**。

新建一个 `Modelfile`：

```
FROM qwen3.6:27b
PARAMETER num_ctx 65536
```

```bash
ollama create qwen3.6-64k -f ./Modelfile
```

之后 API 里 `"model": "qwen3.6-64k"` 就是 64K 上下文了。

**给 Agent 专门做一个模型副本，是本地部署的最佳实践**

不只是上下文。你还可以在同一个 Modelfile 里固定住 `temperature`、`top_p`、系统提示词。

**好处**：Agent 侧的配置只需要一个模型名，所有推理参数收在一个地方，换模型不用改 Agent 代码。

### 怎么确认真的生效了

```bash
ollama ps
```

看 `CONTEXT` 列。这是**实际生效的值**，不是你以为的值。

```
NAME                ID              SIZE      PROCESSOR    CONTEXT    UNTIL
qwen3.6-64k:latest  9d5803d493a9    22 GB     100% GPU     65536      5 minutes from now
```

::: warning 官方文档自己不一致，以 `ollama ps` 为准
截至 2026-08-31，Ollama 官方三处文档给了三个不同的默认值：

| 文档页 | 说法 |
| --- | --- |
| Context length | 按显存分档：4K / 32K / 256K |
| FAQ | "默认 4096" |
| Modelfile Reference | `num_ctx` 默认 2048 |

**别猜。加载模型后跑 `ollama ps` 看 `CONTEXT` 列。** 这是唯一可靠的答案。
:::

### 上下文越长越好吗

不是。代价有三个：

| 代价 | 说明 |
| --- | --- |
| **显存** | KV cache 随上下文线性增长，可能挤掉模型本身导致卸载到 CPU |
| **速度** | 预填充要处理更多 token，首 token 延迟上升 |
| **注意力稀释** | 上下文塞太满，模型对中间部分的注意力会下降（"lost in the middle"） |

**实用建议**：从 32K 起步，跑 Agent 用 64K，除非任务真的需要否则别上 128K+。上下文管理策略见[模块 3 · 上下文工程](/03-prompting/context-engineering)。

## Modelfile

Modelfile 是 Ollama 的"模型配置文件"，语法类似 Dockerfile。

### 指令全表

| 指令 | 作用 |
| --- | --- |
| `FROM`（必填） | 基础模型：库里的模型名 / Safetensors 目录 / 本地 `.gguf` 文件 |
| `PARAMETER` | 推理参数 |
| `TEMPLATE` | 完整提示词模板（Go template 语法） |
| `SYSTEM` | 系统提示词 |
| `ADAPTER` | 挂 (Q)LoRA 适配器 |
| `LICENSE` | 许可证文本 |
| `MESSAGE` | 预置对话历史（few-shot 示例） |
| `REQUIRES` | 要求的最低 Ollama 版本，如 `REQUIRES 0.14.0` |

指令**大小写不敏感**，顺序任意（惯例上 `FROM` 放第一行）。

### PARAMETER 全表

| 参数 | 默认值 | 说明 |
| --- | --- | --- |
| `num_ctx` | 见上文 | **上下文窗口大小** |
| `temperature` | 0.8 | 越高越发散 |
| `top_k` | 40 | 候选 token 数上限 |
| `top_p` | 0.9 | 核采样 |
| `min_p` | 0.0 | 相对最高概率的最低门槛，`top_p` 的替代品 |
| `seed` | 0 | 固定随机种子，复现结果 |
| `num_predict` | -1 | 最多生成多少 token，-1 = 不限 |
| `repeat_last_n` | 64 | 往回看多少 token 判断重复 |
| `repeat_penalty` | 1.0（关） | 重复惩罚强度 |
| `stop` | — | 停止序列，可写多条 |
| `draft_num_predict` | 见说明 | 投机解码每步草稿 token 数。独立草稿模型默认 4；内嵌 MTP 张量必须显式设置；设 0 关闭 |

**低温度是跑 Agent 的关键**。Agent 需要的是稳定的结构化输出（工具名、JSON 参数），不是创意。默认的 0.8 太高，会让模型把工具名写错——调到 `0.2` 左右。

### 一个完整例子

```
FROM qwen3.6:27b
PARAMETER num_ctx 65536
PARAMETER temperature 0.2
PARAMETER top_p 0.9
PARAMETER repeat_penalty 1.05
SYSTEM """你是一个严谨的运维助手。所有操作必须通过工具完成，不要凭记忆回答。
不确定时先调用工具查证。"""
```

```bash
ollama create ops-agent -f ./Modelfile
```

### 从 GGUF 文件导入

从 Hugging Face 下了一个 GGUF，Modelfile 里 `FROM ./Qwen3.6-27B-Q4_K_M.gguf` 写绝对路径或相对 Modelfile 的路径，再 `ollama create` 即可。也支持 `FROM <Safetensors 目录>`。

### 看现有模型的配置

改之前先看官方是怎么配的：

```bash
ollama show --modelfile qwen3.6:27b
```

输出里会有完整的 `TEMPLATE`、`PARAMETER stop`、系统提示词。**基于它改，别从零写模板**——聊天模板写错会导致模型输出乱七八糟。

::: warning TEMPLATE 里的 Go 模板变量
`TEMPLATE` 用 Go template 语法，变量是 `.System` / `.Prompt` / `.Response`（在模板里写成双大括号包裹的形式）。语法跟模型强相关，**除非你确切知道这个模型的对话格式，否则别动它**——直接从 `ollama show --modelfile` 的输出里复制。
:::

## 并发

Ollama 支持两个层次的并发：**同时加载多个模型**，以及**单个模型并行处理多个请求**。

| 环境变量 | 默认值 | 作用 |
| --- | --- | --- |
| `OLLAMA_MAX_LOADED_MODELS` | GPU 数 × 3（纯 CPU 时为 3） | 同时驻留内存的模型数上限 |
| `OLLAMA_NUM_PARALLEL` | 1 | 单个模型并行处理的请求数 |
| `OLLAMA_MAX_QUEUE` | 512 | 排队上限，超了返回 503 |

::: danger 并发会成倍放大显存需求
官方原文：所需内存按 `OLLAMA_NUM_PARALLEL` × `OLLAMA_CONTEXT_LENGTH` 缩放。

举例：2K 上下文 + 4 路并发 = 实际按 8K 上下文分配内存。

如果你已经把上下文调到 64K，再开 4 路并发就是 256K 的显存开销。**这是"配置没动，突然 OOM"的头号原因。**

调并发之前，先算一遍显存，见[硬件与显存估算](/01-local-llm/hardware)。
:::

调度行为（官方说明）：

- 内存不够加载新模型时，新请求会排队，旧模型空闲后被卸载腾位置
- GPU 推理下，新模型必须**完整装进显存**才允许并发加载
- Windows + Radeon 因为 ROCm v5.7 的显存上报限制，默认只加载 1 个模型

## KV cache 量化

把 KV cache 从 `f16` 压到 `q8_0`，**显存立减一半**，质量几乎无损。这是显存吃紧时性价比最高的一招。

| 类型 | 相对 f16 的内存 | 质量影响 |
| --- | --- | --- |
| `f16` | 100%（默认） | 无 |
| `q8_0` | ~50% | 官方原话：极小的精度损失，通常对质量无可感知影响。**不用 f16 时推荐这个** |
| `q4_0` | ~25% | 小到中等损失，**上下文越长越明显** |

```bash
OLLAMA_KV_CACHE_TYPE=q8_0 ollama serve
```

::: warning 三个前提条件
1. **必须启用 Flash Attention**。Ollama 在后端和设备支持时会自动启用；强制打开用 `OLLAMA_FLASH_ATTENTION=1`，关闭用 `=0`。
2. **这是全局选项**，所有模型一起生效，不能按模型区分。
3. **GQA 分组数高的模型受量化影响更大**。官方点名 Qwen2 这类模型受影响比低 GQA 的模型明显。换句话说，别设完就不管——测一下你实际用的那个模型。
:::

## keep_alive：模型驻留

默认加载后驻留 **5 分钟**，之后卸载释放显存。全局默认用 `OLLAMA_KEEP_ALIVE` 环境变量设，单次请求里的 `keep_alive` 字段会**覆盖**它。

| 取值 | 含义 |
| --- | --- |
| `"10m"` / `"24h"` | 时长字符串 |
| `3600` | 秒数 |
| `-1` 或 `"-1m"` | **永不卸载** |
| `0` | 本次生成完立刻卸载 |

预加载并常驻（Agent 场景推荐）：

```bash
curl http://localhost:11434/api/generate -d '{"model":"qwen3.6-64k","keep_alive":-1}'
```

立刻释放显存把 `keep_alive` 换成 `0`，或者直接 `ollama stop qwen3.6-64k`。

**Agent 场景一定要设常驻**

Agent 一轮循环可能间隔几十秒到几分钟。默认 5 分钟的话，模型会反复被卸载再加载，**每次加载几秒到几十秒**，全浪费在等待上。

常驻模型的代价是显存一直被占。多机编队里的做法是：每台 worker 常驻一个模型，见[模块 8 · Worker 标准化](/08-fleet/worker-image)。

## GPU 分层与设备选择

Ollama 会自己决定放多少层到 GPU，**没有暴露 `-ngl` 这样的手动开关**（llama.cpp 有，见[那一章](/01-local-llm/llamacpp)）。你能控制的是"用哪些设备"和"给多少上下文"。

| 变量 | 平台 | 作用 |
| --- | --- | --- |
| `CUDA_VISIBLE_DEVICES` | NVIDIA | 逗号分隔的 GPU 序号 |
| `HSA_OVERRIDE_GFX_VERSION` | AMD ROCm | 伪装成受支持的 gfx 目标，如 `10.3.0` |
| `GGML_VK_VISIBLE_DEVICES` | Vulkan | 指定 Vulkan 设备序号；`-1` 关闭全部 |
| `OLLAMA_VULKAN` | Vulkan | `0` 禁用 Vulkan 后端 |

多卡调度逻辑（官方说明）：**模型能完整放进任意单卡时，就只用那一张卡**（减少 PCIe 传输，性能最好）；放不下才摊到所有可用 GPU。

结果看 `ollama ps` 的 `PROCESSOR` 列：`100% GPU` 是理想；出现 `48%/52% CPU/GPU` 说明部分卸载到内存，**速度会断崖下降**；`100% CPU` 是完全没用上 GPU。处理办法见[硬件与显存估算](/01-local-llm/hardware#常见问题)。

## 环境变量全表

以下均来自 Ollama 官方文档（FAQ / GPU / Context length 页）。完整清单以 `ollama serve --help` 为准。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `OLLAMA_HOST` | `127.0.0.1:11434` | 监听地址。改成 `0.0.0.0:11434` 对外暴露 |
| `OLLAMA_MODELS` | 见[上一章](/01-local-llm/ollama#模型存在哪) | 模型存储目录 |
| `OLLAMA_CONTEXT_LENGTH` | 按显存分档 | **默认上下文长度** |
| `OLLAMA_KEEP_ALIVE` | `5m` | 模型驻留时长 |
| `OLLAMA_NUM_PARALLEL` | 1 | 单模型并行请求数 |
| `OLLAMA_MAX_LOADED_MODELS` | GPU 数 × 3 | 同时驻留的模型数 |
| `OLLAMA_MAX_QUEUE` | 512 | 排队上限 |
| `OLLAMA_ORIGINS` | `127.0.0.1`、`0.0.0.0` | CORS 白名单 |
| `OLLAMA_FLASH_ATTENTION` | 自动 | `1` 强制开，`0` 关 |
| `OLLAMA_KV_CACHE_TYPE` | `f16` | `f16` / `q8_0` / `q4_0` |
| `OLLAMA_NO_CLOUD` | — | `1` 关闭全部云功能 |
| `HTTPS_PROXY` | — | 拉模型走代理。**别设 `HTTP_PROXY`**，官方说明它可能打断客户端连接 |
| `CUDA_VISIBLE_DEVICES` | — | 选 NVIDIA 设备 |
| `HSA_OVERRIDE_GFX_VERSION` | — | AMD gfx 版本覆盖 |
| `GGML_VK_VISIBLE_DEVICES` | — | 选 Vulkan 设备 |
| `OLLAMA_VULKAN` | 启用 | `0` 禁用 Vulkan |

## 环境变量怎么设

**macOS**（作为 App 运行时）：

```bash
launchctl setenv OLLAMA_CONTEXT_LENGTH "65536"
```

设完要**重启 Ollama 应用**。

**Linux**（systemd 服务）：

```bash
sudo systemctl edit ollama.service
```

在 `[Service]` 段下每个变量加一行 `Environment="KEY=VALUE"`：

```ini
[Service]
Environment="OLLAMA_CONTEXT_LENGTH=65536"
Environment="OLLAMA_KV_CACHE_TYPE=q8_0"
Environment="OLLAMA_KEEP_ALIVE=24h"
```

保存退出后 `sudo systemctl daemon-reload`，再 `sudo systemctl restart ollama`。

**Windows**：Ollama 继承用户和系统环境变量。退出 Ollama → 在"编辑账户的环境变量"里加 → 从开始菜单重新启动 Ollama。

**Docker**：用 `-e` 传：

```bash
docker run -d --gpus=all -e OLLAMA_CONTEXT_LENGTH=65536 -e OLLAMA_KV_CACHE_TYPE=q8_0 -v ollama:/root/.ollama -p 11434:11434 ollama/ollama
```

## 一份可以直接抄的 Agent 配置

假设 24 GB 显存，跑一个 27B 级模型做 Agent：

| 配置项 | 值 | 理由 |
| --- | --- | --- |
| `OLLAMA_CONTEXT_LENGTH` | `65536` | 官方对 Agent 场景的建议下限 |
| `OLLAMA_KV_CACHE_TYPE` | `q8_0` | 64K 上下文下省出的显存很关键 |
| `OLLAMA_FLASH_ATTENTION` | `1` | KV 量化的前提 |
| `OLLAMA_KEEP_ALIVE` | `24h` | 避免反复加载 |
| `OLLAMA_NUM_PARALLEL` | `1` | 单人用不需要并发，省显存给上下文 |
| Modelfile `temperature` | `0.2` | 稳定的结构化输出 |

配完，跑一次 `ollama ps`，确认 `CONTEXT` 是 65536 且 `PROCESSOR` 是 `100% GPU`。**这两个数对了，Agent 才有跑通的基础。**

## 常见问题

### 设了 `OLLAMA_CONTEXT_LENGTH` 但 `ollama ps` 显示还是 4096

按这个顺序查：

1. 环境变量设在哪了？作为服务运行时，shell 里 `export` 是**无效的**，必须写进 systemd / launchctl
2. 改完重启服务了吗？
3. 请求里传了 `options.num_ctx` 吗？请求级参数会覆盖全局默认
4. 用的是不是一个 Modelfile 里写死了 `num_ctx` 的模型副本？

### 开了 `OLLAMA_KV_CACHE_TYPE=q8_0` 但显存没省

Flash Attention 没启用。KV cache 量化依赖它。显式打开：

```bash
OLLAMA_FLASH_ATTENTION=1 ollama serve
```

仍然没效果的话，可能是当前后端/设备不支持 Flash Attention（部分老 GPU、部分 Vulkan 场景）。

### 并发请求打过去，第二个请求一直排队

`OLLAMA_NUM_PARALLEL` 默认是 1，同一个模型同一时刻只处理一个请求。调大它，但记得先算显存。

如果显存不够支撑并发，更合理的做法是换 [vLLM](/01-local-llm/vllm-sglang)——它的连续批处理在多并发下效率远高于 Ollama。

### 想让不同任务用不同参数，但 KV cache 量化是全局的

对。`OLLAMA_KV_CACHE_TYPE` 官方明确说是全局选项。

需要按模型区分的话，只能起多个 Ollama 实例（不同端口、不同 `OLLAMA_HOST`），或者改用 [llama.cpp](/01-local-llm/llamacpp)——它的 `-ctk` / `-ctv` 是进程级参数，一个模型一个进程。

## 接下来

- 挑一个真的会调工具的模型 → [开源模型选型](/01-local-llm/model-selection)
- 显存还是不够 → [量化详解](/01-local-llm/quantization)
- 需要更细的参数控制 → [llama.cpp 与 llama-server](/01-local-llm/llamacpp)
- 想量化"到底快了多少" → [性能测试与调优](/01-local-llm/benchmark-tuning)
- 把它接到 Agent 上 → [模块 5 · 接入模型](/05-agent/openclaw-models)
