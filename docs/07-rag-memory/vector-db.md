# 向量数据库选型

> **最后实测**：2026-08-31 · **对应版本**：pgvector `v0.8.6` · Qdrant `v1.19.0` · Milvus `3.0.0`（`2.6.23` 仍在维护） · Weaviate `v1.39.2` · LanceDB `v0.38.0` · `chromadb 1.5.9`（版本取自当日 GitHub releases 与 PyPI）

先说结论，后面再解释为什么。

## 直接给推荐

| 你的情况 | 推荐 | 一句话理由 |
| --- | --- | --- |
| **已经在用 Postgres**（大多数人） | **pgvector** | 少一个组件、事务和备份白送、过滤能力最强 |
| **不用 Postgres，想要个专用库** | **Qdrant** | 单个二进制/容器就能跑，混合检索和过滤都是一等公民 |
| **本地、单机、不想跑服务** | **LanceDB** | 嵌入式，无服务端，向量 + 全文 + SQL 都在一个文件里 |
| **10 亿级向量、有 SRE 团队** | **Milvus** | 这个量级基本只剩它，代价是运维复杂度 |
| **只是做 demo / 写教程** | **Chroma** | 三行代码起步，别带进生产 |
| **资料 < 几万块，只是想跑通** | **不用向量库**，numpy + SQLite 就够 | 见本页最后一节 |

**如果你只想要一个答案：用 pgvector。** 大多数团队的 RAG 数据量在百万块以内，这个规模 Postgres 完全吃得下，而你省掉了一整套新组件的部署、备份、监控、权限。

## 横评表

| | pgvector | Qdrant | Milvus | Chroma | Weaviate | LanceDB |
| --- | --- | --- | --- | --- | --- | --- |
| **形态** | Postgres 扩展 | 独立服务（Rust） | 分布式集群（Go/C++） | 嵌入式 / 单机服务 | 独立服务（Go） | **嵌入式库** |
| **部署复杂度** | 最低（已有 PG 时） | 低（单容器） | **高**（多组件依赖） | 最低 | 中 | 最低（无服务端） |
| **规模上限** | 千万级 | 亿级 | **十亿级+** | 百万级 | 亿级 | 亿级（列式 + 对象存储） |
| **内置 BM25 / 全文** | 走 PG 原生全文检索 | ✅ 稀疏向量 | ✅ BM25 Function | 云版主打，OSS 侧有限 | ✅ 内置 hybrid | ✅ 全文检索 |
| **融合方式** | 自己写 RRF | **`rrf` / `dbsf`** | `RRFRanker` / `WeightedRanker` | — | `alpha` + Ranked/RelativeScore | 内置 reranker |
| **元数据过滤** | **SQL 全能**，任意 JOIN | 强（payload filter） | 强（表达式） | 基础 | 强 | 强（SQL 谓词） |
| **事务 / 一致性** | **完整 ACID** | 最终一致 | 最终一致 | 弱 | 最终一致 | 快照隔离 |
| **适合谁** | 已有 PG 的团队 | 想要专用库的团队 | 超大规模 + 有运维 | 原型、教学 | 要开箱即用 hybrid | 本地 / 单机 / 数据科学 |

**别被"规模上限"那一行误导**——它是架构能力上限，不是你的需求。做个判断：

```
100 万个 chunk × 1024 维 × 4 字节 = 约 4 GB 向量数据
```

一台 16GB 内存的机器就能全放内存里。**大多数人一辈子的知识库都到不了 1000 万块。** 为了一个永远不会到来的规模去扛 Milvus 的运维复杂度，是最常见的过度设计。

## pgvector：默认选择

它是一个 Postgres 扩展，不是独立数据库。这一点决定了它的全部优势和劣势。

**支持四种向量类型**（这是很多人不知道的）：

| 类型 | 说明 | 可建索引的维度上限 |
| --- | --- | --- |
| `vector` | 单精度 float32 | **2000** |
| `halfvec` | 半精度，**存储减半** | **4000** |
| `bit` | 二值向量 | 64000 |
| `sparsevec` | 稀疏向量 | 1000 个非零元素 |

**距离运算符**：

| 运算符 | 含义 |
| --- | --- |
| `<->` | L2 距离 |
| `<=>` | 余弦距离 |
| `<#>` | **负**内积（Postgres 索引只支持升序，所以取负） |
| `<+>` | L1 距离 |
| `<~>` / `<%>` | Hamming / Jaccard（二值向量） |

[Ollama 的 `/api/embed` 返回 L2 归一化向量](/01-local-llm/embeddings-rerank#在-ollama-里跑嵌入)，所以用 `<#>`（内积）比 `<=>`（余弦）快，结果等价。

建一张表：

```sql
CREATE TABLE chunks (id bigserial PRIMARY KEY, doc_id text, heading text, content text, updated_at date, embedding vector(1024));
```

建 HNSW 索引：

```sql
CREATE INDEX ON chunks USING hnsw (embedding vector_ip_ops) WITH (m = 16, ef_construction = 64);
```

查询时调精度（默认 `40`，调大更准更慢）：

```sql
SET hnsw.ef_search = 100;
```

::: danger pgvector 的过滤有个必须知道的陷阱
用近似索引（HNSW / IVFFlat）时，**`WHERE` 过滤是在索引扫描之后应用的**。

也就是说：`WHERE department = 'finance' ORDER BY embedding <-> $1 LIMIT 5`，数据库先按向量找出 `ef_search`（默认 40）个候选，**再**从这 40 个里筛部门。如果财务文档只占全库 10%，平均只剩 4 条能返回——你要 5 条，拿到 4 条。

三个解法，按优先级：

1. **开启迭代扫描**：`SET hnsw.iterative_scan = strict_order;`，索引会自动多扫一些
2. **过滤值不多时用部分索引**：`CREATE INDEX ... WHERE (department = 'finance')`
3. **过滤值很多时用分区表**

**这个坑不会报错，只会静默地少给你结果**——排查权限过滤后"检索质量下降"时，第一个查这里。
:::

pgvector 的混合检索要自己拼：用 Postgres 原生全文检索（`plainto_tsquery` + `ts_rank_cd`）跑一路 BM25 风格召回，再和向量结果做 RRF 融合。pgvector 官方在 `pgvector-python` 仓库的 `examples/hybrid_search/` 下给了 RRF 和 cross-encoder 两个示例。RRF 的写法见[检索策略与重排](/07-rag-memory/retrieval#混合检索与-rrf-融合)。

**pgvector 真正的杀手锏是 SQL。** 「查财务部、2026 年之后更新、当前版本、且当前用户有权限的文档」——这在专用向量库里是一串 filter DSL，在 pgvector 里就是 `WHERE` 加 `JOIN`。RAG 系统里权限和时效过滤的复杂度经常超出预期，这时候 SQL 的表达力是压倒性的。

## Qdrant：不用 Postgres 时的首选

Rust 写的独立服务，单容器起步：

```bash
docker run -p 6333:6333 -p 6334:6334 -v "$(pwd)/qdrant_storage:/qdrant/storage:z" qdrant/qdrant
```

REST 在 `6333`，gRPC 在 `6334`，`http://localhost:6333/dashboard` 有个能用的 Web UI。

Python 三步：

```python
from qdrant_client import QdrantClient
from qdrant_client.models import Distance, VectorParams, PointStruct

client = QdrantClient(url="http://localhost:6333")
client.create_collection(
    collection_name="docs",
    vectors_config=VectorParams(size=1024, distance=Distance.DOT),
)
client.upsert(
    collection_name="docs",
    wait=True,
    points=[PointStruct(id=1, vector=[0.05, 0.61, 0.76, 0.74], payload={"dept": "finance"})],
)
```

带过滤的检索：

```python
from qdrant_client.models import Filter, FieldCondition, MatchValue

hits = client.query_points(
    collection_name="docs",
    query=[0.2, 0.1, 0.9, 0.7],
    query_filter=Filter(must=[FieldCondition(key="dept", match=MatchValue(value="finance"))]),
    with_payload=True,
    limit=5,
).points
```

**Qdrant 最值得说的是它的 Query API**（v1.10.0 起）：用 `prefetch` 做子查询，主查询在子查询结果上做融合，内置 `rrf` 和 `dbsf` 两种融合方式。**混合检索不用自己在应用层拼**，一次请求搞定。

::: danger Qdrant 默认没有任何鉴权
官方文档原话是默认启动"没有加密也没有鉴权"，任何能访问到这台机器的人都能读写你的全部数据。

**绝对不要把 6333 端口直接暴露到公网。** 配 API key、放在反向代理后面、或者只监听 `127.0.0.1`。同类问题在 [n8n 安全](/04-workflow/n8n-security)和 [MCP 传输与鉴权](/06-mcp/transport-auth)里也讲过——**自建组件的默认配置几乎都是"方便开发"，不是"可以上线"**。
:::

## Milvus：只在真的很大时才考虑

分布式向量数据库，十亿级向量场景基本没有替代品。

混合检索的形态是：为每个向量字段建一个 `AnnSearchRequest`，然后 `client.hybrid_search()` 配一个 ranker（`RRFRanker` 或 `WeightedRanker`）。全文检索走内置的 BM25 Function：在 `VARCHAR` / `TEXT` 字段上设 `enable_analyzer=True`，Milvus 自动生成 `SPARSE_FLOAT_VECTOR` 稀疏向量，查询时直接传自然语言。设计得相当完整。

**代价是运维。** Milvus 是多组件架构，标准部署要带上一堆依赖服务。单机开发可以用轻量形态，但生产集群需要真正的 SRE 投入。

::: warning Milvus 正处在 2.x → 3.x 的过渡期
当日观察到的事实：`milvus-3.0.0` 已经发布，官方文档仓库 `milvus-io/milvus-docs` 的默认分支已切到 `v3.0.x`；同时 `2.6.x` 分支仍在持续发版（最新 `milvus-2.6.23`，2026-08-28）。Python 客户端 `pymilvus` 当前稳定版是 `3.0.1`。

**这种时期的中文教程尤其容易过期。** 上手前先确认你看的文档对应哪个大版本。
:::

## Chroma、Weaviate、LanceDB

**Chroma**——`pip install chromadb` 就能用，`chroma run --path /db` 起服务端。过滤支持 `where`（元数据）和 `where_document={"$contains": "..."}`（文档内子串）。它的定位很清楚：**上手最快，适合原型和教学**。README 里把"serverless vector, hybrid, and full-text search"列为 Chroma Cloud（托管服务）的能力。

::: warning Chroma 的开源版发版节奏值得留意
当日观察：GitHub 仓库提交非常活跃（最近提交 2026-08-30），但 PyPI 上 `chromadb` 的最新稳定版是 `1.5.9`，发布于 2026-05-05。

**我没有核实这个差异的原因**（可能是发版策略调整，也可能只是节奏）。如果你打算把 Chroma 用在生产上，自己去确认一下当前的维护状态和版本节奏。
:::

**Weaviate**——混合检索做得最"开箱即用"。一个 `alpha` 参数控制配比：`alpha=1` 纯向量，`alpha=0` 纯关键词，中间是混合。融合方式有 Ranked Fusion 和 Relative Score Fusion 两种，**Relative Score Fusion 从 v1.24 起是默认**。还能返回 `explain_score` 看每条结果的得分构成，调试很友好。代价是它自带一套模块化的向量化/生成体系，概念比 Qdrant 多一层。

**LanceDB**——**嵌入式，没有服务端进程**，数据落在 Lance 列式格式的文件里。同时支持向量相似度检索、全文检索和 SQL 查询，还能存多模态数据。版本迭代非常快（`v0.38.0` 发布于 2026-08-31 当日）。

**LanceDB 是本地场景被低估的选项。** "本地跑一个 RAG"这个需求里，很多人直接上 Docker 跑 Qdrant——但你其实不需要一个服务端。LanceDB 像 SQLite 一样是一个库，数据是一个目录，备份就是 `cp -r`。**单机、单用户、不需要并发写的场景，嵌入式比 C/S 架构简单一个数量级。** 迭代快意味着功能在长，也意味着 API 可能变，锁版本号。

## 其实你可能不需要向量库

这一节是本页最重要的部分。

**向量检索的核心操作是：一个查询向量和 N 个文档向量做点积，取最大的 K 个。** 当 N 不大时，这就是一次矩阵乘法：

```python
import numpy as np

# vecs: (N, D) 的归一化向量矩阵；q: (D,) 的归一化查询向量
scores = vecs @ q                    # (N,) 每个文档的相似度
top_k = np.argsort(-scores)[:10]     # 取前 10
```

在 M 系列笔记本上，**10 万条 × 1024 维的暴力检索大约是几十毫秒量级**——比很多向量库加上网络往返还快，而且**召回率是 100%**（近似索引都有召回损失）。

判断表：

| 你的 chunk 数量 | 建议 |
| --- | --- |
| **< 1 万** | **numpy 数组 + JSON/SQLite 存元数据**。别装任何东西 |
| 1 万 ~ 10 万 | 仍然可以暴力检索；内存放不下时用 `sqlite-vec` 之类的轻量方案 |
| 10 万 ~ 100 万 | 该上索引了。pgvector 或 Qdrant |
| > 100 万 | pgvector / Qdrant / Milvus，按运维能力选 |

::: tip 从"不用向量库"开始，是一条更快的路
你在早期真正需要迭代的是**切分策略、检索策略、提示词**，不是存储。用 numpy 起步意味着：重建索引只要重跑一个脚本，改数据结构不用做 schema 迁移，调试时可以直接 `print` 出中间结果。

等到检索策略稳定了、数据量确实上来了，再迁移到向量库——那时候你已经知道自己需要什么过滤能力、什么融合方式了，选型会准得多。

[全本地 RAG 实战](/07-rag-memory/local-rag-stack)给的最小实现就是这条路线。
:::

顺带提一个中间态：`sqlite-vec` 把向量检索做成 SQLite 扩展，适合"想要 SQL、又不想跑 Postgres"的单机场景。当日观察：PyPI 版本 `0.1.9`（2026-03-31），仓库最近提交 2026-05-18。**更新节奏比上面几个慢**，用之前自己确认一下当前状态。

## 迁移成本：比你想的低

换向量库的成本经常被高估。真正贵的是**重新嵌入**（换嵌入模型才需要），而向量库之间迁移只是搬数据：

```
   源库导出                    目标库导入
  ┌──────────┐              ┌──────────┐
  │ id       │              │ id       │
  │ vector   │  ──────►     │ vector   │      ← 向量原样搬，不用重算
  │ payload  │              │ payload  │
  │ text     │              │ text     │
  └──────────┘              └──────────┘
       │                          │
   几十行脚本               重建索引（几分钟到几小时）
```

所以：**先用最简单的跑起来，别在选型上纠结太久。** 真正不可逆的决定只有一个——嵌入模型（见[模块 1 的警告](/01-local-llm/embeddings-rerank#怎么选嵌入模型)）。

## 接下来

- 存进去之后怎么捞得准 → [检索策略与重排](/07-rag-memory/retrieval)
- 存什么进去（chunk 和元数据设计）→ [文档解析与切分](/07-rag-memory/chunking)
- 不用向量库的完整实现 → [全本地 RAG 实战](/07-rag-memory/local-rag-stack)
- 别把服务裸奔到公网 → [模块 9 · 安全加固](/09-production/security)
- n8n 里怎么接向量库 → [n8n AI 节点体系](/04-workflow/n8n-ai-nodes)
