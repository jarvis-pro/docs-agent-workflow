# 本地多模态与语音

> **最后实测**：2026-08-31 · **对应版本**：whisper.cpp release `b4938`（2026-08-20）· llama.cpp `b10712`

让 Agent 能"看"和"听"。这一章讲本地的语音识别、语音合成、视觉理解，以及它们在 Agent 流水线里的位置。

## 它们在 Agent 里的位置

```
   语音输入                                            语音输出
      │                                                   ▲
      ▼                                                   │
  ┌────────┐                                         ┌────────┐
  │ ASR    │  文本                              文本  │  TTS   │
  │Whisper │──────┐                            ┌─────│ Kokoro │
  └────────┘      │                            │     └────────┘
                  ▼                            │
             ┌─────────────────────────────────┴──┐
   图像 ────►│         Agent 主循环                 │
  ┌────────┐ │  LLM + 工具调用 + 记忆               │
  │  VLM   │ │                                     │
  └────────┘ └─────────────────────────────────────┘
```

**关键判断：这三件事都不该由主 LLM 兼任**

一个常见的误区是"找一个又能看图又能听音的全能模型"。实际工程里，**拆开更好**：

| 理由 | 说明 |
| --- | --- |
| **各自最优** | 专用 ASR 模型比 VLM 的音频能力准得多，专用 TTS 比什么都强 |
| **省显存** | 专用模型只有几百 MB～几 GB，全能大模型要十几 GB |
| **能并行** | 转录和推理可以在不同设备上跑 |
| **好替换** | 换 TTS 不影响 Agent 逻辑 |

**例外**：需要"边看边推理"（比如看着截图操作 GUI）时，多模态 LLM 是必需的，中间加一层描述会丢信息。

## 语音识别（ASR）

### whisper.cpp

OpenAI Whisper 的 C++ 实现，和 llama.cpp 同一个作者（ggml 生态）。**2026-08-31 当日仍在活跃提交**，release 版本 `b4938`。

模型规格（官方 README 的数据）：

| 模型 | 磁盘 | 内存 | 定位 |
| --- | --- | --- | --- |
| `tiny` | 75 MiB | ~273 MB | 极快，准确率低 |
| `base` | 142 MiB | ~388 MB | 快，短句可用 |
| `small` | 466 MiB | ~852 MB | **性价比档** |
| `medium` | 1.5 GiB | ~2.1 GB | 好 |
| `large` | 2.9 GiB | ~3.9 GB | 最好 |

还有 `large-v3` 和 `large-v3-turbo` 变体。

**`large-v3-turbo` 通常是最佳选择**

turbo 版本在保持接近 `large-v3` 准确率的同时明显更快。**中文/多语言场景优先它**，不要用 `.en` 后缀的英文专用模型。

模型名带 `.en` 的（如 `base.en`）只支持英文，但同尺寸下英文准确率更高。

编译（CPU）：

```bash
cmake -B build
```

```bash
cmake --build build -j --config Release
```

CUDA：

```bash
cmake -B build -DGGML_CUDA=1
```

Apple Core ML（用上神经引擎，官方称编码器可提速 3 倍以上）：

```bash
cmake -B build -DWHISPER_COREML=1
```

Vulkan（跨厂商 GPU）：

```bash
cmake -B build -DGGML_VULKAN=1
```

下载模型：

```bash
sh ./models/download-ggml-model.sh large-v3-turbo
```

转录：

```bash
./build/bin/whisper-cli -f samples/jfk.wav
```

::: warning 输入必须是 16kHz 单声道 16-bit WAV
whisper.cpp 不做音频格式转换。其他格式先用 ffmpeg 转：

```bash
ffmpeg -i input.mp3 -ar 16000 -ac 1 -c:a pcm_s16le output.wav
```

这是最常见的"为什么转录出来是乱码"的原因。
:::

起一个 HTTP 服务（**带 OpenAI 兼容接口**）：

```bash
./build/bin/whisper-server --host 127.0.0.1 -m ./models/ggml-large-v3-turbo.bin
```

有了这个，你的 Agent 可以像调 OpenAI 的 `/v1/audio/transcriptions` 一样调本地转录。

### faster-whisper

基于 CTranslate2 的 Python 实现，以速度快、显存省著称，Python 生态里用得很多。

**faster-whisper 的维护节奏放缓了**

仓库最近一次提交是 **2025-11-19**（截至 2026-08-31 约 9 个月）。项目没归档、也还有 25k star，但更新明显变慢。

**建议**：新项目优先 whisper.cpp（活跃度高、有 HTTP 服务、跨平台二进制）。已经在用 faster-whisper 的可以继续，但要留意上游是否跟得上新模型。

### 其他选项

| 方案 | 说明 |
| --- | --- |
| `openai/whisper`（官方 PyTorch 实现） | 参考实现，慢且吃显存，一般只用于研究 |
| WhisperX | 加了词级时间戳和说话人分离 |
| [vLLM 的 ASR 支持](/01-local-llm/vllm-sglang) | `/v1/audio/transcriptions` 和 `/v1/audio/translations` 端点，适合已经在跑 vLLM 的场景 |
| 多模态 LLM 的音频能力 | 如 `gemma4` 带 `audio` 标签，但准确率通常不如专用 ASR |

::: warning WhisperX、openai/whisper 的当前状态未核实
撰写时 GitHub API 限流，我没能确认这两个项目的最近提交时间。使用前请自行查看仓库活跃度。
:::

## 语音合成（TTS）

::: warning 这一节的信息可信度低于本页其他部分
本地 TTS 生态在 2026 年变化很快，我没能从各项目的官方仓库逐一核实当前状态（撰写时 GitHub API 限流）。

**唯一硬核实到的事实**：`rhasspy/piper` 仓库已于 **2025-08-26 归档**。社区提到的后继项目是 `OHF-Voice/piper1-gpl`，但**我未能核实其当前状态**。

下面的横向对比来自二手来源（技术博客的 2026 年评测），**当作起点线索，不要当作结论**。用前请到各项目官方仓库确认。
:::

社区里常被提到的几个（**均未从官方源核实**）：

| 项目 | 常见评价 | 许可 | 大致资源需求 |
| --- | --- | --- | --- |
| **Kokoro** | 82M 参数，**CPU 可跑**，速度快，质量在小模型里突出 | Apache 2.0 | 约 4 GB |
| **Chatterbox / Chatterbox-Turbo** | 支持十秒音频克隆音色，情感控制 | MIT | 8 GB+ |
| **Piper** | 树莓派级设备可跑，**原仓库已归档** | — | 极低 |
| **XTTS v2** | 音色克隆效果好 | **非商用** | — |
| **MeloTTS** | CPU 可行 | — | 低 |

::: danger TTS 的许可证是个坑
语音合成模型的许可差异比 LLM 大得多，而且直接关系到你能不能商用：

- 有些模型是**非商用**许可（XTTS v2 常被提到属于此类）
- 有些**音色**单独授权，模型开源但预置音色不能商用
- 音色克隆功能在很多司法辖区涉及肖像/声音权

**商业项目务必逐个核对许可原文**，别信任何二手总结（包括这一页）。
:::

**务实建议**：

| 你的需求 | 起点 |
| --- | --- |
| 只要能出声、机器弱 | 从 Kokoro 或 Piper 系试起 |
| 要克隆特定音色 | Chatterbox（注意合规） |
| 只是给 Agent 加个语音播报 | **先用系统自带 TTS**（macOS `say`、Windows SAPI、Linux `espeak`），够用再升级 |
| 商业产品 | 认真评估许可，或者直接买托管服务 |

## 视觉模型（VLM）

### Ollama 里的视觉模型

在 [ollama.com/search](https://ollama.com/search) 用 `Vision` 标签筛选。2026-08-31 当日带 `vision` 标签的主流模型包括 `gemma4`、`qwen3.6`、`qwen3.8`、`muse-glimmer`、`nemotron3`、`minimax-m3` 等（完整列表见[模型选型](/01-local-llm/model-selection#当前主流模型-2026-08-31-快照)）。

命令行直接给图片路径：

```bash
ollama run gemma4 "这张图里有什么？/Users/me/Desktop/photo.png"
```

API 走 OpenAI 格式，**图片必须是 base64**：

```bash
curl -X POST http://localhost:11434/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"qwen3-vl:8b","messages":[{"role":"user","content":[{"type":"text","text":"What is in this image?"},{"type":"image_url","image_url":"data:image/png;base64,iVBORw0KG..."}]}]}'
```

::: warning 不支持图片 URL
Ollama 官方文档明确列出：`image_url` **只接受 base64 data URI，不接受 http(s) 链接**。

自己下载再编码。顺带提醒：如果 URL 来自用户输入或工具返回，下载前要做地址校验，否则就是 SSRF 漏洞。见[提示注入防御](/09-production/prompt-injection)。
:::

### llama.cpp 的多模态支持

llama.cpp 通过 **mmproj**（multimedia projector）文件支持多模态，覆盖图像、音频、**视频**。

| 参数 | 说明 |
| --- | --- |
| `-mm, --mmproj FILE` | 投影器文件路径。用 `-hf` 拉模型时可省略（自动下载） |
| `--mmproj-offload` | 投影器是否放 GPU，默认开 |
| `--image-min-tokens` / `--image-max-tokens` | 每张图占用的 token 数上下限（动态分辨率模型用） |
| `--mtmd-batch-max-tokens N` | 编码图像时每批最多多少图像 token，默认 1024 |
| `--video-fps N` | 视频抽帧率，默认 4.0 |
| `--video-timestamp-interval N` | 时间戳文本间隔（毫秒），默认 5000 |
| `--video-ffmpeg-dir DIR` | ffmpeg / ffprobe 所在目录 |

**图片会吃掉大量上下文**

一张图在 VLM 里通常要占几百到几千个 token，高分辨率图更多。

后果：
- **上下文预算要重新算**。Agent 里塞 5 张截图，可能就吃掉一半上下文
- **`--image-max-tokens` 是个有用的旋钮**，牺牲一点细节换上下文空间

见[硬件与显存估算](/01-local-llm/hardware#第二步-算-kv-cache-新手最常漏的一项)和[模块 3 · 上下文工程](/03-prompting/context-engineering)。

## 在 Agent 里怎么用

### 模式 1：预处理器（推荐）

**把多模态转成文本，再进主 Agent 循环。**

```
语音 ──► whisper-server ──► 文本 ──┐
                                   ├──► Agent（纯文本 LLM）
图片 ──► VLM 描述服务 ──► 文本 ────┘
```

| 优势 | 说明 |
| --- | --- |
| 主模型可以是纯文本模型 | 选择面大得多，同尺寸能力更强 |
| 每一环可独立替换、独立测试 | 换 ASR 不影响 Agent |
| 中间结果可缓存 | 同一张图不用重复描述 |
| 上下文占用可控 | 一段文字描述比几千个图像 token 省 |

**适合**：语音助手、文档处理、图片归档、会议纪要。

### 模式 2：原生多模态

**图像直接进主模型的上下文。**

```
截图 ──► 多模态 LLM（同时看图 + 推理 + 调工具）
```

| 优势 | 代价 |
| --- | --- |
| 不丢信息（细节、空间关系、颜色） | 吃上下文、吃显存 |
| 能"看着操作" | 可选模型少 |
| 少一层延迟 | 模型的文本能力可能弱于同尺寸纯文本模型 |

**适合**：GUI 自动化、看图表做分析、需要精确空间理解的任务。见[模块 5 · 浏览器与 GUI 自动化](/05-agent/browser-agent)。

### 模式 3：工具化

**把 ASR / VLM / TTS 做成 [MCP](/06-mcp/) 工具，让 Agent 按需调用。**

```
Agent ──► 调用 transcribe_audio 工具 ──► whisper-server
      ──► 调用 describe_image 工具  ──► VLM
      ──► 调用 speak 工具           ──► TTS
```

| 优势 | 代价 |
| --- | --- |
| Agent 自己决定什么时候用 | 多一轮工具调用的延迟 |
| 复用同一套服务给多个 Agent | 依赖模型的工具调用可靠性 |
| 权限可控（见 [MCP 安全](/06-mcp/security)） | — |

**适合**：通用助手，输入类型不确定的场景。

**选哪个模式**

**默认选模式 1。** 它最简单、最好调试、最省资源。

只有在"中间转成文本会丢关键信息"的时候（GUI 操作、精细图表分析），才上模式 2。

模式 3 适合已经在用 MCP 的成熟系统。

## 一套务实的本地多模态配置

| 环节 | 选择 | 资源 |
| --- | --- | --- |
| 语音识别 | whisper.cpp `large-v3-turbo` + `whisper-server` | ~4 GB |
| 视觉理解 | 主 LLM 自带的 vision 能力（如 `gemma4`） | 复用 |
| 语音合成 | 先用系统自带，不够再上专用模型 | ~0 |
| 主 LLM | 见[模型选型](/01-local-llm/model-selection) | 18～23 GB |

**先用系统自带 TTS**

macOS：

```bash
say "任务已完成"
```

Linux：`espeak` 或 `spd-say`。Windows：PowerShell 调 SAPI。

**质量一般，但零依赖、零显存、零许可风险。** 等你确定语音输出是核心体验了，再去啃 TTS 模型选型。

工程上的常见错误是在还没验证需求的时候就投入一周去调 TTS。

## 常见问题

### 转录出来是乱码或者全是重复

1. **音频格式不对**。必须 16kHz、单声道、16-bit WAV。用上面的 ffmpeg 命令转
2. **没指定语言**。多语言模型有时会猜错语种，显式指定语言参数
3. **用了 `.en` 模型转非英文**。换掉

### VLM 描述图片时经常看错细节

1. **分辨率被压得太狠**。检查 `--image-max-tokens` 是不是设小了
2. **图片本身分辨率不够**。截图前放大
3. **提问太开放**。问"图里有什么"不如问"左上角的按钮文字是什么"
4. **模型太小**。视觉能力对模型尺寸更敏感

### 语音链路端到端延迟太高

拆开量每一段：

| 环节 | 优化手段 |
| --- | --- |
| 音频录制 → 转录开始 | 用流式转录，别等录完 |
| 转录耗时 | 换小模型（`small` 而非 `large`）、开 GPU 加速 |
| **LLM 首 token 延迟** | 通常是最大头，见[性能测试与调优](/01-local-llm/benchmark-tuning) |
| TTS 合成 | 边生成边播，别等 LLM 说完 |

**先量再优化。** 大部分人凭感觉优化错了地方。

### 想让 Agent 能看屏幕并操作

这是"计算机使用"类任务，需要模式 2（原生多模态）+ 一套 GUI 操作工具。

见[模块 5 · 浏览器与 GUI 自动化](/05-agent/browser-agent)。提醒：这类 Agent 的[安全边界](/09-production/security)必须先设计好——能看屏幕能点鼠标的程序，出错的代价比聊天机器人大得多。

## 接下来

- 挑一个带 `vision` / `audio` 标签的模型 → [开源模型选型](/01-local-llm/model-selection)
- 图片吃上下文，先把上下文配对 → [Ollama 进阶调优](/01-local-llm/ollama-advanced)
- 把这些做成 Agent 工具 → [模块 6 · 手写一个 MCP Server](/06-mcp/build-server)
- GUI 自动化 → [模块 5 · 浏览器与 GUI 自动化](/05-agent/browser-agent)
- 端到端延迟怎么量 → [性能测试与调优](/01-local-llm/benchmark-tuning)
