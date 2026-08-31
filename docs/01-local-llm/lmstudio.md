# LM Studio

> **最后实测**：2026-08-31 · **对应版本**：`lms` CLI `0.0.47` · llmster 守护进程 `0.4.4+1`

LM Studio 是"带 GUI 的 Ollama"。图形界面找模型、试模型、看性能数据都比命令行直观，同时它也有完整的 CLI 和无界面守护进程，能当服务器用。

## 什么时候选它

| 你的情况 | 建议 |
| --- | --- |
| 第一次接触本地模型，想边点边学 | **LM Studio**。图形界面能直接看到量化档、上下文长度、内存占用 |
| Apple Silicon，想要最快 | **LM Studio**（MLX 运行时）或 [mlx-lm](/01-local-llm/other-runtimes#mlx-与-mlx-lm) |
| 要在 Linux 服务器上无人值守跑 | LM Studio 的 `llmster` 守护进程，或 [Ollama](/01-local-llm/ollama) |
| 要脚本化、要塞进 Docker | [Ollama](/01-local-llm/ollama) 生态更成熟 |
| 要高并发生产 | [vLLM](/01-local-llm/vllm-sglang) |

**Ollama 和 LM Studio 可以共存**

两者用不同端口（11434 vs 1234），模型目录也各管各的。你完全可以用 LM Studio 的 GUI 试模型、看性能，正式跑服务用 Ollama。

代价是同一个模型会下载两份，占磁盘。LM Studio 支持 `lms import` 导入已有的 GGUF 文件，可以避免重复下载。

## GUI 能干什么

界面本身不需要教程，但有几个地方值得专门看：

| 界面区域 | 为什么重要 |
| --- | --- |
| **模型搜索页** | 直接显示每个量化档的体积，以及"你的机器能不能装下"的判断 |
| **右侧模型加载面板** | **上下文长度滑块在这里**。这是本地部署最重要的参数，见 [Ollama 那一章的解释](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑) |
| **GPU 卸载层数** | 手动控制多少层放显卡。比 Ollama 的全自动更可控 |
| **对话页的统计** | 每次回答下面会显示 tokens/秒和首 token 时间，**免费的性能测试工具** |
| **开发者 / Server 页** | 一键开 OpenAI 兼容服务，实时看请求日志 |

::: warning GUI 的默认上下文长度同样偏小
和 Ollama 一样，LM Studio 加载模型时会给一个保守的默认上下文长度。**跑 Agent 前先把滑块拉到 32K 以上**，否则会出现和 Ollama 章节里描述的一模一样的"失忆"症状。

拉高之后注意看内存占用估算——超了会自动卸载到 CPU，速度崩掉。
:::

## `lms` CLI

`lms` 随 LM Studio 一起安装，不需要单独装。

::: warning 用 CLI 前必须先运行过一次 GUI
官方明确说明：**至少要启动过一次 LM Studio 桌面应用**，`lms` 才能工作（它需要应用初始化过配置目录）。

纯服务器环境请直接用下面的 [llmster](#headless-用-llmster-跑服务)。
:::

验证：

```bash
lms --help
```

### 命令总览

| 分类 | 命令 | 作用 |
| --- | --- | --- |
| 本地模型 | `lms chat` | 终端里和模型对话 |
| | `lms get` | 搜索并下载模型 |
| | `lms load` / `lms unload` | 加载 / 卸载模型到内存 |
| | `lms ls` | 列出磁盘上的模型 |
| | `lms ps` | 列出内存中的模型 |
| | `lms import` | 把已有的模型文件导入 LM Studio |
| 服务 | `lms server start` / `status` / `stop` | 控制本地 HTTP 服务 |
| | `lms log stream` | 实时看进出的消息（**调提示词神器**） |
| 守护进程 | `lms daemon up` / `status` / `down` / `update` | 控制 llmster |
| 运行时 | `lms runtime` | 管理和更新推理运行时（llama.cpp / MLX 等） |
| 联机 | `lms link ...` | LM Link 相关（跨设备） |
| 开发发布 | `lms clone` / `lms dev` / `lms login` / `lms push` | LM Studio Hub 相关（Beta） |

### 常用操作

下载模型：

```bash
lms get
```

列出已下载：

```bash
lms ls
```

加载到内存：

```bash
lms load
```

看内存里有什么：

```bash
lms ps
```

终端对话：

```bash
lms chat
```

::: tip `lms log stream` 是调试提示词最快的方法
它会打印**实际发给模型的完整提示词**——套完聊天模板、拼完系统提示词、塞完工具定义之后的最终文本。

Agent 表现不对时，第一件事就是看这个。你会经常发现问题出在模板拼接，而不是模型能力。

```bash
lms log stream
```
:::

## 开 OpenAI 兼容服务

```bash
lms server start
```

默认端口 **1234**（注意和 Ollama 的 11434 不一样）。

### 参数

| 参数 | 说明 |
| --- | --- |
| `--port <number>` | 端口。不给则用上次用过的 |
| `--cors` | 启用 CORS。不设则**禁用** |
| `--bind <string>` | 绑定地址。`127.0.0.1`（默认）仅本机，`0.0.0.0` 监听所有 IPv4。也可用环境变量 `LMS_SERVER_HOST` |

指定端口：

```bash
lms server start --port 3000
```

对局域网开放：

```bash
lms server start --bind 0.0.0.0
```

::: danger 对外暴露前先开鉴权
LM Studio 官方在文档里两次警告：启用 CORS 或绑定非 `127.0.0.1` 的地址都会把服务暴露到本机之外，**建议同时启用认证**。

不开鉴权的推理服务等于把你的显卡和数据开放给同网段所有人。基线做法见[安全基线](/00-foundations/security-baseline)。
:::

查看状态：

```bash
lms server status
```

## 支持的端点

| 端点 | 方法 | 说明 |
| --- | --- | --- |
| `/v1/models` | GET | 模型列表 |
| `/v1/chat/completions` | POST | 主力端点，支持文本和图片 |
| `/v1/completions` | POST | 旧式补全 |
| `/v1/embeddings` | POST | 嵌入 |
| `/v1/responses` | POST | OpenAI Responses API |
| `/v1/messages` | POST | **Anthropic Messages API 兼容** |
| REST API `v0` | — | LM Studio 自有接口，带 tokens/秒、TTFT 等增强统计，以及模型的加载状态、最大上下文、量化档等信息 |

Python：

```python
from openai import OpenAI

client = OpenAI(base_url="http://localhost:1234/v1", api_key="lm-studio")
```

curl：

```bash
curl http://localhost:1234/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"use the model identifier from LM Studio here","messages":[{"role":"user","content":"Say this is a test!"}],"temperature":0.7}'
```

**支持 `/v1/responses`，所以 Codex 能直接接**

官方文档专门提到：因为实现了 `POST /v1/responses`，OpenAI 的 Codex 可以直接指向 LM Studio。

这也说明一件事：**接本地模型时，先查目标工具需要哪个端点形态**。有些工具只认 `/v1/chat/completions`，有些（尤其是 OpenAI 官方工具链）要 `/v1/responses`。见 [OpenAI 兼容层](/01-local-llm/openai-compatible)。

REST API v0 值得单独提一句：它返回的 **tokens/秒和 TTFT** 是现成的性能数据，做[性能测试](/01-local-llm/benchmark-tuning)时不用自己算。

## Headless：用 llmster 跑服务

LM Studio 0.4.0 起把核心拆出来做了一个独立守护进程 **llmster**，**不需要 GUI**，可以跑在 Linux 服务器、云主机、GPU 机器上。这是 LM Studio 变成"服务器方案"的关键。

安装（Linux / macOS）：

```bash
curl -fsSL https://lmstudio.ai/install.sh | bash
```

Windows：

```powershell
irm https://lmstudio.ai/install.ps1 | iex
```

启动：

```bash
lms daemon up
```

已运行则报告当前状态；未运行则启动并打印 PID。

脚本里用 JSON 输出：

```bash
lms daemon up --json
```

返回形如：

```json
{
  "status": "running",
  "pid": 26754,
  "isDaemon": true,
  "version": "0.4.4+1"
}
```

其他子命令：

```bash
lms daemon status
```

```bash
lms daemon down
```

```bash
lms daemon update
```

### 另一条路：桌面应用的 headless 模式

如果机器本来就有图形界面、你也已经装了桌面应用，可以让它退到后台跑：

1. 应用设置（`Cmd`/`Ctrl` + `,`）里勾选"登录时启动 LLM 服务"
2. 之后退出应用会最小化到托盘，服务继续跑
3. 上次的服务状态会在下次启动时恢复

程序化启动仍然是：

```bash
lms server start
```

### JIT 加载

两种模式都支持 JIT（just-in-time）按需加载：

| JIT | 行为 |
| --- | --- |
| **开** | `/v1/models` 返回**所有已下载**的模型；推理请求会自动把模型加载进内存 |
| **关** | 只有手动加载的模型可用 |

**当 LLM 服务用的时候把 JIT 打开**

好处：前端应用（比如 [n8n](/04-workflow/n8n-ai-nodes) 或 [Agent](/05-agent/)）可以直接指定任意已下载的模型，不用你先手动 `lms load`。

代价：第一次请求要等加载，几秒到几十秒。Agent 场景建议提前 `lms load` 预热关键模型。

## Apple Silicon 的 MLX 支持

LM Studio 在 Apple Silicon 上除了 llama.cpp（Metal 后端），还提供 **MLX** 运行时。MLX 是 Apple 自家的机器学习框架，为统一内存架构做了针对性优化。

用 `lms runtime` 管理和更新运行时：

```bash
lms runtime
```

模型库里带 `MLX` 标记的就是 MLX 格式的权重（对应 Ollama 那边的 `-mlx` tag）。

::: warning MLX 通常更快，但生态更窄
| 维度 | MLX | GGUF / llama.cpp |
| --- | --- | --- |
| Apple Silicon 上的速度 | 通常更快 | 稳定 |
| 模型覆盖 | 少一些，新模型有滞后 | **最全** |
| 量化档 | 主要是 4bit / 8bit / bf16 | 十几档可选 |
| 跨平台 | **仅 Apple** | 全平台 |

**建议**：Mac 上同一个模型两种格式都有时，优先试 MLX；没有 MLX 版本就用 GGUF，别为了 MLX 换模型。

具体快多少跟模型和上下文长度强相关，自己测一遍，方法见[性能测试与调优](/01-local-llm/benchmark-tuning)。
:::

## 和 Ollama 的取舍

| 维度 | LM Studio | Ollama |
| --- | --- | --- |
| 图形界面 | ✅ 完整 | ❌ 有第三方 |
| 上手曲线 | 更平缓 | 命令行 |
| 内置性能统计 | ✅ TTFT + tok/s | 要自己从 API 字段算 |
| 无界面部署 | ✅ llmster | ✅ 原生 |
| Docker 生态 | 弱 | ✅ 官方镜像 |
| 模型格式 | GGUF + **MLX** | GGUF（含 `-mlx` tag） |
| Anthropic 兼容端点 | ✅ | ✅ |
| `/v1/responses` | ✅ | ✅（v0.13.3+） |
| 许可 | 闭源应用 | 开源 |
| 配置的可版本化程度 | 一般（GUI 状态） | ✅ Modelfile 可进 Git |

**我的建议**：新手用 LM Studio 探索、选模型、测性能；确定方案后，长期服务用 Ollama（配置能进 Git，Docker 好部署，[模块 8](/08-fleet/worker-image) 的 worker 标准化更容易做）。

## 常见问题

### `lms` 命令找不到

`lms` 随桌面应用安装，需要先启动过一次 LM Studio。纯命令行环境请用 `curl -fsSL https://lmstudio.ai/install.sh | bash` 装 llmster。

### 模型加载后速度很慢

1. 检查 GPU 卸载层数是不是拉满了（右侧面板）
2. 上下文长度设太大，KV cache 挤掉了模型 → 调小或降 KV 精度
3. Apple Silicon：GPU 内存上限没调高，见[硬件那一章](/01-local-llm/hardware#apple-silicon-统一内存分档)
4. 试试同模型的 MLX 版本

### 已经有一堆 GGUF 文件，不想重新下载

```bash
lms import
```

按提示选择文件即可。这样 Ollama 和 LM Studio 可以共用同一批 GGUF 文件（Ollama 侧用 `FROM ./model.gguf` 的 Modelfile 导入）。

### 想在 Docker 里跑 LM Studio

不推荐。LM Studio 的容器化支持远不如 Ollama 成熟。要容器化就用 [Ollama](/01-local-llm/ollama) 或 [vLLM](/01-local-llm/vllm-sglang)。

## 接下来

- 挑模型 → [开源模型选型](/01-local-llm/model-selection)
- 理解端点差异 → [OpenAI 兼容层](/01-local-llm/openai-compatible)
- 需要更细的参数控制 → [llama.cpp 与 llama-server](/01-local-llm/llamacpp)
- MLX 与其他运行时对比 → [其他运行时横评](/01-local-llm/other-runtimes)
- 测一下到底多快 → [性能测试与调优](/01-local-llm/benchmark-tuning)
