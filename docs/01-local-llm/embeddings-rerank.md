# 嵌入与重排模型

> **最后实测**：2026-08-31 · **数据来源**：当日 [ollama.com/search?c=embedding](https://ollama.com/search?c=embedding) + 各模型在 Hugging Face 上的 `config.json`

嵌入和重排是 [RAG](/07-rag-memory/) 的底座。**这也是本地模型最划算的应用场景**——建一次索引要跑成千上万次嵌入，用 API 是持续烧钱，本地是电费。

## 两者的分工

```
   用户提问
      │
      ▼
 ① 嵌入模型 ──► 查询向量 ──► 向量库检索 ──► 召回 50 条候选
      ▲                                          │
      │                                          ▼
 建索引时也用它                            ② 重排模型
 （把文档切块后向量化）                     逐条打分，精排
                                               │
                                               ▼
                                        取前 5 条给 LLM
```

| 阶段 | 模型类型 | 特点 | 为什么需要 |
| --- | --- | --- | --- |
| **① 召回** | 嵌入（双编码器） | 文档**预先**编码成向量，查询时只做向量相似度计算，**极快** | 从百万条里捞 50 条 |
| **② 精排** | 重排（交叉编码器） | 查询和文档**一起**送进模型算相关性，**慢但准** | 从 50 条里挑 5 条 |

::: tip 为什么不能只用嵌入
嵌入模型把查询和文档**分开**编码，模型看不到它们的交互。这让它快（文档可以预先算好），但也让它容易被表面词汇相似度骗到。

重排模型把查询和文档拼在一起送进模型，能捕捉细粒度的语义关系，准确率明显更高。代价是**每个候选都要跑一次模型**——所以只能用在少量候选上。

**两级检索是标配，不是可选优化。** 只做召回不做精排，RAG 的效果会差一大截。详见[模块 7 · 检索策略与重排](/07-rag-memory/retrieval)。
:::

## 本地可用的嵌入模型

下面是 2026-08-31 当日 Ollama 模型库 embedding 分类下的模型，**维度和上下文长度取自各模型在 Hugging Face 上的 `config.json`**（`hidden_size` / `max_position_embeddings`）：

| 模型 | Ollama 名 | 尺寸 | 维度 | 上下文 | 特点 |
| --- | --- | --- | --- | --- | --- |
| **Qwen3 Embedding** | `qwen3-embedding` | 0.6b | 1024 | 32768 | 多语言强，支持 MRL 截断 |
| | | 4b | 2560 | 40960 | |
| | | 8b | 4096 | 40960 | |
| **EmbeddingGemma** | `embeddinggemma` | 300m | **768** | 2K（Ollama 标注） | Google 出品，622MB，MRL 可截到 512/256/128 |
| **BGE-M3** | `bge-m3` | 567m | 1024 | 8194 | 多语言 + 多粒度，中文场景常见选择 |
| **nomic-embed-text** | `nomic-embed-text` | — | 768 | 2048 | 老牌，下载量 84M |
| **nomic-embed-text-v2-moe** | `nomic-embed-text-v2-moe` | — | 未核实 | 未核实 | 多语言 MoE 版本 |
| **mxbai-embed-large** | `mxbai-embed-large` | 335m | 1024 | 512 | mixedbread.ai |
| **all-MiniLM** | `all-minilm` | 22m / 33m | 384 | 512 | **最小最快**，质量一般 |
| **Snowflake Arctic Embed** | `snowflake-arctic-embed` | 22m～335m | — | — | 多档可选 |
| **Snowflake Arctic Embed 2** | `snowflake-arctic-embed2` | 568m | — | — | 加了多语言支持 |
| **Granite Embedding** | `granite-embedding` | 30m / 278m | — | — | IBM，30m 仅英文，278m 多语言 |
| **paraphrase-multilingual** | `paraphrase-multilingual` | 278m | — | — | sentence-transformers 系 |

Ollama 官方在[嵌入文档](https://docs.ollama.com/capabilities/embeddings)里推荐的三个是：**`embeddinggemma`、`qwen3-embedding`、`all-minilm`**。

Ollama 库之外还有两个常见选择（维度取自 HF `config.json`）：

| 模型 | 维度 | 上下文 | 说明 |
| --- | --- | --- | --- |
| `jinaai/jina-embeddings-v3` | 1024 | 8194 | 长文档友好 |
| `Alibaba-NLP/gte-multilingual-base` | 768 | 8192 | GTE 系多语言基础版 |
| `BAAI/bge-large-zh-v1.5` | 1024 | 512 | 中文专用老牌 |

::: warning `snowflake-arctic-embed` 等几项的维度未核实
表里标"未核实"的格子，是我在撰写时没有从官方来源确认到准确数字的。

**别猜。** 用下面这条命令自己量：

```bash
curl -s http://localhost:11434/api/embed -d '{"model":"你的模型","input":"test"}'
```

数一下返回数组的长度就是维度。Python 里一行：`len(resp["embeddings"][0])`。
:::

## 维度与性能的取舍

| 维度 | 存储开销 | 检索速度 | 语义精度 | 典型场景 |
| --- | --- | --- | --- | --- |
| 384 | 最小 | 最快 | 一般 | 大规模、粗粒度、对精度不敏感 |
| 768 | 小 | 快 | 好 | **大多数场景的甜点** |
| 1024 | 中 | 中 | 更好 | 中文、多语言、专业领域 |
| 2560～4096 | 大 | 慢 | 最好 | 精度优先，数据量不大 |

存储估算：

```
向量库占用 ≈ 文档块数 × 维度 × 4 字节（float32）
```

100 万个块 × 768 维 × 4 = **约 3 GB**。换成 4096 维就是 16 GB。**再加上索引结构的开销**，实际会更大。

**Matryoshka（MRL）：一个模型给多个维度**

Qwen3-Embedding 和 EmbeddingGemma 都支持 **Matryoshka Representation Learning**——训练时让向量的**前 N 维就是一个可用的低维表示**。

所以你可以：
1. 用 768 维模型建索引
2. 存储时只保留前 256 维
3. 精度损失远小于"换一个 256 维的小模型"

用法：截断后**必须重新归一化**（除以新的 L2 范数）。

EmbeddingGemma 官方支持的截断档位是 768 → 512 / 256 / 128。

Ollama 的 `/v1/embeddings` 端点支持 `dimensions` 参数，可以直接要求返回指定维度。

## 怎么选嵌入模型

| 你的场景 | 建议 |
| --- | --- |
| **不知道选什么** | `bge-m3`（中文友好、8K 上下文）或 `embeddinggemma`（小、快、Google 维护） |
| **中文为主** | `bge-m3` 或 `qwen3-embedding:0.6b` |
| **多语言混合** | `qwen3-embedding`、`bge-m3`、`snowflake-arctic-embed2` |
| **文档块很长** | 看上下文长度那一列。`bge-m3`(8194) / `jina-v3`(8194) / `gte-multilingual`(8192) |
| **数据量极大、要省存储** | `all-minilm`(384 维) 或用 MRL 截断 |
| **精度优先、数据量不大** | `qwen3-embedding:4b` / `:8b` |
| **机器很弱** | `all-minilm:22m` |

::: danger 换嵌入模型 = 整个索引作废
不同模型的向量空间**完全不兼容**，维度一样也不行。

换模型意味着：
1. 全部文档重新向量化
2. 向量库重建
3. 已有的相似度阈值全部失效，要重新调

**所以第一次就要选对。** 建议做法：拿 100 条真实查询，用 2～3 个候选模型各建一次小索引，实测召回率再定。

评估方法见[模块 7 · RAG 评估](/07-rag-memory/rag-eval)。
:::

## 在 Ollama 里跑嵌入

拉模型：

```bash
ollama pull bge-m3
```

命令行快速测试：

```bash
ollama run bge-m3 "Hello world"
```

原生 API：

```bash
curl -X POST http://localhost:11434/api/embed -H "Content-Type: application/json" -d '{"model":"bge-m3","input":"The quick brown fox jumps over the lazy dog."}'
```

批量（传数组）：

```bash
curl -X POST http://localhost:11434/api/embed -H "Content-Type: application/json" -d '{"model":"bge-m3","input":["第一段文本","第二段文本","第三段文本"]}'
```

OpenAI 兼容端点：

```bash
curl http://localhost:11434/v1/embeddings -H "Content-Type: application/json" -d '{"model":"bge-m3","input":"The quick brown fox."}'
```

Python：

```python
import ollama

resp = ollama.embed(model="bge-m3", input="The quick brown fox.")
print(len(resp["embeddings"][0]))
```

**`/api/embed` 返回的是 L2 归一化向量**

Ollama 官方明确说明了这一点。含义：

- **余弦相似度 = 点积**，不用再除模长
- 向量库里可以直接用内积（inner product）距离，比余弦距离算得快
- 你自己不需要再做一次归一化

**但 MRL 截断之后要重新归一化**——截断破坏了单位长度。

批量嵌入时把 `input` 传成数组比循环单条调用快得多——**建索引时一定要批量**。

## 重排模型

::: danger Ollama 没有原生重排支持
截至 2026-08-31，Ollama 的 API 端点清单里**没有 rerank 端点**（只有 generate / chat / embed / 模型管理）。

模型库里搜 "rerank" 只能搜到社区用户上传的 GGUF（如 `pdurugyan/qwen3-reranker-0.6b-q8_0`、`hans-tech/bge-reranker-v2-m3`），它们被当成普通模型跑，**不能直接得到 rerank 分数**。

要在本地跑重排，用下面三条路之一。
:::

### 路径 1：llama.cpp 的 rerank 端点（推荐）

`llama-server` 有原生的重排支持：

```bash
llama-server -m ./bge-reranker-v2-m3.gguf --rerank --port 8081
```

对应的环境变量是 `LLAMA_ARG_RERANKING`。这是本地跑重排最直接的方式。

### 路径 2：Python 直接调

用 `sentence-transformers` 的 `CrossEncoder` 或 `FlagEmbedding`，把重排做成一个独立的小服务。适合已经有 Python 数据管线的场景。

### 路径 3：托管重排 API

Jina、Cohere 等厂商提供重排 API。重排的调用量远小于嵌入（只对召回的几十条打分），成本可控。

### 常见的本地重排模型

维度和上下文取自各模型在 Hugging Face 上的 `config.json`：

| 模型 | 架构 | 上下文 | 说明 |
| --- | --- | --- | --- |
| `BAAI/bge-reranker-v2-m3` | xlm-roberta | 8194 | **多语言，中文效果好，最常见的选择** |
| `Qwen/Qwen3-Reranker-0.6B` | qwen3 | 40960 | 上下文极长，和 Qwen3-Embedding 配套 |
| `Qwen/Qwen3-Reranker-4B` | qwen3 | — | 更大更准 |
| `jinaai/jina-reranker-v2-base-multilingual` | — | 1026 | 上下文较短，注意文档块长度 |

::: warning 重排模型的上下文长度是硬约束
重排是把**查询 + 整个文档块**拼起来送进模型。文档块超过模型上下文就会被截断，**截掉的部分对打分完全没贡献**。

`jina-reranker-v2` 只有 1026 的上下文——如果你的文档块是 2000 token，有一半内容根本没参与打分。

**选重排模型前，先确认你的[文档块大小](/07-rag-memory/chunking)。**
:::

## 一套完整的本地 RAG 配置

一个务实的组合（24GB 显存或 32GB 统一内存）：

| 环节 | 选择 | 显存 |
| --- | --- | --- |
| 嵌入 | `bge-m3`（1024 维，8K 上下文） | ~1 GB |
| 重排 | `bge-reranker-v2-m3`（走 llama-server） | ~1 GB |
| 生成 | 一个 27～30B 的 `Q4_K_M` 模型 | ~18 GB |
| 向量库 | 见[模块 7 · 向量数据库选型](/07-rag-memory/vector-db) | — |

**嵌入和重排模型可以常驻，几乎不占资源**

它们比对话模型小两个数量级。用 `keep_alive` 让它们常驻，避免每次检索都要加载：

```bash
curl http://localhost:11434/api/embed -d '{"model":"bge-m3","input":"warmup","keep_alive":-1}'
```

见 [Ollama 进阶调优 · keep_alive](/01-local-llm/ollama-advanced#keep-alive-模型驻留)。

完整的本地 RAG 搭建见[模块 7 · 全本地 RAG 实战](/07-rag-memory/local-rag-stack)。

## 常见问题

### 检索结果完全不相关

按这个顺序查：

1. **查询和文档用的是同一个模型吗**？不同模型的向量空间不兼容
2. **有没有加指令前缀**？部分模型（BGE 系、Qwen3-Embedding）要求查询侧加特定前缀（如 "Represent this sentence for searching relevant passages:"），加不加差别很大——**查模型卡**
3. **距离度量对不对**？Ollama 返回归一化向量，向量库应该用内积或余弦，别用欧氏
4. **文档块切得合理吗**？见[模块 7 · 文档解析与切分](/07-rag-memory/chunking)

### 建索引特别慢

1. **批量调用**，别一条一条发。`input` 传数组
2. 换小一点的嵌入模型（0.6B → 300M）
3. 确认模型在 GPU 上：`ollama ps` 看 `PROCESSOR` 列
4. 提高并发（`OLLAMA_NUM_PARALLEL`）——嵌入模型很小，并发的显存代价可以接受

### 维度不知道多少，向量库要求填

量一下：

```bash
curl -s http://localhost:11434/api/embed -d '{"model":"你的模型","input":"test"}'
```

数返回数组的长度。**别从文档抄，实测最可靠**——同名模型的不同版本维度可能不同。

### 加了重排，效果反而变差了

两个常见原因：

1. **文档块超过了重排模型的上下文长度**，被截断了。见上面的警告
2. **召回的候选太少**（比如只召回 5 条就重排）。重排的价值在于"从多里挑好"，候选少了它没得挑。建议召回 30～100 条再重排

## 接下来

- RAG 的完整原理 → [模块 7 · RAG 原理](/07-rag-memory/rag-basics)
- 文档怎么切 → [模块 7 · 文档解析与切分](/07-rag-memory/chunking)
- 向量库选型 → [模块 7 · 向量数据库选型](/07-rag-memory/vector-db)
- 两级检索的完整策略 → [模块 7 · 检索策略与重排](/07-rag-memory/retrieval)
- 全本地方案实战 → [模块 7 · 全本地 RAG 实战](/07-rag-memory/local-rag-stack)
- 用 llama-server 跑重排 → [llama.cpp 与 llama-server](/01-local-llm/llamacpp)
