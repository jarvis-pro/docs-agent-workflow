# Ollama 完全指南

> **最后实测**：2026-08-31 · **对应版本**：Ollama `0.33.2`（2026-08-27 发布）

Ollama 是本地跑模型最省事的一条路：一条命令装好，一条命令跑起来，自带 OpenAI 兼容接口。**新手默认从这里开始。**

## 为什么是 Ollama

| 对比项 | Ollama | llama.cpp 裸用 | LM Studio |
| --- | --- | --- | --- |
| 安装 | 一条命令 | 编译或下二进制 | 装 App |
| 模型获取 | `ollama pull` 一条命令 | 自己找 GGUF 文件 | GUI 里搜 |
| 服务化 | 装完自动起服务 | 自己起 `llama-server` | 需要开 server |
| 自动显存调度 | ✅ 自动决定层数/上下文 | 手动调 `-ngl` `-c` | 半自动 |
| 参数控制粒度 | 中（够用） | **最细** | 中 |
| 吞吐/并发 | 一般 | 一般 | 一般 |

**结论**：Ollama 用来"跑起来"和"日常用"。需要极致控制参数或榨性能时再上 [llama.cpp](/01-local-llm/llamacpp)；需要高并发生产上 [vLLM](/01-local-llm/vllm-sglang)。

## 安装

macOS / Linux：

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

Windows（PowerShell）：

```powershell
irm https://ollama.com/install.ps1 | iex
```

Docker（Linux + NVIDIA，需要 [nvidia-container-toolkit](https://github.com/NVIDIA/nvidia-container-toolkit)）：

```bash
docker run -d --gpus=all -v ollama:/root/.ollama -p 11434:11434 --name ollama ollama/ollama
```

::: warning macOS 的 Docker 不能用 GPU
Docker Desktop for macOS 没有 GPU 透传，容器里只能跑 CPU 推理。**Mac 上直接装原生 App**，别用 Docker。
:::

装完用 `ollama --version` 验证。

## 第一次运行

```bash
ollama run gemma4
```

第一次会先下载模型（几个 GB，视模型而定），下完直接进入交互对话，输入 `/bye` 退出。

直接运行 `ollama`（不带参数）会打开一个交互菜单，可以选模型或启动集成的外部工具。

## 模型库

模型在 [ollama.com/search](https://ollama.com/search) 浏览，可以按 **Cloud / Embedding / Vision / Tools / Thinking** 五个能力标签筛选。

**`tools` 标签是跑 Agent 的硬门槛**——没有这个标签的模型不支持工具调用，接到 Agent 上只会失败。

命名规则：

```
模型名:标签
```

例如：

| 写法 | 含义 |
| --- | --- |
| `gemma4` | 等价于 `gemma4:latest` |
| `gemma4:12b` | 12B 那一档 |
| `qwen3.6:27b-q4_K_M` | 27B，Q4_K_M 量化 |
| `qwen3.6:35b-a3b` | MoE，35B 总参数 / 3B 激活 |
| `qwen3.6:27b-coding` | 编码微调版本 |
| `gemma4:cloud` | 跑在 Ollama 云上，不占本地显存 |
| `user/model` | 社区上传的模型 |

模型页面的 tags 列表里，每个 tag 都标了体积和上下文窗口，例如 `qwen3.6:27b · 18GB · 256K context window`。**这个体积只是权重**，不含 KV cache——实际占用按[硬件与显存估算](/01-local-llm/hardware#第二步-算-kv-cache-新手最常漏的一项)那一章算，或装上之后用 `ollama ps` 看真实数字。

## 核心 CLI

### 模型管理

| 命令 | 作用 |
| --- | --- |
| `ollama pull qwen3.6:27b` | 下载模型（不运行） |
| `ollama ls` | 列出本地模型 |
| `ollama rm qwen3.6:27b` | 删除模型 |
| `ollama cp qwen3.6:27b my-agent` | 复制/改名，给模型起别名 |
| `ollama show --modelfile qwen3.6:27b` | 看模型的完整配置（模板、参数、系统提示词） |

改 Modelfile 之前先跑最后这条——**基于官方配置改，别从零写模板**。

### 运行与对话

单次提问，答完就退出：

```bash
ollama run gemma4 "用一句话解释什么是 RAG"
```

从管道喂输入：

```bash
cat report.md | ollama run gemma4 "总结这份文档的三个要点"
```

交互模式里的多行输入用连续三个双引号包裹（开头一行、结尾一行）。

多模态模型直接在提示词里给图片路径：

```bash
ollama run gemma4 "这张图里有什么？/Users/me/Desktop/photo.png"
```

生成嵌入向量（输出是 JSON 数组）：

```bash
ollama run embeddinggemma "Hello world"
```

### 服务与进程

查看正在内存里的模型：

```bash
ollama ps
```

输出：

```
NAME             ID              SIZE      PROCESSOR    CONTEXT    UNTIL
gemma4:latest    c6eb396dbd59    9.6 GB    100% GPU     131072     2 minutes from now
```

| 列 | 你要看什么 |
| --- | --- |
| `SIZE` | 实际内存占用（**含 KV cache**） |
| `PROCESSOR` | `100% GPU` 才是理想；出现 `CPU` 说明显存不够，速度会崩 |
| `CONTEXT` | **实际生效的上下文长度**。跑 Agent 前先看这个数 |
| `UNTIL` | 还剩多久被卸载（受 `keep_alive` 控制） |

立刻卸载某个模型释放显存：

```bash
ollama stop gemma4
```

`ollama serve` 手动启动服务（一般不需要，安装时已注册为服务）；`ollama serve --help` 列出所有可配置的环境变量。

### 集成外部工具

`ollama launch` 会配置并启动支持的外部应用，让它们直接用本地模型。不带参数进入交互菜单，也可以直接指定：

```bash
ollama launch claude --model qwen3.5
```

官方文档列出的集成包括 OpenCode、Claude Code、Codex、VS Code、Droid，以及 OpenClaw、Cline、Zed、JetBrains、n8n 等（完整清单见 [docs.ollama.com/integrations](https://docs.ollama.com/integrations)）。

把编码 Agent 接到本地模型，以前要手动改配置文件、猜 `base_url` 格式、试模型名，`ollama launch` 把这些包掉了。但它只是帮你写配置——**模型本身能不能胜任编码 Agent 是另一回事**，见[开源模型选型](/01-local-llm/model-selection)。

### 账号

推送模型、拉私有模型、用云模型需要登录：

```bash
ollama signin
```

## REST API

默认监听 `http://localhost:11434`，原生 API 在 `/api` 前缀下。

### 生成（单轮）

```bash
curl http://localhost:11434/api/generate -d '{"model":"gemma4","prompt":"为什么天是蓝的？","stream":false}'
```

### 对话（多轮）

```bash
curl http://localhost:11434/api/chat -d '{"model":"gemma4","messages":[{"role":"user","content":"为什么天是蓝的？"}],"stream":false}'
```

### 嵌入

```bash
curl http://localhost:11434/api/embed -d '{"model":"embeddinggemma","input":"The quick brown fox."}'
```

::: tip `/api/embed` 返回的是 L2 归一化（单位长度）向量
官方明确说明了这一点。意味着**余弦相似度 = 点积**，你在向量库里可以直接用内积距离，省一次归一化。见[嵌入与重排模型](/01-local-llm/embeddings-rerank)。
:::

### 端点全表

| 端点 | 方法 | 用途 |
| --- | --- | --- |
| `/api/generate` | POST | 单轮补全 |
| `/api/chat` | POST | 多轮对话（**工具调用走这里**） |
| `/api/embed` | POST | 生成嵌入 |
| `/api/create` | POST | 从 Modelfile 创建模型 |
| `/api/tags` | GET | 列出本地模型 |
| `/api/ps` | GET | 列出运行中的模型 |
| `/api/show` | POST | 模型详情 |
| `/api/copy` `/api/delete` `/api/pull` `/api/push` | POST | 模型管理 |
| `/api/version` | GET | 版本号 |

### 关键请求参数

`/api/generate` 和 `/api/chat` 共有的：

| 参数 | 说明 |
| --- | --- |
| `model` | 必填 |
| `stream` | `false` 则一次性返回完整对象，默认流式 |
| `format` | `"json"` 开 JSON 模式，或直接传一个 JSON Schema 做[结构化输出](/03-prompting/structured-output) |
| `options` | 模型参数，如 <code v-pre>{"num_ctx": 65536, "temperature": 0.3}</code> |
| `keep_alive` | 本次请求后模型驻留多久，默认 `5m` |
| `think` | 思考型模型用，布尔值或 `"low"` / `"medium"` / `"high"` / `"max"` |
| `system` | 覆盖 Modelfile 里的系统提示词 |
| `tools` | 仅 `/api/chat`，工具定义数组 |

::: danger `options.num_ctx` 是本地部署最重要的一个参数
不传它，模型就用 Ollama 的默认上下文——**显存小于 24 GiB 时默认只有 4K**。跑 Agent 时 4K 根本不够。

务必读 [Ollama 进阶调优 · 上下文长度](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)。这是新手翻车率最高的地方，没有之一。
:::

### 响应里的性能数据

非流式响应（或流式的最后一个对象）会带 `prompt_eval_count` / `prompt_eval_duration`（输入 token 数与预填充耗时）、`eval_count` / `eval_duration`（输出 token 数与生成耗时）、`load_duration`、`total_duration`，**单位全是纳秒**。

生成速度按官方公式算：

```
tokens/秒 = eval_count / eval_duration × 10^9
```

这是最省事的性能自测方法，展开见[性能测试与调优](/01-local-llm/benchmark-tuning)。

## 工具调用

工具调用走 `/api/chat`，传 `tools` 数组：

```bash
curl -s http://localhost:11434/api/chat -H "Content-Type: application/json" -d '{"model":"qwen3.6","stream":false,"messages":[{"role":"user","content":"纽约现在几度？"}],"tools":[{"type":"function","function":{"name":"get_temperature","description":"Get the current temperature for a city","parameters":{"type":"object","required":["city"],"properties":{"city":{"type":"string","description":"The name of the city"}}}}}]}'
```

模型会返回一条带 `tool_calls` 的 assistant 消息。你执行完工具后，把结果作为 `tool` 角色的消息追加进去，再发一次。

::: warning Ollama 原生格式和 OpenAI 格式不一样
两个关键差异，跨接口迁移时会踩：

| 项 | Ollama 原生 `/api/chat` | OpenAI `/v1/chat/completions` |
| --- | --- | --- |
| 工具结果消息 | `{"role":"tool","tool_name":"...","content":"..."}` | `{"role":"tool","tool_call_id":"...","content":"..."}` |
| `arguments` 类型 | JSON **对象** | JSON **字符串**（要 `json.loads`） |

**建议：一律走 `/v1` 兼容端点**，别用原生格式。理由见 [OpenAI 兼容层](/01-local-llm/openai-compatible)。
:::

工具调用的原理和提示词写法见[模块 3 · 工具调用原理](/03-prompting/tool-calling)。

## OpenAI 兼容端点 `/v1`

这是**你实际应该用的接口**。把 `base_url` 指过来，现成的 OpenAI SDK 直接能用。

```bash
curl http://localhost:11434/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"gemma4","messages":[{"role":"user","content":"Say this is a test"}]}'
```

Python 侧只需要把 `base_url` 指到 `http://localhost:11434/v1/`，`api_key` 填任意非空字符串（官方示例写的是 `'ollama'  # required but ignored`，服务端不校验）。

### 支持的端点

| 端点 | 状态 |
| --- | --- |
| `/v1/chat/completions` | ✅ 主力 |
| `/v1/completions` | ✅ `prompt` 只接受字符串 |
| `/v1/models` `/v1/models/{model}` | ✅ |
| `/v1/embeddings` | ✅ 支持 `dimensions` |
| `/v1/responses` | ✅ Ollama v0.13.3 起，仅非有状态形态（不支持 `previous_response_id` / `conversation`） |

Ollama 还提供了 Anthropic Messages API 兼容层，见 [docs.ollama.com/api/anthropic-compatibility](https://docs.ollama.com/api/anthropic-compatibility)。

### `/v1/chat/completions` 的兼容边界

官方文档明确列出的支持情况：

| 已支持 | 不支持 |
| --- | --- |
| `tools`、`response_format`、`seed`、`stop`、`stream`、`stream_options.include_usage` | **`tool_choice`** |
| `temperature`、`top_p`、`max_tokens`、`frequency_penalty`、`presence_penalty` | `logit_bias`、`user`、`n`、`logprobs` |
| 图片输入（**仅 base64**） | 图片 URL |
| `reasoning_effort`（`high` / `medium` / `low` / `max` / `none`） | — |

::: danger `tool_choice` 不支持，这会咬到你
很多 Agent 框架会传 `tool_choice: "required"` 来强制模型必须调用工具。Ollama 的 `/v1` 端点**不认这个字段**，行为退化成 `auto`——模型可以选择不调用工具。

后果是：框架以为拿到的一定是工具调用，结果拿到一段自然语言，解析崩溃。

对策：
1. 在系统提示词里明确要求"必须通过工具作答"
2. 应用层做校验和重试
3. 需要严格约束时改用 [llama.cpp 的 GBNF 语法](/01-local-llm/llamacpp#gbnf-语法约束输出)或 [vLLM](/01-local-llm/vllm-sglang)（它支持 `tool_choice: required`）
:::

### `/v1` 端点没法设上下文长度

OpenAI 的 API 规范里没有"上下文窗口"这个参数，所以走 `/v1` 时你没法传 `num_ctx`。官方给的解法是**做一个预设了 `num_ctx` 的模型副本**（Modelfile 里写 `PARAMETER num_ctx 65536`，`ollama create` 出一个新名字），API 里用那个名字。完整步骤见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#走-v1-时怎么办)。

### 让只认 OpenAI 模型名的工具能用

有些工具写死了 `gpt-3.5-turbo` 之类的名字。官方推荐用 `ollama cp` 造一个同名副本：

```bash
ollama cp gemma4 gpt-3.5-turbo
```

## 模型存在哪

| 系统 | 路径 |
| --- | --- |
| macOS | `~/.ollama/models` |
| Linux | `/usr/share/ollama/.ollama/models` |
| Windows | `C:\Users\<用户名>\.ollama\models` |

换到别的盘用 `OLLAMA_MODELS` 环境变量。Linux 上用官方安装脚本时要注意给 `ollama` 用户读写权限：

```bash
sudo chown -R ollama:ollama /data/ollama-models
```

## 常见问题

### Windows 上该装原生版，还是装进 WSL2？

**装原生版。** 本站其余地方都建议 Windows 用户在 WSL2 里干活（见[环境准备](/00-foundations/env-setup#windows)），**Ollama 是唯一的例外**，两个理由：

| 理由 | 说明 |
| --- | --- |
| **GPU 直连** | WSL2 里用 NVIDIA 卡要额外配 CUDA passthrough，多一层出问题的地方。Windows 原生版直接用宿主的驱动 |
| **不和 Docker 抢内存** | WSL2 有独立的内存配额，Ollama 装进去就要和 n8n / Postgres 那些容器分同一块。16 GB 的机器上这块本来就不宽裕 |

装完之后，**Docker / WSL2 里的服务通过 `host.docker.internal:11434` 访问它**（这个域名在 Docker Desktop 上开箱可用，见 [Docker 速成](/00-foundations/docker-primer#结论二-要连宿主机-用-host-docker-internal)）。

要让容器连得上，Windows 侧的 Ollama 不能只监听 `127.0.0.1`——那是宿主机自己的回环，容器过不来。加一个用户环境变量：

```
OLLAMA_HOST=0.0.0.0:11434
```

设完从开始菜单**重新启动 Ollama**（它只在启动时读环境变量，改法见 [Ollama 进阶调优 · 环境变量怎么设](/01-local-llm/ollama-advanced#环境变量怎么设)）。

**`0.0.0.0` 意味着局域网里所有设备都能碰到它。** Ollama 没有内置鉴权，同一个 Wi-Fi 下的任何设备都能调你的模型、也能 `ollama pull` 塞满你的硬盘。在 Windows Defender 防火墙里给 11434 加一条入站规则，**只放行 WSL / Docker 虚拟网卡的网段**，别放行整个专用网络。暴露到公网前必须加反向代理和认证，见[安全基线](/00-foundations/security-baseline)。

还有一条 16 GB 内存的机器必做的：**给 WSL2 设内存上限**。它默认最多吃掉物理内存的 50% 且用完不主动归还，配法见[硬件规划 · Windows 上的三个具体配置](/00-foundations/hardware-planning#windows-上的三个具体配置)。

**这两块各自都有依据，但端到端没在 Windows 上实机跑通**：

- `host.docker.internal` 可用 —— [实测过](/00-foundations/docker-primer#结论二-要连宿主机-用-host-docker-internal)
- `OLLAMA_HOST=0.0.0.0` 是暴露到网络的正确做法 —— Ollama 官方 FAQ 明确给出了这个变量，并单列了 Windows 上通过「编辑账户环境变量」设置它的步骤
- Ollama 默认只绑回环，所以容器从 `host.docker.internal` 进来会被拒 —— 这一步是按回环语义推的

连不上时，在容器里跑这条确认卡在哪一层：

```bash
curl http://host.docker.internal:11434/api/version
```

拒绝连接 = Ollama 没绑 `0.0.0.0`；超时 = 防火墙拦了。

### 远程机器访问不到 Ollama

默认只监听 `127.0.0.1:11434`。改绑定地址：

macOS：

```bash
launchctl setenv OLLAMA_HOST "0.0.0.0:11434"
```

Linux（systemd）：`systemctl edit ollama.service`，在 `[Service]` 段加 `Environment="OLLAMA_HOST=0.0.0.0:11434"`，然后 `systemctl daemon-reload && systemctl restart ollama`。

**Ollama 没有内置鉴权**。暴露到公网前必须在前面套一层反向代理 + 认证，见[安全基线](/00-foundations/security-baseline)。

### 浏览器扩展 / 网页应用调用被 CORS 拦了

默认只允许 `127.0.0.1` 和 `0.0.0.0` 的跨域请求。用 `OLLAMA_ORIGINS` 加白名单：

```bash
OLLAMA_ORIGINS=chrome-extension://*,moz-extension://*,safari-web-extension://* ollama serve
```

### 想完全断网使用，不要任何云功能

在 `~/.ollama/server.json` 写入：

```json
{
  "disable_ollama_cloud": true
}
```

或设环境变量 `OLLAMA_NO_CLOUD=1`。重启后日志里会出现 `Ollama cloud disabled: true`。

### 每次请求都要等模型加载，太慢

模型默认驻留 5 分钟。调大 `OLLAMA_KEEP_ALIVE`，或在请求里传 `keep_alive: -1` 让它常驻不卸载。详见 [Ollama 进阶调优 · keep_alive](/01-local-llm/ollama-advanced#keep-alive-模型驻留)。

## 接下来

- **必读** → [Ollama 进阶调优](/01-local-llm/ollama-advanced)，尤其是上下文长度那一节
- 挑模型 → [开源模型选型](/01-local-llm/model-selection)
- 想理解 `/v1` 为什么这么重要 → [OpenAI 兼容层](/01-local-llm/openai-compatible)
- 要做 RAG → [嵌入与重排模型](/01-local-llm/embeddings-rerank)
- Ollama 不够用了 → [llama.cpp 与 llama-server](/01-local-llm/llamacpp)
