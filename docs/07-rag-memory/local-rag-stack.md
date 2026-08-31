# 全本地 RAG 实战

> **最后实测**：2026-08-31 · **对应版本**：Ollama `/api/embed` 与 `/api/chat`（字段取自官方 OpenAPI）· `llama-server` `/v1/rerank`（字段取自 llama.cpp `tools/server/README.md`）

一套**能直接抄下来跑**的最小 RAG：Ollama 做嵌入和生成，**不装任何向量数据库**，检索是 numpy 的一次矩阵乘法。四个文件、两百多行，覆盖了本模块前面讲的全部要点：结构感知切分、标题路径入嵌入、向量 + BM25 混合检索、RRF 融合、可选重排、带出处的提示词。

## 为什么不用向量库

[向量数据库选型](/07-rag-memory/vector-db#其实你可能不需要向量库)里论证过：几万条以内，暴力检索又快又准（召回率 100%），而且**你在早期真正需要迭代的是切分和检索策略，不是存储**。要迁到 Qdrant / pgvector 时，只有 `search.py` 里 `load()` 和 `dense` 两处需要改。

```
   docs/*.md ──索引──► rag.db（元数据+原文） + rag_vectors.npy（向量矩阵）
   提问 ──► 嵌入 ──┬──► 向量检索（numpy 点积）─┐
                   └──► BM25 检索（纯 Python）─┴─► RRF 融合
                        ──►（可选）重排 ──► Top-K ──► 带出处的提示词 ──► 生成
```

## 准备

拉两个模型（嵌入模型选型见[模块 1](/01-local-llm/embeddings-rerank#怎么选嵌入模型)）：

```bash
ollama pull bge-m3
```

```bash
ollama pull qwen3:8b
```

唯一的第三方依赖：

```bash
pip install numpy
```

嵌入模型只有几百 MB 到 1 GB，**让它常驻**能省掉每次检索的冷加载（见 [Ollama 进阶调优](/01-local-llm/ollama-advanced#keep-alive-模型驻留)）：

```bash
curl http://localhost:11434/api/embed -d '{"model":"bge-m3","input":"warmup","keep_alive":-1}'
```

::: tip 这两个模型的硬件账差一个数量级，别一起算
**`bge-m3` 那一半几乎不挑硬件。** 嵌入模型不到 1 GB，**4 GB 显存的入门卡跑得飞快**——而且建索引要跑成千上万次嵌入，这恰好是本地化最划算的一段。想为一张老显卡找用途，[这就是它最好的用途](/00-foundations/hardware-planning#诚实的结论)。

**`qwen3:8b` 那一半是硬门槛。** 8B 的 Q4 权重约 4.9 GB，**4 GB 显存装不下**，硬跑会卸载到内存、掉到个位数 tok/s。

装不下的话，别把 `CHAT_MODEL` 换成 3B 小模型——RAG 的生成环节要在几千字资料里精确引用、要在资料不足时**承认查不到**，这两件事恰好是小模型最不稳的地方，等于把整套系统的价值抽掉了。

**正确的降级是换掉生成那一端，不是换小模型**：把 `rag_lib.py` 的 `chat()` 指向一个 OpenAI 兼容的 `/v1/chat/completions`（改 3 行），嵌入、切分、检索、RRF 全部留在本地一个字不改。代价是**命中的那几段资料会出门**——仍然远好于把全部资料塞进长上下文。路由写法见[模块 2 · 模型路由与降级](/02-model-api/routing-fallback)。
:::

## `rag_lib.py`：共用部分

```python
"""本地 RAG 最小实现的共用部分：嵌入、切分、BM25、RRF。"""
import json, math, os, re, sqlite3, urllib.request
from collections import Counter

OLLAMA = os.environ.get("OLLAMA_HOST", "http://localhost:11434")
EMBED_MODEL = os.environ.get("EMBED_MODEL", "bge-m3")
CHAT_MODEL = os.environ.get("CHAT_MODEL", "qwen3:8b")
DB, VECS = "rag.db", "rag_vectors.npy"

def _post(path, payload, timeout=600):
    req = urllib.request.Request(OLLAMA + path, data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req, timeout=timeout))

def embed(texts):
    """批量嵌入。/api/embed 返回 L2 归一化向量，所以余弦相似度 = 点积。"""
    if isinstance(texts, str):
        texts = [texts]
    return _post("/api/embed", {"model": EMBED_MODEL, "input": texts,
                                "truncate": True})["embeddings"]

def chat(messages):
    return _post("/api/chat", {"model": CHAT_MODEL, "messages": messages,
                               "stream": False})["message"]["content"]

def split_markdown(text, max_chars=900, overlap=120):
    """按 Markdown 标题切节；超长的节再按空行递归切。返回 [(标题路径, 正文)]"""
    sections, heads, buf = [], [], []

    def flush():
        body = "\n".join(buf).strip()
        if body:
            sections.append((" > ".join(h for h in heads if h), body))

    for line in text.splitlines():
        m = re.match(r"^(#{1,6})\s+(.*)", line)
        if m:
            flush(); buf = []
            heads = heads[: len(m.group(1)) - 1] + [m.group(2).strip()]
        else:
            buf.append(line)
    flush()

    chunks = []
    for path, body in sections:
        if len(body) <= max_chars:
            chunks.append((path, body)); continue
        cur = ""
        for p in re.split(r"\n\s*\n", body):
            if cur and len(cur) + len(p) > max_chars:
                chunks.append((path, cur.strip()))
                cur = cur[-overlap:] + "\n\n" + p
            else:
                cur += ("\n\n" if cur else "") + p
        if cur.strip():
            chunks.append((path, cur.strip()))
    return chunks

def tokenize(s):
    """中文切成字符二元组，英文/数字/型号按词——兼顾精确匹配。"""
    toks = re.findall(r"[a-z0-9_.\-]+", s.lower())
    for run in re.findall(r"[一-鿿]+", s):
        toks += [run[i:i + 2] for i in range(len(run) - 1)] or [run]
    return toks

class BM25:
    def __init__(self, docs, k1=1.5, b=0.75):
        self.k1, self.b = k1, b
        self.docs = [tokenize(d) for d in docs]
        self.n = len(self.docs)
        self.len = [len(d) for d in self.docs]
        self.avg = (sum(self.len) / self.n) if self.n else 1.0
        self.tf = [Counter(d) for d in self.docs]
        df = Counter()
        for d in self.docs:
            df.update(set(d))
        self.idf = {t: math.log(1 + (self.n - c + 0.5) / (c + 0.5)) for t, c in df.items()}

    def search(self, query, top_k=30):
        q, scored = tokenize(query), []
        for i, tf in enumerate(self.tf):
            s = sum(self.idf[t] * tf[t] * (self.k1 + 1) /
                    (tf[t] + self.k1 * (1 - self.b + self.b * self.len[i] / (self.avg or 1)))
                    for t in q if t in tf)
            if s > 0:
                scored.append((i, s))
        scored.sort(key=lambda x: -x[1])
        return [i for i, _ in scored[:top_k]]

def rrf(rank_lists, k=60, weights=None):
    """倒数排名融合：只看排名不看分数，绕开「两路分数不可比」的问题。"""
    weights = weights or [1.0] * len(rank_lists)
    scores = {}
    for lst, w in zip(rank_lists, weights):
        for rank, doc_id in enumerate(lst, start=1):
            scores[doc_id] = scores.get(doc_id, 0.0) + w / (k + rank)
    return sorted(scores, key=scores.get, reverse=True)

def connect():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS chunks(
        id INTEGER PRIMARY KEY, source TEXT, heading TEXT, content TEXT, mtime REAL)""")
    return con
```

::: tip 中文 BM25 为什么用字符二元组
[检索策略](/07-rag-memory/retrieval#bm25-关键词检索)里说过中文 BM25 必须分词，否则整句变一个 token。这里没引入 jieba，而是把中文切成**相邻两字的二元组**（"核销周期" → `核销/销周/周期`）：比分词粗，但**零依赖、无词典维护、不会出现建索引和查询分词不一致**；英文和型号走另一条正则，`XR-2200` 保持完整。语料很专业时再换 jieba + 自定义词典，接口不用改。
:::

## `index.py`：建索引

```python
"""建索引：把一个目录下的 .md 切块、嵌入、存到 SQLite + .npy。可重复运行。"""
import os, pathlib, sys
import numpy as np
from rag_lib import DB, VECS, connect, embed, split_markdown

BATCH = 32

def main(root):
    files = sorted(pathlib.Path(root).rglob("*.md"))
    if not files:
        sys.exit(f"{root} 下没有 .md 文件")

    for p in (DB, VECS):                       # 幂等：每次全量重建
        if os.path.exists(p):
            os.remove(p)
    con = connect()

    rows, texts = [], []
    for f in files:
        raw = f.read_text(encoding="utf-8", errors="replace")
        if len(raw) < 20:
            print(f"⚠️  {f} 内容过少（{len(raw)} 字符），可能解析失败")
        for heading, body in split_markdown(raw):
            rows.append((str(f), heading, body, f.stat().st_mtime))
            # 关键：把标题路径拼进被嵌入的文本，孤立片段才检索得到
            texts.append(f"{heading}\n\n{body}" if heading else body)

    con.executemany(
        "INSERT INTO chunks(source,heading,content,mtime) VALUES(?,?,?,?)", rows)
    con.commit()

    vecs = []
    for i in range(0, len(texts), BATCH):      # 批量嵌入，别一条一条发
        vecs += embed(texts[i:i + BATCH])
        print(f"  嵌入 {min(i + BATCH, len(texts))}/{len(texts)}", end="\r")
    np.save(VECS, np.asarray(vecs, dtype=np.float32))
    print(f"\n✓ {len(files)} 个文件 → {len(rows)} 个块，维度 {len(vecs[0])}")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "./docs")
```

跑一次：

```bash
python index.py ./docs
```

三个设计点，都对应前面章节讲过的坑：

| 代码里的做法 | 对应的坑 |
| --- | --- |
| `texts.append(f"{heading}\n\n{body}")` | 孤立片段召不回来。见[切分 · 把标题路径拼进 chunk](/07-rag-memory/chunking#元数据-比切分本身更值钱) |
| `if len(raw) < 20: print("⚠️")` | 扫描件/解析失败会**静默**产生空块 |
| `BATCH = 32` 批量调用 | 逐条调用慢一个数量级 |

## `search.py`：混合检索

```python
"""检索：向量 + BM25 双路召回 → RRF 融合 →（可选）重排。"""
import json, os, sys, urllib.request
import numpy as np
from rag_lib import BM25, VECS, connect, embed, rrf

RERANK_URL = os.environ.get("RERANK_URL")      # 例：http://localhost:8081/v1/rerank
_cache = {}

def load():
    if not _cache:
        con = connect()
        rows = con.execute(
            "SELECT id,source,heading,content FROM chunks ORDER BY id").fetchall()
        _cache["rows"] = rows
        _cache["vecs"] = np.load(VECS)
        _cache["bm25"] = BM25([f"{r[2]} {r[3]}" for r in rows])
    return _cache

def rerank(query, docs, top_n):
    """llama-server 的 /v1/rerank：llama-server --reranking --embedding --pooling rank"""
    req = urllib.request.Request(
        RERANK_URL,
        data=json.dumps({"model": "rerank", "query": query,
                         "documents": docs, "top_n": top_n}).encode(),
        headers={"Content-Type": "application/json"})
    res = json.load(urllib.request.urlopen(req, timeout=120))["results"]
    key = "relevance_score" if "relevance_score" in res[0] else "score"
    res.sort(key=lambda r: -r[key])
    return [(r["index"], r[key]) for r in res[:top_n]]

def search(query, recall=30, top_k=5):
    c = load()
    qv = np.asarray(embed(query)[0], dtype=np.float32)
    # Ollama 返回归一化向量，点积即余弦相似度
    dense = list(np.argsort(-(c["vecs"] @ qv))[:recall])
    sparse = c["bm25"].search(query, top_k=recall)
    fused = rrf([dense, sparse])[: recall]

    if RERANK_URL and fused:
        docs = [c["rows"][i][3] for i in fused]
        return [(c["rows"][fused[i]], s) for i, s in rerank(query, docs, top_k)]
    return [(c["rows"][i], None) for i in fused[:top_k]]

if __name__ == "__main__":
    for row, score in search(" ".join(sys.argv[1:])):
        tag = f"{score:.3f}" if score is not None else "—"
        print(f"[{tag}] {row[1]} :: {row[2]}\n    {row[3][:120].replace(chr(10), ' ')}\n")
```

单独试检索（**先看检索对不对，再看生成对不对**）：

```bash
python search.py 报销大概多久能到账
```

想加重排的话，另起一个 llama-server（模型选型见[模块 1](/01-local-llm/embeddings-rerank#常见的本地重排模型)）：

```bash
llama-server -m ./bge-reranker-v2-m3.gguf --reranking --embedding --pooling rank --port 8081
```

然后设一个环境变量，`search.py` 会自动走重排：

```bash
export RERANK_URL=http://localhost:8081/v1/rerank
```

## `ask.py`：问答

```python
"""问答：检索 → 组装带出处的提示词 → 调本地模型生成。"""
import sys
from rag_lib import chat
from search import search

SYSTEM = """你只依据【资料】回答问题。
- 每条结论后用 [编号] 标注来源。
- 资料不足以回答时，直接说「资料中没有相关信息」，不要推测。
- 若多条资料互相矛盾，指出矛盾并列出各自出处。"""

def ask(question, top_k=5):
    hits = search(question, top_k=top_k)
    if not hits:
        return "资料中没有相关信息。", []
    blocks = [f"[{i}] 来源：{r[1]} :: {r[2]}\n{r[3]}"
              for i, (r, _) in enumerate(hits, 1)]
    user = "【资料】\n" + "\n\n".join(blocks) + f"\n\n【问题】\n{question}"
    return chat([{"role": "system", "content": SYSTEM},
                 {"role": "user", "content": user}]), hits

if __name__ == "__main__":
    answer, hits = ask(" ".join(sys.argv[1:]))
    print(answer)
    print("\n--- 引用 ---")
    for i, (r, _) in enumerate(hits, 1):
        print(f"[{i}] {r[1]} :: {r[2]}")
```

```bash
python ask.py 出差回来报销大概多久能到账
```

## 验证它真的在工作

跑通不等于跑对。三个必查项，**第三项最重要——它没通过的话，这套系统还不能给别人用**（见 [RAG 评估](/07-rag-memory/rag-eval#评测集怎么建)里的"无答案"类用例）：

| 查什么 | 怎么查 | 期望 |
| --- | --- | --- |
| **切分合理吗** | `sqlite3 rag.db "SELECT heading, substr(content,1,60) FROM chunks LIMIT 20"` | 每块是个完整语义单元，标题路径正确 |
| **混合检索有用吗** | 用一个精确标识符（型号、函数名）跑 `search.py` | 该文档排第一。**纯向量检索通常做不到** |
| **无答案时会不会编** | 问一个资料里明确没有的问题 | 回答"资料中没有相关信息" |

::: warning 这套实现刻意省掉了几样东西 —— 它是起点，不是成品
| 缺什么 | 什么时候必须补 | 去哪补 |
| --- | --- | --- |
| **增量索引** | 文档多到全量重建太慢 | 用 `mtime` 做增量，表里已经存了 |
| **PDF / DOCX 解析** | 资料不只是 Markdown | [文档解析与切分](/07-rag-memory/chunking) |
| **权限过滤** | 多用户 | 加元数据列，检索前先过滤候选集 |
| **分数阈值** | 想让它在没命中时闭嘴 | 开重排后按 `relevance_score` 截断 |
| **多轮指代补全** | 做成对话式 | [检索策略](/07-rag-memory/retrieval#查询改写与扩展) |
| **评测集** | **改任何参数之前** | [RAG 评估](/07-rag-memory/rag-eval) |

最后一行是真的：**没有评测集，你改了 `max_chars=900` 之后不会知道是变好了还是变坏了。**
:::

**最值得推荐的下一步是"包成 Agent 的一个工具"**：把 `search()` 暴露成 `search_docs`，让模型自己决定要不要检索——这比每轮强制检索省 token，也避开了"用户说你好也检索五段文档"的蠢事。见[什么该做成工具](/06-mcp/tools-vs-scripts)。

## 接下来

- 资料不是 Markdown → [文档解析与切分](/07-rag-memory/chunking)
- 检索还不够准 → [检索策略与重排](/07-rag-memory/retrieval)
- 数据量上来了要换存储 → [向量数据库选型](/07-rag-memory/vector-db)
- 改参数之前先建这个 → [RAG 评估](/07-rag-memory/rag-eval)
- 嵌入 / 重排模型怎么选 → [模块 1 · 嵌入与重排模型](/01-local-llm/embeddings-rerank)
- 做成 Agent 的工具 → [模块 6 · 手写一个 MCP Server](/06-mcp/build-server)
