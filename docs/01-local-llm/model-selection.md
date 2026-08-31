# 开源模型选型

> **最后实测**：2026-08-31 · **数据来源**：当日 [ollama.com/search](https://ollama.com/search) 的 Popular 列表 + 各模型 tags 页

::: danger 这是全站过期最快的一页
模型每个月都在换。本页的模型名、尺寸、体积**都是 2026-08-31 当天从 Ollama 官方模型库抓的**，但你读到时很可能已经有新版本了。

**判断能力和名次的部分请当作参考，不要当作结论。** 唯一可靠的做法是自己跑一遍下面的[工具调用体检](#三分钟工具调用体检)。
:::

## 选型的唯一硬门槛：工具调用

聊天谁都能聊。**决定一个本地模型能不能跑 Agent 的，是它能不能稳定地输出结构正确的工具调用。**

一个 Agent 循环长这样：

```
用户请求 → 模型决定调哪个工具 → 输出 {"name":"...","arguments":{...}}
                                        │
                     ┌──────────────────┘
                     ▼
         这一步只要格式错了，整个循环就断了
                     │
        ┌────────────┼────────────┐
        ▼            ▼            ▼
   工具名拼错    参数不是合法    该调工具时
                  JSON        输出了自然语言
```

弱模型不是"答得不好"，而是**在这一步直接崩掉**。而且崩得很隐蔽——它会输出一段看起来很合理的自然语言，你的框架解析不出 `tool_calls`，然后重试、再重试。

### 三个层次

| 层次 | 表现 | 能干什么 |
| --- | --- | --- |
| **不支持** | 完全不认 `tools` 参数 | 只能做单轮问答 |
| **能调，但不稳** | 简单场景能调对，工具一多就选错、参数漏字段 | 单步工具调用（"查一下天气"） |
| **稳定** | 多轮循环里保持格式正确，会正确处理工具返回的错误 | **真正的 Agent** |

大部分本地模型在第二层。**从第二层到第三层，靠的往往不是换更大的模型，而是把上下文调够** —— 见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)。

## 怎么快速判断一个模型支不支持

Ollama 模型库给每个模型打了能力标签。**在 [ollama.com/search](https://ollama.com/search) 页面用 `Tools` 筛选，没这个标签的直接排除。**

| 标签 | 含义 | 对 Agent 的意义 |
| --- | --- | --- |
| `tools` | 支持工具调用 | **必需** |
| `thinking` | 支持显式思考过程 | 复杂规划有帮助，但会烧 token |
| `vision` | 图像输入 | 看截图、读图表时需要 |
| `audio` | 音频输入 | 语音入口 |
| `embedding` | 嵌入模型 | 用于 [RAG](/07-rag-memory/) |
| `cloud` | 有云端托管版本 | 本地跑不动时的临时方案 |

## 当前主流模型（2026-08-31 快照）

下面是当日 Ollama 模型库 Popular 榜的前 20 名。**"能力标签"列是官方标注的，"本地尺寸"列空白表示当日只提供云端版本。**

| 模型 | 提供方 | 本地尺寸 | 能力标签 | 官方描述要点 |
| --- | --- | --- | --- | --- |
| **gemma4** | Google | e2b / e4b / 12b / 26b / 31b | tools · thinking · vision · audio | 各尺寸都追求"前沿级"表现，面向推理、Agent 工作流、编码、多模态。**下载量最高（23.8M）** |
| **qwen3.6** | 阿里 | 27b / 35b(a3b) | tools · thinking · vision | 主打 Agent 编码与思考保持能力。有 `-coding` 变体 |
| **qwen3.8** | 阿里 | 27b | tools · thinking · vision | 编码、专业工作、研究、长程 Agent 任务全面提升 |
| **qwen3.8-flash-next** | 阿里 | 3 个 tag | tools · thinking · vision | Qwen4 架构的实验预览 |
| **muse-glimmer** | Meta | 30b | tools · thinking · vision | 官方描述：面向"常驻本地 Agent"，Apache 2.0，单卡可跑，**针对工具使用、长任务、失败恢复调优** |
| **nemotron-3.5-lightning** | NVIDIA | 30b（MoE，3B 激活） | tools · thinking | 面向"常驻 Agent" |
| **nemotron3** | NVIDIA | 33b | tools · thinking · vision | Nano Omni，统一视频/音频/图像/文本理解 |
| **granite4.2** | IBM | 3b / 8b / 30b | （官方描述含 tool use） | 企业向，多语言 + 编码 + RAG + 工具调用 + 结构化 JSON，**Apache 2.0** |
| **granite4.1** | IBM | 3b / 8b / 30b | tools | 上一代，同上 |
| **ornith-1.5** | — | 9b / 35b / 397b | vision | "端到端自我改进"的基础模型家族 |
| **ornith** | — | 9b / 35b | tools | 面向 Agent 编码的自我改进模型家族 |
| **mistral-medium-3.5** | Mistral AI | 128b | tools · thinking · vision | 单套 128B 权重里融合指令遵循、推理、编码 |
| **glm-5.3** | Z.ai | 仅云端 | tools · thinking | 旗舰，长程 Agent 任务大幅提升 |
| **glm-5.3-flash** | Z.ai | 仅云端 | tools · thinking · vision | 首个原生多模态版本，18B 激活参数 |
| **glm-5.2 / glm-5.1** | Z.ai | 仅云端 | tools · thinking | 上一代旗舰 |
| **deepseek-v4-flash** | DeepSeek | 仅云端 | tools · thinking | MoE，284B 总参数 / 13B 激活，**1M token 上下文** |
| **kimi-k2.7-code** | Moonshot | 仅云端 | tools · thinking · vision | 编码 Agent 专用，思考 token 用量比上代低约 30% |
| **minimax-m3** | MiniMax | 仅云端 | tools · thinking · vision | 1M 上下文，原生多模态 |
| **minimax-m2.7** | MiniMax | 仅云端 | tools · thinking | 编码与 Agent 工作流 |

::: warning "仅云端"是什么意思
标了 `cloud` 且没有本地尺寸的模型，在 Ollama 库里只提供托管版本（`模型名:cloud`），**不能下载到本地跑**。

这些通常是几百 B 参数的旗舰模型——它们的权重可能在 Hugging Face 上是开放的，但消费级硬件跑不动，所以 Ollama 只提供云端形态。

想在本地跑，看**有明确参数尺寸**的那些行。
:::

## 按硬件选

结合[硬件与显存估算](/01-local-llm/hardware)那一章的公式，`Q4_K_M` 权重约等于参数量 × 0.6 GB：

| 你的显存/统一内存 | 建议尺寸档 | 2026-08 的候选 | 能做什么 |
| --- | --- | --- | --- |
| **4 GB** | 3B（4B 勉强） | `granite4.2:3b`、`gemma4:e2b` | 只有分类和抽取。**别指望工具调用**，见下 |
| **8 GB** | 2～4B | `granite4.2:3b`、`gemma4:e2b` | 分类、抽取、格式转换。Agent 很勉强 |
| **12 GB** | 8～12B | `granite4.2:8b`、`gemma4:12b` | 单步工具调用 |
| **16 GB** | 12～14B | `gemma4:12b` | 简单 Agent |
| **24 GB** | 26～30B | `qwen3.6:27b`（18GB）、`muse-glimmer:30b`、`granite4.2:30b`、`gemma4:26b` | **甜点档**，中等复杂度 Agent |
| **32 GB** | 30～35B | `qwen3.6:35b-a3b`（23GB）、`qwen3.8:27b` | 多轮 Agent |
| **48 GB+** | 100B+ / 大 MoE | `mistral-medium-3.5:128b`、`ornith-1.5:397b`（需更多） | 接近云端体验 |

**MoE 模型是 24GB 显存的最佳解**

命名里带 `a` 的是 MoE，例如 `qwen3.6:35b-a3b` = 35B 总参数 / 3B 激活，`gemma4:26b-a4b` = 26B / 4B。

- **显存**按总参数算（23GB / 18GB）
- **速度**接近激活参数（3B / 4B 那种速度）

也就是说：**同样占 23GB 显存，MoE 模型的生成速度可能是同体积稠密模型的好几倍。** 硬件卡在 24～32GB 的人，优先选 MoE。

### 4 GB 显存能选什么

入门卡（GTX 1650 / 1050 Ti 这一档）是很多人的真实起点，值得单独说清楚。

先认下这条底线：**4 GB 里装不下 7～8B。** 7B 的 `Q4_K_M` 权重就约 4.9 GB，加上 CUDA 上下文开销和 KV cache 更装不下。硬跑会被卸载一部分到内存，速度掉到个位数 tok/s，不如不跑。

能装下的只有这两档（体积按 `Q4_K_M`、参数量 × 0.6 GB 估）：

| 尺寸 | 权重体积 | 4 GB 上的表现 | 2026-08 的候选 |
| --- | --- | --- | --- |
| **3B** | ~2.0 GB | 舒服，**38～45 tok/s** | `granite4.2:3b`、`granite4.1:3b`、`gemma4:e2b` |
| 4B | ~2.5 GB | 勉强，上下文要收着 | `gemma4:e4b` |

**这个档位的上下文只有 8K 左右。** 4 GB 扣掉 CUDA 上下文开销（约 0.3～0.5 GB）和 KV cache 之后就剩这么多，想开 32K 会直接 OOM——[显存估算](/01-local-llm/hardware#第二步-算-kv-cache-新手最常漏的一项)那一章有完整算法。

**这个档位不要指望工具调用**

`granite4.2:3b` 是有 `tools` 标签的，官方描述也写了工具调用和结构化 JSON。但标签只说明"接口认这个参数"，不说明"多轮循环里不会崩"。3B 模型在本页开头那[三个层次](#三个层次)里稳定停在第二层：单步、工具很少时能调对，**工具一多或者轮次一深就开始选错工具、漏参数**。

而 8K 上下文让情况更糟——Agent 循环里每一轮的工具定义、历史消息、工具返回都在吃窗口，[窗口被吃光之后模型就开始"失忆"](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)，你会以为是模型笨。

所以对这张卡，务实的分工是：

| 拿它干 | 值不值 |
| --- | --- |
| **嵌入向量化** | ⭐⭐⭐⭐⭐ **最佳用途**。嵌入模型只有几百 MB，建索引要跑成千上万次，本地跑省得最多 |
| 分类 / 打标签 / 情感判断 | ⭐⭐⭐⭐ 3B 完全够，且这类任务高频，省钱明显 |
| 简单信息抽取、短文本总结 | ⭐⭐⭐ 够用，复杂 schema 不稳 |
| **跑 Agent** | ⭐ **换云端 API**，见[模型路由与降级](/02-model-api/routing-fallback) |

完整的单机硬件账——包括内存怎么分、第二台该买什么——见[硬件规划](/00-foundations/hardware-planning#具体案例-windows-gtx-1650-4gb-16gb-内存-500gb-ssd)。

## 各家族的定位

**下面是"家族画像"，不是排名**

各家模型的相对强弱每个月都在变，任何"X 比 Y 强"的说法过一个季度就不可信了。这里只写各家族**稳定的定位差异**。

| 家族 | 提供方 | 定位画像 | 本地部署的现实 |
| --- | --- | --- | --- |
| **Qwen** | 阿里 | 尺寸档最全、中文最强、有 `-coding` 专用变体、更新最勤 | 中文 Agent 的**默认起点** |
| **Gemma** | Google | 各尺寸都往"该尺寸最强"打，多模态覆盖广（含 audio），下载量最大 | 生态最厚，遇到问题最容易搜到答案 |
| **Granite** | IBM | 企业向，明确宣称支持工具调用和结构化 JSON，**Apache 2.0** | 小尺寸档（3b/8b）里少见的 Agent 友好选择 |
| **Meta 开源模型** | Meta | 当前库里最新的一款是 `muse-glimmer`（30B，Apache 2.0），官方描述直接对着"常驻本地 Agent"写 | **注意：Meta 的最新开源模型不叫 Llama 了。** 老教程里的 `llama3.x` 仍能用，但不是当前主推 |
| **Nemotron** | NVIDIA | 明确面向"always-on agents"，Lightning 是 MoE 省显存版 | 硬件方自家调优，对 NVIDIA 卡友好 |
| **Mistral** | Mistral AI | 欧洲厂商，`mistral-medium-3.5` 是 128B 单一权重融合指令/推理/编码 | 128B 对消费级太大，中小尺寸需另找 |
| **GLM** | Z.ai | 长程 Agent 与编码为主打，迭代非常快（5.1 → 5.2 → 5.3 在几个月内） | 库里主要是云端形态 |
| **DeepSeek** | DeepSeek | 大 MoE + 超长上下文（V4-Flash 1M token） | 参数量对本地不友好，通常走 [API](/02-model-api/china-providers) |
| **Kimi** | Moonshot | 编码 Agent 方向，K2.7-Code 主打降低思考 token 消耗 | 同上 |
| **MiniMax** | MiniMax | 1M 上下文 + 原生多模态 | 同上 |
| **Phi** | Microsoft | 小尺寸高密度路线 | **当日不在 Popular 榜前 20**。llama.cpp 仍内置 `phi3` / `phi4` 对话模板，说明生态里还在用 |
| **gpt-oss** | OpenAI | 开放权重模型，Ollama 官方文档的示例里用了 `gpt-oss:20b` | 当日不在 Popular 榜前 20 |

::: warning Phi 与 gpt-oss 的当前版本未核实
这两个家族在 2026-08-31 当天不在 Ollama Popular 榜前 20 名内，我没有逐个核实它们的最新版本号和尺寸档。

已确认存在的证据：llama.cpp `b10712` 内置了 `phi3`、`phi4`、`gpt-oss` 三个对话模板；Ollama 官方 OpenAI 兼容文档的示例代码用的是 `gpt-oss:20b`。

要用请自行到 [ollama.com/search](https://ollama.com/search) 或各自的官方仓库核实当前版本。
:::

## 编码专用模型

编码 Agent 对模型的要求和通用 Agent 不一样：要理解大段代码、要精确的 diff 编辑、要长上下文。

当日库里能看到的编码向选择：

| 形态 | 例子 | 说明 |
| --- | --- | --- |
| **通用模型的编码变体** | `qwen3.6:27b-coding`、`qwen3.6:35b-a3b-coding` | 同尺寸，编码方向微调 |
| **编码专用模型** | `kimi-k2.7-code`（云端） | 整个模型为编码 Agent 训练 |
| **自我改进编码模型** | `ornith` 系列 | 官方描述定位为"面向 Agent 编码" |

**本地编码 Agent 的现实预期**

截至 2026 年，**顶级闭源模型在复杂代码任务上仍有明显优势**。本地模型做编码 Agent 的合理定位是：

| 能做 | 别指望 |
| --- | --- |
| 补全、重构单个函数 | 跨十几个文件的重构 |
| 写测试、写脚本 | 理解一个陌生的大型代码库 |
| 解释代码、生成注释 | 长链条的自主调试 |
| 简单 bug 修复 | 复杂的架构决策 |

务实做法：**本地模型做高频轻活，复杂任务路由到云端**。见[模型路由与降级](/02-model-api/routing-fallback)。

## 三分钟工具调用体检

拿到一个模型，先跑这个测试再决定要不要用。**这比看任何排行榜都可靠。**

### 第 1 关：能不能返回结构正确的 `tool_calls`

```bash
curl -s http://localhost:11434/v1/chat/completions -H "Content-Type: application/json" -d '{"model":"你的模型","messages":[{"role":"user","content":"北京现在几度？"}],"tools":[{"type":"function","function":{"name":"get_temperature","description":"Get the current temperature for a city","parameters":{"type":"object","required":["city"],"properties":{"city":{"type":"string"}}}}}]}'
```

**及格线**：返回里有 `tool_calls`，函数名精确等于 `get_temperature`，`arguments` 能被 JSON 解析出 `city` 字段。

不及格 → 这个模型不能跑 Agent，换。

### 第 2 关：工具多了还选得对吗

把工具数量加到 8～10 个（其中几个功能相近，比如 `search_web` / `search_docs` / `search_code`），问一个明确该用其中某一个的问题。

**及格线**：连续 5 次都选对同一个工具。

不及格 → 只能用在工具数量很少的场景。

### 第 3 关：多轮之后还记得吗

把工具结果喂回去，再问一个需要用到前面结果的问题，重复 5 轮。

**及格线**：第 5 轮还能正确引用前面的结果，没有重复调用同一个工具。

不及格 → **先别怪模型，去查 `ollama ps` 的 `CONTEXT` 列**。十有八九是上下文只有 4K。

### 第 4 关：工具报错了会怎样

故意让工具返回一个错误（比如 `{"error": "city not found"}`）。

**及格线**：模型认识到出错了，换个参数重试或告诉用户，而不是假装拿到了结果继续编。

不及格 → 这是 Agent 最危险的失败模式。这类模型只能在有人盯着的场景用。

::: tip 把这四关做成脚本
写一次，以后每换一个模型跑一遍，几分钟出结果。

比起在论坛上看别人说"XX 模型很强"，你自己的四关测试**用的是你自己的工具定义、你自己的提示词**，结论直接可用。

评估方法的完整讨论见[模块 3 · 提示词评估与迭代](/03-prompting/eval)。
:::

## 量化档怎么选

社区经验的量化底线（[量化详解](/01-local-llm/quantization)有完整数据）：

| 量化 | 跑 Agent 的适用性 |
| --- | --- |
| `Q8_0` | 最保险，但显存翻倍，通常不值 |
| `Q6_K` | 很安全 |
| **`Q4_K_M`** | **推荐默认**。相对 F16 困惑度只升约 0.175（Llama-3-8B 实测） |
| `IQ4_XS` | 显存紧张时的退路，比 Q4_K_M 小约 9% |
| `Q3_K_M` | 谨慎。困惑度升 0.657，工具调用开始不稳 |
| `Q2_K` | **别用**。困惑度升 3.52，模型基本坏了 |

::: warning 量化对"格式正确性"的伤害比对"聊天质量"的伤害来得早
这是社区里反复被提到的经验：低量化档的模型，闲聊时看起来还行，但工具名拼错、JSON 括号不闭合的概率明显上升。

原因不难理解：结构化输出要求模型在特定位置精确地选中一个特定 token，而量化恰恰模糊了这种精确性。

**做 Agent，别为了塞进显存把量化降到 Q4 以下——宁可换小一号的模型。**
:::

## 选型决策流程

```
        1. 算显存 ─────────────────────► 定尺寸档
              （见硬件那一章）                │
                                            ▼
        2. 在 ollama.com/search 用 Tools 标签筛
                                            │
                                            ▼
        3. 该档位里挑 2~3 个候选（优先 MoE）
                                            │
                                            ▼
        4. 每个跑四关体检 ──── 不及格 ──► 换下一个
                │
              及格
                ▼
        5. 用你自己的真实任务跑 20 条
                │
                ▼
        6. 定下来，做一个 Modelfile 副本
           （固定 num_ctx / temperature / 系统提示词）
```

**最后一步别省**

把选定的模型 + 参数固化成一个 Modelfile，`ollama create` 出一个自己的模型名。

好处：Agent 侧只认这个名字，以后换底座模型只改 Modelfile 一行，不用动 Agent 代码。见 [Ollama 进阶调优 · Modelfile](/01-local-llm/ollama-advanced#modelfile)。

## 常见问题

### 排行榜上分很高的模型，为什么我用起来很差？

三个常见原因：

1. **上下文没配对**。排行榜跑的是单轮任务，你跑的是多轮 Agent。见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#上下文长度-新手第一大坑)
2. **量化档太低**。榜单跑的是全精度或 Q8
3. **提示词不匹配**。开源模型对提示词格式比闭源模型敏感得多，见[模块 3](/03-prompting/agent-prompts)

### 该选大模型低量化，还是小模型高量化？

**做 Agent 选后者。**

原因见上面的量化警告：低量化档最先坏掉的是结构化输出的可靠性，而这恰好是 Agent 最依赖的能力。

一个 `Q4_K_M` 的 27B 通常比 `Q2_K` 的 70B 更适合跑 Agent，尽管后者"参数量更大"。

### 中文任务该选哪家？

国产模型（Qwen / GLM / Kimi / MiniMax / DeepSeek）在中文上普遍有优势，尤其在中文的指令遵循和格式稳定性上。

本地能跑的档位里，**Qwen 系尺寸最全、更新最勤**，是中文本地 Agent 的默认起点。

国内厂商的云端 API 见[模块 2 · 国内模型厂商](/02-model-api/china-providers)。

### 模型名后缀 `mtp` / `qat` / `nvfp4` / `mxfp8` / `mlx` 是什么？

Ollama 的 tag 后缀，含义见[量化详解](/01-local-llm/quantization#tag-后缀速查)：

| 后缀 | 含义 |
| --- | --- |
| `q4_K_M` / `q8_0` | GGUF 量化档 |
| `bf16` | 未量化 |
| `qat` | 量化感知训练的权重，同档位质量通常更好 |
| `mtp` | 带多 token 预测张量，配合投机解码提速 |
| `nvfp4` / `mxfp8` | 4/8 位浮点格式，需要较新的硬件支持 |
| `mlx` | Apple MLX 格式 |
| `a<数字>b` | MoE 的激活参数量，如 `35b-a3b` |

## 接下来

- 确认模型能跑 → [硬件与显存估算](/01-local-llm/hardware)
- **配上下文（最重要）** → [Ollama 进阶调优](/01-local-llm/ollama-advanced)
- 量化怎么选 → [量化详解](/01-local-llm/quantization)
- 工具调用的原理和提示词写法 → [模块 3 · 工具调用原理](/03-prompting/tool-calling)
- 本地跑不动的任务怎么办 → [模块 2 · 模型路由与降级](/02-model-api/routing-fallback)
