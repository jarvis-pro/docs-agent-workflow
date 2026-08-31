# 术语表

> **最后更新**：2026-08-31

全站术语的中英对照 + 一句话解释 + 去哪读详细的。**这一页是用来查的，不是用来读的**——用页面顶部的搜索框或 `Ctrl/⌘ + F` 直接定位。

翻译口径与[本站维护约定](/appendix/contributing#术语翻译对照)一致。有些词本站**刻意不译**（Agent、token、prompt injection 的英文原词），因为中文圈没有稳定的对应说法，译了反而增加沟通成本。

## LLM 基础

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| LLM / Large Language Model | 大语言模型 | 做一件事：给定前面的文本，预测下一个 token | [LLM 必备概念](/00-foundations/concepts-llm) |
| token | **token**（不译） | 文本被切分后的最小单位；计费、上下文、速度都按它算 | [LLM 必备概念](/00-foundations/concepts-llm) |
| tokenizer | 分词器 | 把文本切成 token 的那个组件；不同模型的切法不同 | [LLM 必备概念](/00-foundations/concepts-llm) |
| context window | **上下文窗口** | 模型单次能"看见"的 token 总量上限 | [LLM 必备概念](/00-foundations/concepts-llm) |
| lost in the middle | —（保留英文） | 上下文塞太满时，模型对中间部分的注意力下降 | [上下文工程](/03-prompting/context-engineering) |
| prompt | **提示词** | 你喂给模型的那段文本 | [提示词基础](/03-prompting/basics) |
| system prompt | 系统提示词 | 放在最前面、定义角色和规则的那段 | [写给 Agent 的系统提示词](/03-prompting/agent-prompts) |
| few-shot | 少样本示例 | 在提示词里给几个输入输出示例，让它照着做 | [提示词基础](/03-prompting/basics) |
| temperature | 温度 | 采样随机性。Agent 场景用 0 或接近 0 | [LLM 必备概念](/00-foundations/concepts-llm) |
| top_p / top_k | 核采样 / top-k 采样 | 另两种控制候选范围的采样参数，通常不动 | [LLM 必备概念](/00-foundations/concepts-llm) |
| max_tokens | 输出长度上限 | 防止模型无限刷屏 | [LLM 必备概念](/00-foundations/concepts-llm) |
| hallucination | **幻觉** | 流畅、自信、但事实错误的输出 | [LLM 必备概念](/00-foundations/concepts-llm) |
| reasoning model | 推理模型 | 给答案前先生成一段思考过程的模型，慢且贵但擅长规划 | [LLM 必备概念](/00-foundations/concepts-llm) |
| inference | **推理** | 模型跑一次生成的过程（注意：和"推理模型"的"推理"是两个词） | [模块 1](/01-local-llm/) |
| prompt caching | 上下文缓存 | 重复的前缀部分按折扣计费；不变的放前面才有效 | [成本、限流与缓存](/02-model-api/cost-control) |
| structured output | 结构化输出 | 强制模型按 JSON Schema 之类的格式返回 | [结构化输出](/03-prompting/structured-output) |
| tool calling / function calling | **工具调用** | 模型输出"我要调用哪个函数、参数是什么"的原生机制 | [工具调用原理](/03-prompting/tool-calling) |
| multimodal | 多模态 | 除文本外还能处理图像 / 音频的模型 | [本地多模态与语音](/01-local-llm/multimodal-speech) |
| eval | 评估 | 用一组固定用例衡量提示词或模型改动的效果 | [提示词评估与迭代](/03-prompting/eval) |

## Agent

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| Agent | **Agent**（不译成"智能体"） | 模型 + 工具 + 循环 + 目标；路径在运行时决定 | [Agent 到底是什么](/00-foundations/concepts-agent) |
| agent loop | Agent 循环 | 思考 → 调工具 → 看结果 → 不够就再来一轮 | [Agent 解剖](/05-agent/agent-anatomy) |
| ReAct | **ReAct**（不译） | Reason + Act，最经典的 Agent 循环模式 | [Agent 到底是什么](/00-foundations/concepts-agent) |
| autonomy level | 自主性等级 | 本站用 L0~L5 分级，判断该上多复杂的方案 | [Agent 到底是什么](/00-foundations/concepts-agent) |
| planning | 规划 | 把大目标拆成可执行的小步骤 | [Agent 到底是什么](/00-foundations/concepts-agent) |
| termination | 终止条件 | 轮次上限 / token 预算 / 超时；**没设就是账单事故** | [Agent 到底是什么](/00-foundations/concepts-agent) |
| context engineering | 上下文工程 | 决定"这一轮往窗口里放什么"的工程实践 | [上下文工程](/03-prompting/context-engineering) |
| compaction | 压缩 / 摘要压缩 | 对话历史太长时自动摘要，腾出窗口 | [上下文工程](/03-prompting/context-engineering) |
| subagent | 子 Agent | 派生一个有独立上下文窗口的 Agent 干子任务 | [多 Agent 协作模式](/05-agent/multi-agent) |
| handoff | 交接 | 一个 Agent 把任务转给另一个 | [多 Agent 协作模式](/05-agent/multi-agent) |
| headless | **headless**（不译） | 非交互调用，能被脚本和 n8n 驱动——编队的前提 | [Headless 与 SDK](/05-agent/claude-code-headless) |
| Skill | **Skill**（不译） | 一个可安装的能力包（OpenClaw / Claude Code 都有这个概念） | [OpenClaw Skills 开发](/05-agent/openclaw-skills) |
| Hook | **Hook**（不译） | 在 Agent 生命周期的某个点插入自己的脚本 | [Claude Code 扩展](/05-agent/claude-code-extend) |
| Gateway | **Gateway**（不译） | OpenClaw 的常驻服务进程，对外提供 HTTP API | [OpenClaw 架构解析](/05-agent/openclaw-architecture) |
| human-in-the-loop | 人在回路 | 流程中途停下来等人批准 | [ChatOps](/08-fleet/chatops) |
| guardrail | 护栏 | 对输入输出做的硬性约束检查 | [提示注入防御](/09-production/prompt-injection) |

## 工作流与编排

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| workflow | **工作流** | 事先画死的确定性流程；同样输入走同样路径 | [工作流 vs Agent](/00-foundations/workflow-vs-agent) |
| node | **节点** | 工作流里的一个步骤 | [n8n 核心概念](/04-workflow/n8n-concepts) |
| trigger | **触发器** | 决定工作流什么时候开始跑 | [触发器全解](/04-workflow/n8n-triggers) |
| webhook | **webhook**（不译） | 一个等着被别人 POST 的 URL；最常用的触发方式 | [触发器全解](/04-workflow/n8n-triggers) |
| credential | **凭据** | n8n 里存起来的 API key / 账号密码 | [n8n 安全与运维](/04-workflow/n8n-security) |
| item | **item**（不译） | n8n 里在节点之间流动的单条数据 | [数据结构与表达式](/04-workflow/n8n-data) |
| expression | 表达式 | n8n 里用双花括号包起来的动态取值语法 | [数据结构与表达式](/04-workflow/n8n-data) |
| sub-workflow | 子工作流 | 被别的工作流调用的可复用流程 | [子工作流与模块化](/04-workflow/n8n-subworkflow) |
| queue mode | 队列模式 | n8n 把执行分发给多个 worker 进程的扩展方式 | [队列模式与扩展](/04-workflow/n8n-scale) |
| worker | **worker**（不译） | 真正干活的那台机器 / 那个进程 | [Worker 标准化](/08-fleet/worker-image) |
| fan-out | 扇出 | 一个指令派发给多台机器同时执行 | [任务派发模式](/08-fleet/dispatch) |
| push / pull | 推 / 拉 | 中枢主动调 worker，还是 worker 轮询取任务 | [任务派发模式](/08-fleet/dispatch) |
| idempotency | 幂等 | 同一个请求重复执行，结果不变——重试机制的前提 | [队列与状态机](/08-fleet/queue) |
| exponential backoff | 指数退避 | 重试间隔逐次加倍，避免把下游打死 | [队列与状态机](/08-fleet/queue) |
| state machine | 状态机 | 任务在 pending / running / done / failed 之间流转 | [队列与状态机](/08-fleet/queue) |
| ChatOps | **ChatOps**（不译） | 用消息软件当遥控器指挥系统 | [ChatOps](/08-fleet/chatops) |

## 模型接入与部署

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| OpenAI-compatible | OpenAI 兼容（接口） | 事实标准的 API 形状；本站所有调用都走它 | [OpenAI 兼容层](/01-local-llm/openai-compatible) |
| gateway | 网关 | 统一入口，屏蔽各家 API 差异，换模型只改一行 | [LiteLLM](/02-model-api/litellm) |
| routing | 路由 | 按任务类型 / 敏感度 / 成本把请求分给不同模型 | [模型路由与降级](/02-model-api/routing-fallback) |
| fallback | 降级 / 兜底 | 主模型失败时自动换备用模型 | [模型路由与降级](/02-model-api/routing-fallback) |
| rate limit | 限流 | 厂商对你每分钟请求数 / token 数的上限 | [成本、限流与缓存](/02-model-api/cost-control) |
| RPM / TPM | 每分钟请求数 / token 数 | 限流额度的两种计量口径 | [成本、限流与缓存](/02-model-api/cost-control) |
| quantization | **量化** | 用更少的位宽存模型权重，换显存和速度 | [量化详解](/01-local-llm/quantization) |
| GGUF | **GGUF**（不译） | llama.cpp 生态的模型文件格式 | [llama.cpp](/01-local-llm/llamacpp) |
| VRAM | 显存 | 显卡上的内存；决定你能跑多大的模型 | [硬件与显存估算](/01-local-llm/hardware) |
| KV cache | **KV cache**（不译） | 推理时缓存的中间状态；随上下文长度线性吃显存 | [硬件与显存估算](/01-local-llm/hardware) |
| tokens/s | 每秒 token 数 | 本地模型的核心速度指标 | [性能测试与调优](/01-local-llm/benchmark-tuning) |
| TTFT | 首 token 延迟 | 从发请求到吐出第一个字的时间 | [性能测试与调优](/01-local-llm/benchmark-tuning) |
| batching | 批处理 | 把多个请求合并推理，提高吞吐 | [vLLM / SGLang](/01-local-llm/vllm-sglang) |
| self-hosted | **自建 / 自托管** | 跑在你自己的机器上，不依赖厂商 | [本地模型 vs 云端 API](/00-foundations/local-vs-cloud) |

## MCP 与工具生态

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| MCP / Model Context Protocol | **MCP**（不译） | 给模型接工具的开放协议；当前的事实标准 | [MCP 协议原理](/06-mcp/protocol) |
| MCP Server | **MCP Server**（不译） | 提供工具的那一端 | [常用 Server 清单](/06-mcp/servers) |
| MCP Client | **MCP 客户端** | 使用工具的那一端（Claude Code、n8n、OpenClaw 都能当） | [客户端接入](/06-mcp/clients) |
| tool | 工具 | Agent 能调用的一个函数 | [什么该做成工具](/06-mcp/tools-vs-scripts) |
| resource | 资源 | MCP 里模型可以读取的数据源 | [MCP 协议原理](/06-mcp/protocol) |
| stdio / HTTP transport | 传输方式 | MCP Server 跑在本地管道里还是远程 HTTP 上 | [传输与鉴权](/06-mcp/transport-auth) |
| tool poisoning | 工具投毒 | 恶意 MCP Server 用工具描述来操纵模型 | [MCP 安全](/06-mcp/security) |

## 检索与记忆（RAG）

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| RAG / Retrieval-Augmented Generation | **RAG**（不译） | 先检索相关资料，再让模型基于资料回答 | [RAG 原理](/07-rag-memory/rag-basics) |
| chunk | **切分 / 分块** | 把长文档切成能被检索的小段 | [文档解析与切分](/07-rag-memory/chunking) |
| embedding | **嵌入** | 把文本变成一串数字（向量），语义相近的向量也相近 | [嵌入与重排模型](/01-local-llm/embeddings-rerank) |
| vector database | 向量数据库 | 存向量并支持相似度检索的存储 | [向量数据库选型](/07-rag-memory/vector-db) |
| cosine similarity / dot product | 余弦相似度 / 内积 | 两种衡量向量接近程度的算法 | [向量数据库选型](/07-rag-memory/vector-db) |
| HNSW / IVFFlat | **HNSW / IVFFlat**（不译） | 两种近似最近邻索引；快，但有召回损失 | [向量数据库选型](/07-rag-memory/vector-db) |
| BM25 | **BM25**（不译） | 经典的关键词检索算法；和向量检索互补 | [检索策略与重排](/07-rag-memory/retrieval) |
| hybrid search | 混合检索 | 向量 + 关键词一起跑，再融合结果 | [检索策略与重排](/07-rag-memory/retrieval) |
| RRF / Reciprocal Rank Fusion | **RRF**（不译） | 把多路检索结果合并成一个排序的标准做法 | [检索策略与重排](/07-rag-memory/retrieval) |
| rerank | **重排** | 用更贵更准的模型把粗排结果重新排序 | [嵌入与重排模型](/01-local-llm/embeddings-rerank) |
| GraphRAG | **GraphRAG**（不译） | 先把资料抽成知识图谱，再基于图检索 | [GraphRAG 与结构化知识](/07-rag-memory/graphrag) |
| long-term memory | 长期记忆 | Agent 跨会话保留的信息，存在窗口之外 | [Agent 长期记忆](/07-rag-memory/agent-memory) |

## 组网与多机

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| overlay network | 覆盖网 | 在公网之上架一层虚拟私网，机器之间像在同一个局域网 | [组网](/08-fleet/networking) |
| NAT traversal | 打洞 / NAT 穿透 | 让两台都在 NAT 后面的机器直连 | [组网](/08-fleet/networking) |
| tailnet | **tailnet**（不译） | 你的那一张 Tailscale 私有网络 | [组网](/08-fleet/networking) |
| MagicDNS | **MagicDNS**（不译） | Tailscale 给每台机器分配的稳定域名 | [组网](/08-fleet/networking) |
| ACL | 访问控制策略 | 规定哪台机器能连哪台机器的哪个端口 | [组网](/08-fleet/networking) |
| tunnel | 隧道 | 从内网主动向外建立连接，把服务暴露出去 | [组网](/08-fleet/networking) |
| topology | 拓扑 | 你的机器们组成什么形状 | [拓扑设计](/08-fleet/topology) |

## 安全与运维

| 英文 | 本站用法 | 一句话 | 详见 |
| --- | --- | --- | --- |
| prompt injection | **提示注入** | 读到的外部内容里藏着指令，把 Agent 带偏 | [提示注入防御](/09-production/prompt-injection) |
| direct / indirect injection | 直接 / 间接注入 | 攻击者亲自输入 vs 把指令埋在 Agent 会读到的内容里 | [提示注入防御](/09-production/prompt-injection) |
| sandbox | **沙箱** | 限制 Agent 能碰到的文件、网络、进程的隔离环境 | [沙箱与隔离](/09-production/sandbox) |
| least privilege | 最小权限 | 只给完成任务必需的那点权限，做加法不做减法 | [安全基线](/00-foundations/security-baseline) |
| blast radius | 爆炸半径 | 一旦出事，能波及的范围有多大 | [安全加固总纲](/09-production/security) |
| trust boundary | 信任边界 | 系统里"这边的数据可信、那边的不可信"的分界线 | [安全加固总纲](/09-production/security) |
| secret | 密钥 / 凭据 | API key、token、密码这类不能进 Git 的东西 | [密钥与凭据](/09-production/secrets) |
| observability | 可观测性 | 能回答"它当时到底干了什么"的能力 | [可观测性](/09-production/observability) |
| trace / span | 调用链 / 跨度 | 一次任务的完整调用记录及其每一步 | [可观测性](/09-production/observability) |
| regression test | 回归测试 | 改动前后跑同一组用例，确认没变差 | [评估与回归测试](/09-production/evaluation) |
| OWASP LLM Top 10 | —（保留英文） | LLM 应用十大安全风险的行业清单 | [安全加固总纲](/09-production/security) |

## 容易混淆的几组词

::: details 推理模型 vs 推理（inference）
中文里撞车了，英文不撞：

- **inference（推理）** = 模型跑一次生成的**过程**。"推理速度 40 tokens/s"说的是这个。
- **reasoning model（推理模型）** = 一类**模型**，给答案前先想一段。

看到"推理"先判断它在说过程还是说模型类别。
:::

::: details Agent vs 工作流里的模型节点
在 n8n 里调模型做总结，模型是一个**函数**：输入文本，输出文本，路径你画死了。这不是 Agent。

Agent 的判据是**路径在运行时决定**——它自己选调哪些工具、按什么顺序、什么时候算完。判断方法见[工作流 vs Agent](/00-foundations/workflow-vs-agent)。
:::

::: details 上下文窗口 vs 长期记忆
**上下文窗口**是模型这一轮能看见的全部内容，有硬上限，每轮都要重新塞满，塞多少花多少钱。

**长期记忆**是存在窗口之外的东西（文件、向量库、数据库），用的时候才检索进来。

一句话：窗口是工作台，记忆是仓库。见 [Agent 长期记忆](/07-rag-memory/agent-memory)。
:::

::: details 嵌入模型 vs 生成模型 vs 重排模型
三种模型，用途完全不同，别混着选：

| 类型 | 输入 → 输出 | 用在哪 |
| --- | --- | --- |
| **生成模型** | 文本 → 文本 | 对话、Agent、总结 |
| **嵌入模型** | 文本 → 一串数字 | 建索引、做相似度检索 |
| **重排模型** | （查询, 文档）→ 一个分数 | 把粗排结果重新排序 |

详见[嵌入与重排模型](/01-local-llm/embeddings-rerank)。
:::

::: details 命名卷 vs 绑定挂载
都是 `-v`，冒号左边的写法决定是哪种：不带 `/` 或 `.` 是**命名卷**（Docker 管理，适合数据库和应用状态），是路径就是**绑定挂载**（你的目录，适合配置文件和代码）。

区分错了的典型后果是丢数据，见 [Docker 速成](/00-foundations/docker-primer#数据持久化-新手丢数据的头号原因)。
:::

## 接下来

- 模块 0 到这里结束。回[本模块导读](/00-foundations/)看有没有漏掉的
- 查命令而不是查词 → [命令速查](/appendix/cheatsheet)
- 要做选型判断 → [选型决策表](/appendix/decision-tables)
