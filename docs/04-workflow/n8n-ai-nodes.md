# AI 节点体系

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

n8n 内置了一整套 LangChain 节点，用起来是拼积木，但积木的形状和规则得先搞清。这一章是一份**清单式的地图**：有哪些节点、各自属于哪一类、怎么拼、以及那个所有人都会踩一次的子节点表达式陷阱。

## 心智模型：根节点 + 子节点

AI 节点都是**集群节点（cluster nodes）**，分两种角色：

| 角色 | 在画布上 | 说明 |
| --- | --- | --- |
| **根节点（root node）** | 在主数据流上，有 `main` 输入输出 | AI Agent、各种 Chain、向量库 |
| **子节点（sub-node）** | **挂在根节点下方的插槽上**，不在主数据流上 | Chat Model、Memory、Tool、Embeddings…… |

```
   main                                              main
  ──────▶ ┌──────────────────────────────────┐ ──────▶
          │           AI Agent               │
          │          （根节点）               │
          └──┬─────────┬─────────┬────────┬──┘
             │         │         │        │      ← 能力插槽，不是数据流
      Chat Model    Memory     Tool     Tool
      （子节点）    （子节点）  （子节点） （子节点）
```

**关键区别**：子节点不消费 item，它提供的是"能力"。这个区别直接导致了下面这个坑。

## ⚠️ 子节点里的表达式只认第一个 item

::: danger 这是 AI 工作流里最阴的一个坑
官方原话：**在子节点中，表达式总是解析为第一个 item。**

根节点会逐 item 迭代，子节点**不会**。所以：

```javascript
// 写在 Memory 子节点的 Session ID 里
{{ $json.userId }}
```

你以为 10 个 item 会开出 10 个会话，实际上 **10 次全用第一个 item 的 `userId`**，所有人的聊天记录混进同一个会话。同理，Chat Model 子节点里用表达式动态选模型、Tool 子节点里用表达式拼 URL，全都只取第一条。

**唯一可靠的解法**：让每个 item 成为独立的一次执行——把 AI 部分拆成子工作流，父级用 **Execute Sub-workflow + Run once for each item** 调用。见[子工作流与模块化](/04-workflow/n8n-subworkflow)。
:::

## 根节点清单

### 通用 AI 根节点

| 节点 | 内部类型 | 干什么 |
| --- | --- | --- |
| **AI Agent** | `agent` | 带工具的 Agent 循环。见[下一章](/04-workflow/n8n-agent-node) |
| **Basic LLM Chain** | `chainllm` | 单轮调用模型，不带工具。**最常用、最省钱** |
| **Question and Answer Chain** | `chainretrievalqa` | RAG 问答链：检索 + 回答 |
| **Summarization Chain** | `chainsummarization` | 长文本分段总结再汇总 |
| **Information Extractor** | `information-extractor` | 按 schema 从文本里抽结构化字段 |
| **Text Classifier** | `text-classifier` | 文本分类，输出走对应分支 |
| **Sentiment Analysis** | `sentimentanalysis` | 情感分析，按情感分支 |
| **LangChain Code** | `code` | 直接写 LangChain 代码，最灵活也最容易写坏 |
| **Microsoft Agent 365 Trigger** | `microsoftagent365trigger` | 2.20.0 新增 |

**选型建议**：先想清楚这一步要不要"自主决策"。不需要就用 **Basic LLM Chain** 或 Information Extractor——它们确定、便宜、可预测。用 Agent 是因为你**确实**需要它自己决定调哪个工具、调几次。理由见[工作流 vs Agent](/00-foundations/workflow-vs-agent)。

### 向量库根节点（13 个）

| 节点 | 适合 |
| --- | --- |
| **Simple Vector Store**（`inmemory`） | 试玩、临时。**重启就没了** |
| **PGVector Vector Store** | ⭐ 自建首选——你多半已经有 Postgres 了 |
| **Qdrant Vector Store** | ⭐ 自建首选之二，Docker 一条命令起 |
| **Chroma Vector Store** | 2.5 新增，轻量 |
| **Milvus Vector Store** | 大规模自建 |
| **Weaviate Vector Store** | 自建，功能全 |
| **Redis Vector Store** | 已有 Redis 时顺手 |
| **MongoDB Atlas Vector Store** | 托管 |
| **Supabase Vector Store** | 托管（底层也是 pgvector） |
| **Pinecone Vector Store** | 托管，省心但收费 |
| **Azure AI Search Vector Store** | Azure 生态 |
| **Oracle Database Vector Store** | Oracle 生态 |
| **Zep Vector Store** | 配合 Zep 记忆 |

向量库的选型逻辑在[模块 7 · 向量数据库选型](/07-rag-memory/vector-db)里展开。

### 独立的 AI 应用节点

不是集群节点，是普通的应用节点，自己带凭据、直接放在主流程上：

**OpenAI**（含 Assistant / Text / Image / Audio / Video / File / Conversation 操作）、**Anthropic**、**Google Gemini**、**Perplexity**、**Qwen Cloud**（阿里云百炼）、**MiniMax**、**Moonshot Kimi**。

需要"调一次模型拿个结果"、不需要挂 memory/tool 时，用这些比搭一条 Chain 更直接。

### 核心 AI 节点

| 节点 | 干什么 |
| --- | --- |
| **Chat Trigger** | 聊天入口，见[触发器全解](/04-workflow/n8n-triggers) |
| **Chat** | 发消息 / **Send and Wait for Response**（人工审批闸），配合 Chat Trigger 的 "Using Response Nodes" 模式 |
| **Guardrails** | 内容护栏，见[下一章](/04-workflow/n8n-agent-node) |
| **MCP Client** | 把 MCP 工具当**普通工作流步骤**调用 |
| **MCP Server Trigger** | 把这个工作流**变成** MCP server |

## 子节点清单

### 聊天模型（19 个 Chat Model + 4 个补全式）

`lmchat*` 系列：

| 节点显示名 | 说明 |
| --- | --- |
| **OpenAI Chat Model** | 也可用于任何 OpenAI 兼容端点（改 Base URL） |
| **Anthropic Chat Model** | Claude |
| **Google Gemini Chat Model** / **Google Vertex Chat Model** | Gemini 直连 / 走 Vertex AI |
| **Azure OpenAI Chat Model** | Azure 部署 |
| **AWS Bedrock Chat Model** | Bedrock 上的各家模型 |
| **Ollama Chat Model** | ⭐ **本地模型入口**，见[模块 1](/01-local-llm/ollama) |
| **OpenRouter Chat Model** | ⭐ 一个 key 打天下，见[模块 2](/02-model-api/openrouter) |
| **Vercel AI Gateway Chat Model** | 网关 |
| **Groq Chat Model** | 极快的推理 |
| **NVIDIA Nemotron Chat Model** | |
| **Mistral Cloud Chat Model** | |
| **Cohere Chat Model** | |
| **DeepSeek Chat Model** | 国内 |
| **Qwen Cloud Chat Model** | 阿里云百炼 / 通义千问 |
| **Moonshot Kimi Chat Model** | 国内 |
| **MiniMax Chat Model** | 国内（2.35 加了 M3/H3 模型） |
| **xAI Grok Chat Model** | |
| **Lemonade Chat Model** | 本地推理运行时 |

补全式（非对话）：**Cohere Model**、**Ollama Model**、**Lemonade Model**、**Hugging Face Inference Model**。

还有一个特殊的：**Model Selector**（`modelselector`）——在多个模型子节点之间路由，做"简单问题走小模型、复杂问题走大模型"的降级策略。

::: tip 本地模型怎么接进来
两条路，都可行：

1. **Ollama Chat Model** 子节点，Base URL 填 `http://host.docker.internal:11434`（n8n 在 Docker 里、Ollama 在宿主机时）
2. **OpenAI Chat Model** 子节点，Base URL 指向任何 OpenAI 兼容端点（llama.cpp 的 llama-server、vLLM、LM Studio、LiteLLM 网关都行），API Key 随便填一个非空值

第二条路更通用——[模块 2 · LiteLLM](/02-model-api/litellm) 搭一层网关，n8n 里只配一个端点，背后换模型不用动工作流。

**注意本地小模型的工具调用能力**：AI Agent 依赖 function calling，7B 级别的模型经常调不准或者干脆不调。做 Agent 优先用云端模型，本地模型更适合 Basic LLM Chain 这类单轮任务。
:::

### 记忆（8 个）

| 节点 | 存哪儿 | 说明 |
| --- | --- | --- |
| **Simple Memory**（`memorybufferwindow`） | **进程内存** | 默认选项。⚠️ 重启就没了，队列模式下多 worker 之间不共享 |
| **Postgres Chat Memory** | Postgres | ⭐ 自建首选 |
| **Redis Chat Memory** | Redis | 快，适合短期会话 |
| **MongoDB Chat Memory** | MongoDB | |
| **Xata** | Xata | |
| **Zep** | Zep | 带长期记忆能力 |
| **Motorhead** | Motorhead | |
| **Chat Memory Manager**（`memorymanager`） | – | 不是存储，是**手动读写记忆**的工具（插入/获取/清空消息） |

::: warning Simple Memory 在生产环境基本不能用
它存在**进程内存**里。这意味着：容器重启 → 所有会话记录清零；队列模式下这次执行落在 worker-1、下次落在 worker-2 → 两边各记各的，用户看到的是"机器人失忆"。

个人自建单实例做个玩具没问题，稍微正经点就换 **Postgres Chat Memory**——反正你已经有 Postgres 了。

另外记得配 **Session ID**：默认往往取聊天会话 ID，但你要是从 webhook 触发，就得自己用表达式指定（并且注意上面说的子节点只取第一个 item 的陷阱）。
:::

### 工具（11 个）

| 节点 | 干什么 |
| --- | --- |
| **Call n8n Workflow Tool**（`toolworkflow`） | ⭐ **把子工作流变成工具**，最重要的一个 |
| **MCP Client Tool**（`toolmcp`） | 把 Agent 连到外部 MCP server |
| **AI Agent Tool**（`toolaiagent`） | 把另一个 Agent 当工具（多 Agent 编排） |
| **Think Tool**（`toolthink`） | 给模型一个"停下来想一想"的空间，提升多步推理质量 |
| **Custom Code Tool**（`toolcode`） | 一小段 JS/Python 当工具 |
| **Vector Store Question Answer Tool**（`toolvectorstore`） | 让 Agent 查向量库 |
| **Calculator** | 算数（模型算数很烂，这个很有用） |
| **SerpApi (Google Search)** / **SearXNG Tool** | 网络搜索（SearXNG 可自建） |
| **Wikipedia** | 查维基 |
| **Wolfram\|Alpha** | 计算与知识引擎 |

**另外两条重要的路子**：

1. **HTTP Request Tool** —— 普通的 `n8n-nodes-base.httprequest` 节点可以直接挂到 Agent 的 tool 插槽上当工具用
2. **大多数应用节点都能当工具挂** —— Slack、Notion、Google Sheets 等等，不需要为它们写包装

### 嵌入（12 个）

`embeddings*` 系列：**OpenAI**、**Azure OpenAI**、**AWS Bedrock**、**Cohere**、**Google Gemini**、**Google PaLM**、**Google Vertex**、**HuggingFace Inference**、**Mistral Cloud**、**Ollama**、**Lemonade**、**Oracle Database**。

自建全本地 RAG 就用 **Embeddings Ollama**（配 `nomic-embed-text`、`bge-m3` 之类）。选型见[模块 1 · 嵌入与重排模型](/01-local-llm/embeddings-rerank)。

::: warning 换嵌入模型 = 整个向量库作废
向量是模型特定的。换了嵌入模型（甚至同一模型换个版本），旧向量和新查询就不在同一个空间里，检索结果会变成噪音，而且**不报错**——只是答得越来越离谱。

换模型必须**重新嵌入全部文档**。所以选嵌入模型要一次选对，别频繁换。
:::

### 其余子节点

| 类别 | 节点 |
| --- | --- |
| **输出解析器（3）** | **Structured Output Parser**（按 JSON schema 约束输出）、**Item List Output Parser**、**Auto-fixing Output Parser**（解析失败时让模型自己修） |
| **检索器（4）** | **Vector Store Retriever**、**MultiQuery Retriever**（把一个问题改写成多个再检索）、**Contextual Compression Retriever**（压缩检索结果）、**Workflow Retriever**（用子工作流当检索器） |
| **重排（1）** | **Reranker Cohere** |
| **文本切分（3）** | **Recursive Character Text Splitter**（⭐ 默认用它）、**Character Text Splitter**、**Token Splitter** |
| **文档加载器（2）** | **Default Data Loader**、**GitHub Document Loader** |

## 一条典型的 RAG 链怎么拼

```
写入侧（一次性或定时）
┌─────────────────────────────────────────────────────────┐
│ [Schedule Trigger]                                      │
│   ↓                                                     │
│ [HTTP Request / Google Drive 拉文档]                     │
│   ↓                                                     │
│ [Qdrant Vector Store]  操作 = Insert Documents           │
│      ├── Default Data Loader                            │
│      │      └── Recursive Character Text Splitter       │
│      └── Embeddings Ollama                              │
└─────────────────────────────────────────────────────────┘

查询侧
┌─────────────────────────────────────────────────────────┐
│ [Chat Trigger]                                          │
│   ↓                                                     │
│ [Question and Answer Chain]                             │
│      ├── OpenAI Chat Model                              │
│      └── Vector Store Retriever                         │
│             └── Qdrant Vector Store （操作 = Retrieve）  │
│                    └── Embeddings Ollama  ← 必须和写入侧同一个模型 │
└─────────────────────────────────────────────────────────┘
```

三个容易接错的地方：

1. **写入和查询必须用同一个嵌入子节点配置**（同模型、同维度）
2. 向量库节点在写入侧和查询侧的**操作模式不同**（Insert vs Retrieve）
3. 文本切分器挂在 **Document Loader** 下面，不是直接挂向量库

## 接下来

- [AI Agent 节点](/04-workflow/n8n-agent-node) — 真正的 Agent，以及它的能力边界
- [模块 7 · RAG 原理](/07-rag-memory/rag-basics) — 上面那条链背后的道理
- [模块 6 · MCP 协议原理](/06-mcp/protocol) — MCP 三件套是怎么回事
