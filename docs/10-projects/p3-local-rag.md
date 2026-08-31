# 项目三 · 私有知识库问答

> **最后更新**：2026-08-31 · 本页在 [模块 7 · 全本地 RAG 实战](/07-rag-memory/local-rag-stack) 的四个脚本之上做产品化，不重写它们

## 这个项目做什么

把[模块 7 那套两百行的最小 RAG](/07-rag-memory/local-rag-stack)，变成**你和家人/同事每天真的会用的东西**：

- 文档变了自己重建索引，**不用每次全量跑**
- 有个网页能问，手机上也能问
- 不同的人只能查到自己该看的那部分
- 改任何参数之前，有一套评测集告诉你是变好还是变坏

全程本地：Ollama 做嵌入和生成，SQLite 存索引，**一个字节都不出你的机器**。显存不够跑生成模型的话还有一个降级组合——[嵌入留本地、生成走 API](#显存不够时-嵌入留本地-生成走-api)，检索代码一行不改。

```
   ~/kb/                                  你在浏览器 / Telegram 里问
   ├── public/                                     │
   │   ├── 员工手册.md         ┐                    ▼
   │   └── 报销制度.md         │            ┌──────────────┐
   ├── private/hr/            │   增量索引  │  混合检索     │
   │   └── 薪酬带宽.md         ├──────────▶ │  向量 + BM25  │
   └── private/finance/       │            │  → RRF 融合   │
       └── 预算表.md           ┘            └──────┬───────┘
                                                  │  权限过滤后的候选集
   改了一个文件？                                    ▼
   python index_inc.py ~/kb    → 3 秒        带出处的回答
   （不是 3 分钟）
```

## 前置要求

| 项 | 要求 |
| --- | --- |
| **机器** | 16 GB 内存起。**嵌入环节对显卡要求很低**：4 GB 显存就够，这正是入门卡最好的用途。生成环节另算，见下 |
| **模型** | 本机 [Ollama](/01-local-llm/ollama)，已拉 `bge-m3`（嵌入）。生成模型按显存挑——**8B 的 Q4 约 4.9 GB，4 GB 显存装不下**，见下 |
| **依赖** | Python 3.10+ 和 `numpy`。**没有别的** |
| **已完成模块** | [模块 7](/07-rag-memory/) 全部，尤其是[全本地 RAG 实战](/07-rag-memory/local-rag-stack)必须已经跑通 |
| **资料** | 一批 Markdown。不是 Markdown 的先看[文档解析与切分](/07-rag-memory/chunking) |
| **预计耗时** | 6–8 小时。其中建评测集和调检索占一大半 |
| **月成本** | 全本地时 **0**。生成走云端 API 的话按提问量算，通常每月几毛到几块 |

::: danger 上一章的四个脚本必须先跑通
这一页是在 `rag_lib.py` / `index.py` / `search.py` / `ask.py` 之上改，不是从零开始。

如果你还没在自己的资料上跑通那四个脚本、没验证过"精确标识符能被检索到"和"没答案时会拒答"这两条，**回去先跑通**。在一个检索质量未知的底座上加 Web 界面和权限，你会分不清是权限逻辑错了还是检索本来就不准。
:::

### 显存不够时：嵌入留本地，生成走 API

**这个项目是两段，对硬件的要求差一个数量级，别把它们捆在一起算。**

| 环节 | 跑什么 | 显存 | 4 GB 卡上的现实 |
| --- | --- | --- | --- |
| **索引 + 检索** | `bge-m3` 嵌入模型（约 1 GB） | 很低 | ✅ **完全可行，而且这是入门卡最划算的用途**——建索引要跑成千上万次嵌入，走 API 的话这笔钱最疼 |
| **生成** | 对话模型，读 5 段资料后作答 | 高 | ❌ 装得下的只有 3B 级模型，**长上下文引用和拒答这两件事它做不稳** |

RAG 的生成环节恰好踩在小模型最弱的地方：它要在几千字资料里精确引用、要在资料不足时**承认查不到**而不是顺嘴编。3B 模型在这两件事上会明显掉链子，而这套系统的全部价值就建立在它们之上。

所以 4 GB 显存的正确组合是：**嵌入和检索留本地（数据不出门的那一半在这里）、生成指向云端 API**。检索代码一个字都不用改，只改 `rag_lib.py` 的 `chat()`——把它指向 OpenAI 兼容的 `/v1/chat/completions` 即可，见[模块 2 · 模型路由与降级](/02-model-api/routing-fallback)。

代价要认下来：**命中的那几段资料会出门**（不是全部资料，这仍然比长上下文直接塞好得多）。真的一个字节都不能出门，那就是[硬件规划](/00-foundations/hardware-planning#第四步-演进路线-第二台买什么)里"该买卡了"的场景之一——需要的是 16 GB 起、24 GB 舒服。

## 先想清楚：要不要 RAG

这个问题必须在动手之前回答，因为**有相当一部分场景，直接把文档塞进长上下文更划算**。

| | 长上下文直接塞 | RAG |
| --- | --- | --- |
| **搭建成本** | 几乎为零 | 半天到一天 |
| **每次提问的成本** | 全部资料的 token × 每次提问 | 固定几 K token |
| **资料规模** | 受窗口限制，而且**塞得越满，模型对其中任一段的利用率越低** | 几乎无上限 |
| **更新资料** | 换个文件就行 | 要重建索引（做完增量之后是几秒） |
| **能不能给出处** | 靠模型自觉，不可靠 | **检索结果本身就是出处** |
| **私密性（用云端模型时）** | 全部资料每次都出门 | 只有命中的几段出门 |
| **"资料里没有"** | 倾向于硬答 | 检索为空时可以直接拒答 |
| **能不能做权限** | 做不了，要么全给要么不给 | 检索前过滤候选集 |

**判断线**：资料总量在几万字以内、不常变、只有你自己用、且你用的是长上下文模型 —— **直接塞，别搞 RAG**。

只要满足下面任何一条，就该上 RAG：**资料超过十几万字** / **需要出处** / **资料每天在变** / **多个人用且要分权限** / **不能出门**。

这个项目假设你至少满足其中两条。为什么"塞得多"效果会掉头向下（context rot），见[上下文工程](/03-prompting/context-engineering)。

## 架构

```
  ┌──────────────────────────────────────────────────────────────┐
  │  索引侧（离线，改文件时跑）                                      │
  │                                                              │
  │   ~/kb/**/*.md                                               │
  │        │                                                     │
  │   [index_inc.py]  比对 files 表里的 mtime                     │
  │        ├─ 新文件 → 切分 → 嵌入 → 入库                          │
  │        ├─ 改过的 → 删旧块 → 重新切分嵌入 → 入库                 │
  │        ├─ 没变的 → 跳过（这是"增量"的全部意义）                  │
  │        └─ 磁盘上没了 → 从索引里下架                            │
  │        │                                                     │
  │        ▼                                                     │
  │   rag.db（SQLite）                                            │
  │     chunks: id · source · heading · content · mtime           │
  │             · vec(BLOB) · acl                                 │
  │     files:  path · mtime · n_chunks · acl                     │
  └──────────────────────────────┬───────────────────────────────┘
                                 │
  ┌──────────────────────────────▼───────────────────────────────┐
  │  检索侧（在线）                                                │
  │                                                              │
  │   search(query, groups=[...])                                │
  │     ① 按 acl 过滤候选集     ← 权限在这里做，不在提示词里          │
  │     ② 向量检索（numpy 点积） ┐                                 │
  │     ③ BM25 检索             ├→ RRF 融合 → Top-K              │
  │     ④ （可选）重排           ┘                                 │
  │        │                                                     │
  │   ask() → 带出处的提示词 → Ollama 生成                          │
  └──────────────────────────────┬───────────────────────────────┘
                                 │
             ┌───────────────────┼───────────────────┐
             ▼                   ▼                   ▼
      [serve.py 网页]     [n8n → Telegram]     [MCP Server]
      127.0.0.1:8088      手机上问              给 Agent 当工具
```

## 分步搭建

### 第 1 步 · 确认底座还在

```bash
python search.py 一个你知道答案的问题
```

**验收点**：返回的前三条里，至少有一条是你预期的那个文档。不是的话，先回[检索策略与重排](/07-rag-memory/retrieval)调检索，别往下走。

### 第 2 步 · 改成增量索引

上一章的 `index.py` 每次跑都删库重建。文档几十个时无所谓，几百个时就要等好几分钟——**而"等几分钟"这件事，会让你不愿意改文档**。

问题出在存储：向量存在一个 `rag_vectors.npy` 里，靠**行顺序**和数据库对齐。删掉中间一行，对齐就崩了。

解法是**把向量存进数据库，和它的块绑在一起**。改三个地方。

#### 2.1 换掉 `rag_lib.py` 里的 `connect()`

```python
def connect():
    con = sqlite3.connect(DB)
    con.execute("""CREATE TABLE IF NOT EXISTS chunks(
        id INTEGER PRIMARY KEY, source TEXT, heading TEXT, content TEXT,
        mtime REAL, vec BLOB, acl TEXT DEFAULT 'public')""")
    con.execute("CREATE INDEX IF NOT EXISTS idx_chunks_source ON chunks(source)")
    con.execute("""CREATE TABLE IF NOT EXISTS files(
        path TEXT PRIMARY KEY, mtime REAL, n_chunks INTEGER,
        acl TEXT DEFAULT 'public')""")
    return con
```

**表结构变了，老的 `rag.db` 要删掉重建一次。** 之后再也不用全量重建。

#### 2.2 新建 `index_inc.py`

```python
"""增量索引：只处理变过的文件，磁盘上删掉的同步下架。可反复运行。"""
import pathlib, sys
import numpy as np
from rag_lib import connect, embed, split_markdown

BATCH = 32

def acl_of(path, root):
    """按目录决定可见性：private/hr/xx.md → 'hr'，其余 'public'。"""
    parts = path.relative_to(root).parts
    return parts[1] if len(parts) >= 2 and parts[0] == "private" else "public"

def reindex_file(con, f, root):
    raw = f.read_text(encoding="utf-8", errors="replace")
    chunks = split_markdown(raw)
    if not chunks:
        print(f"⚠️  {f} 切不出任何块，跳过")
        return 0
    texts = [f"{h}\n\n{b}" if h else b for h, b in chunks]
    vecs = []
    for i in range(0, len(texts), BATCH):
        vecs += embed(texts[i:i + BATCH])
    mtime, acl = f.stat().st_mtime, acl_of(f, root)
    con.execute("DELETE FROM chunks WHERE source = ?", (str(f),))
    con.executemany(
        "INSERT INTO chunks(source,heading,content,mtime,vec,acl) VALUES(?,?,?,?,?,?)",
        [(str(f), h, b, mtime, np.asarray(v, dtype=np.float32).tobytes(), acl)
         for (h, b), v in zip(chunks, vecs)])
    con.execute(
        "INSERT INTO files(path,mtime,n_chunks,acl) VALUES(?,?,?,?) "
        "ON CONFLICT(path) DO UPDATE SET mtime=excluded.mtime, "
        "n_chunks=excluded.n_chunks, acl=excluded.acl",
        (str(f), mtime, len(chunks), acl))
    return len(chunks)

def main(root_arg):
    root = pathlib.Path(root_arg).resolve()
    con = connect()
    known = dict(con.execute("SELECT path, mtime FROM files"))
    on_disk = {str(p): p for p in root.rglob("*.md")}

    added = changed = removed = 0
    for path, f in sorted(on_disk.items()):
        if path not in known:
            reindex_file(con, f, root); added += 1
        elif abs(known[path] - f.stat().st_mtime) > 1e-6:
            reindex_file(con, f, root); changed += 1

    for path in known.keys() - on_disk.keys():
        con.execute("DELETE FROM chunks WHERE source = ?", (path,))
        con.execute("DELETE FROM files WHERE path = ?", (path,))
        removed += 1

    con.commit()
    total = con.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
    print(f"✓ 新增 {added} · 更新 {changed} · 下架 {removed} · 当前共 {total} 块")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "./kb")
```

跑一次：

```bash
python index_inc.py ~/kb
```

#### 2.3 让 `search.py` 从数据库读向量

替换 `load()`，同时把权限过滤一起做了（下一步就用得上）：

```python
def load(groups=None):
    """groups=None 表示不限权限（本地单人用）。缓存按权限组合分开。"""
    key = tuple(sorted(groups)) if groups else ("*",)
    if key in _cache:
        return _cache[key]
    con = connect()
    if groups:
        qs = ",".join("?" * len(groups))
        rows = con.execute(
            f"SELECT id,source,heading,content,vec FROM chunks "
            f"WHERE acl IN ({qs}) ORDER BY id", tuple(groups)).fetchall()
    else:
        rows = con.execute(
            "SELECT id,source,heading,content,vec FROM chunks ORDER BY id").fetchall()
    if not rows:
        _cache[key] = {"rows": [], "vecs": None, "bm25": None}
    else:
        vecs = np.frombuffer(b"".join(r[4] for r in rows),
                             dtype=np.float32).reshape(len(rows), -1)
        _cache[key] = {"rows": rows, "vecs": vecs,
                       "bm25": BM25([f"{r[2]} {r[3]}" for r in rows])}
    return _cache[key]
```

`search()` 的签名加一个参数，其余不变：

```python
def search(query, recall=30, top_k=5, groups=None):
    c = load(groups)
    if not c["rows"]:
        return []
    qv = np.asarray(embed(query)[0], dtype=np.float32)
    dense = list(np.argsort(-(c["vecs"] @ qv))[:recall])
    sparse = c["bm25"].search(query, top_k=recall)
    fused = rrf([dense, sparse])[:recall]
    if RERANK_URL and fused:
        docs = [c["rows"][i][3] for i in fused]
        return [(c["rows"][fused[i]], s) for i, s in rerank(query, docs, top_k)]
    return [(c["rows"][i], None) for i in fused[:top_k]]
```

**验收点**，三条：

1. 跑两次 `index_inc.py`，第二次输出 `新增 0 · 更新 0 · 下架 0`，并且**几乎瞬间返回**
2. 改一个文件的内容再跑，输出 `更新 1`，且改动内容能被检索到
3. 删一个文件再跑，输出 `下架 1`，且这个文件的内容**再也检索不到**

第 3 条是最容易漏做的。**"删了但还能搜到"在权限场景下是事故**——你把一份文件从共享目录里撤下来，结果它还在索引里躺着。

### 第 3 步 · 权限过滤

上一步的 `load(groups)` 已经把机制做好了：**按 `acl` 过滤候选集，然后在过滤后的集合上建检索索引**。

调用方传自己的组：

```python
search("薪酬带宽是多少", groups=["public", "hr"])
```

::: danger 权限必须做在检索层，不能做在提示词里
见过的错误做法：把全部资料检索出来，然后在系统提示词里写"如果用户不是 HR，不要透露薪酬信息"。

**这是纸糊的。** 一次提示注入、一次模型的判断失误、一次多轮对话里的指代混乱，内容就出去了。而且你事后查日志会发现：模型确实"看到"了它不该看的东西，只是这一次恰好没说出来。

正确的位置是 `WHERE acl IN (...)`：**不该看的内容根本没有进入这次请求**。模型无法泄露它没收到的东西。

三条推论：

1. 目录结构就是权限模型，**放错目录 = 授错权**。加一个巡检脚本定期核对 `files` 表里的 `acl` 和目录是否一致
2. **回答里的出处也要过滤**——只列检索命中的那几条，别把"另外还有 3 条你没权限看的结果"这种信息漏出去
3. 谁属于哪些组，**存在这套系统之外**（环境变量、n8n 的 Data Table、你的账号系统），别让调用方自己声明
:::

::: warning 这种做法的代价：每种权限组合各建一份索引
`load()` 按 `groups` 缓存，意味着 `["public"]` 和 `["public","hr"]` 会各建一份 BM25 索引和一份向量矩阵，都常驻内存。

几个组、几万块的规模下这完全不是问题（几万条向量矩阵也就几百 MB）。**组合数上去了才需要换方案**——那时候的正确方向是上带元数据过滤的向量库（[向量数据库选型](/07-rag-memory/vector-db)），而不是改成"检索完再过滤"。

"检索完再过滤"是个陷阱：Top-30 里可能全是你没权限看的，过滤完剩 0 条，而**你有权限看的那条排在第 31 位**。用户看到的是"查不到"，实际是被截断了。要走这条路就必须把 `recall` 开得很大，而那又会拖慢重排。
:::

**验收点**：用 `groups=["public"]` 问一个只有 `private/hr/` 里才有答案的问题。期望回答是"资料中没有相关信息"，**并且出处列表是空的**。

### 第 4 步 · 一个能用的网页

一个文件、纯标准库、不到 70 行。放在 `serve.py`：

```python
"""最小问答界面：python serve.py，然后开 http://127.0.0.1:8088"""
import json, os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from ask import ask

BIND = os.environ.get("RAG_BIND", "127.0.0.1")
PORT = int(os.environ.get("RAG_PORT", "8088"))
GROUPS = os.environ.get("RAG_GROUPS", "public").split(",")

PAGE = """<!doctype html><meta charset=utf-8><title>知识库</title>
<style>
body{font:16px/1.7 system-ui,sans-serif;max-width:48rem;margin:3rem auto;padding:0 1rem}
input{width:100%;padding:.7rem;font-size:1rem;box-sizing:border-box}
#a{white-space:pre-wrap;margin:1.5rem 0}
ol{color:#777;font-size:.9rem}
</style>
<h1>知识库</h1>
<input id=q placeholder="问点什么，回车提交" autofocus>
<div id=a></div><ol id=s></ol>
<script>
const q=document.getElementById('q'),a=document.getElementById('a'),s=document.getElementById('s');
q.addEventListener('keydown',async e=>{
  if(e.key!=='Enter'||!q.value.trim())return;
  a.textContent='检索中…';s.innerHTML='';
  const r=await fetch('/api/ask',{method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({question:q.value})});
  const d=await r.json();
  a.textContent=d.answer||('出错：'+(d.error||'未知'));
  (d.sources||[]).forEach(x=>{
    const li=document.createElement('li');li.textContent=x;s.append(li);});
});
</script>"""

class Handler(BaseHTTPRequestHandler):
    def _send(self, code, body, ctype="application/json"):
        b = body.encode() if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def do_GET(self):
        self._send(200, PAGE, "text/html") if self.path == "/" \
            else self._send(404, '{"error":"not found"}')

    def do_POST(self):
        if self.path != "/api/ask":
            return self._send(404, '{"error":"not found"}')
        n = int(self.headers.get("Content-Length") or 0)
        if n > 8192:
            return self._send(413, '{"error":"question too long"}')
        try:
            question = json.loads(self.rfile.read(n))["question"]
            answer, hits = ask(question, groups=GROUPS)
            self._send(200, json.dumps(
                {"answer": answer,
                 "sources": [f"{r[1]} :: {r[2]}" for r, _ in hits]},
                ensure_ascii=False))
        except Exception as exc:
            self._send(500, json.dumps({"error": str(exc)}, ensure_ascii=False))

    def log_message(self, *args):
        pass          # 不打访问日志：提问内容不该落盘

if __name__ == "__main__":
    print(f"http://{BIND}:{PORT}  可见范围 {GROUPS}")
    ThreadingHTTPServer((BIND, PORT), Handler).serve_forever()
```

`ask()` 也要把 `groups` 透传下去——在它的 `search(...)` 调用上加一个参数就行。

::: danger 这个服务没有任何鉴权，默认只绑 127.0.0.1，别改
`BIND` 默认是 `127.0.0.1`，任何人从网络上都碰不到它。**这不是省事，这是它唯一的防线。**

想在手机上或另一台机器上用，**不要改成 `0.0.0.0`**，用 Tailscale 把它代理出去：

```bash
tailscale serve 8088
```

这样它拿到一个 HTTPS 地址，只有你的 tailnet 成员能访问，而且受 [ACL](/08-fleet/networking) 约束。改 `0.0.0.0` 则意味着**你局域网里的任何设备**——包括那台你早就忘了密码的智能插座——都能查你的私有资料。

另一个坑：**n8n 跑在 Docker 里时，容器内的 `127.0.0.1` 是容器自己**，不是宿主机。让 n8n 调这个服务，要么用 `host.docker.internal`，要么让服务绑到 tailnet 地址上。
:::

**验收点**：浏览器打开能问能答，出处列表非空；`curl` 从另一台机器直连 `<局域网IP>:8088` **连不上**。

### 第 5 步 · 接进 Telegram

网页解决了"在电脑前"，Telegram 解决了"在任何地方"。两条路：

| 路线 | 怎么做 | 什么时候选 |
| --- | --- | --- |
| **A. n8n 转发** | Telegram Trigger → HTTP Request 调 `/api/ask` → 回消息 | **推荐**。四个节点，权限组从 Telegram 用户 ID 映射，可审计 |
| **B. 做成 Agent 的工具** | 包成 MCP Server，挂给[项目一](/10-projects/p1-personal-assistant)的助理 | 想让 Agent **自己决定**要不要查知识库时 |

路线 A 的工作流：

```
[Telegram Trigger]  Restrict to User IDs = 白名单
        ↓
[Data Table] 按 telegram user id 查这个人属于哪些组
        ↓
[IF] 查到了吗 → 否 → 回"未授权"并记日志
        ↓ 是
[HTTP Request] POST http://<rag 服务地址>/api/ask
        Body: {"question": "...", "groups": [...]}
        Timeout 60000 · Retry On Fail
        ↓
[Telegram] 回答 + 出处
```

**权限组从 Data Table 查，不从消息里取。** 这是第 3 步那条铁律的延续：让调用方声明自己的权限，等于没有权限。

路线 B 的价值在于**它变成 Agent 可选的一个工具**，而不是每轮强制检索——用户说"你好"的时候不会白白检索五段文档。把 `search()` 暴露成一个 `search_docs` 工具的做法见[手写一个 MCP Server](/06-mcp/build-server)，什么该做成工具见[工具 vs 脚本](/06-mcp/tools-vs-scripts)。

**验收点**：手机上问一个问题，60 秒内收到带出处的回答；用一个不在白名单里的账号问，无响应且 n8n 执行历史里有拒绝记录。

### 第 6 步 · 建评测集

**这一步没有捷径，也不能跳过。**

到这里为止，你对"它准不准"的全部认知来自随手试的几个问题。而你接下来一定会想调切分长度、调 Top-K、换嵌入模型、加重排——**没有评测集，你改完只是换了一种错法，而且你不会知道**。

`evalset.jsonl`，一行一条，三十条起步：

```json
{"q": "出差住宿费标准是多少", "source": "差旅报销制度.md"}
{"q": "XR-2200 的额定功率", "source": "设备手册-XR2200.md"}
{"q": "公司提供免费午餐吗", "expect": "none"}
```

两类用例都要有：**有答案的**（检查召回）和**没答案的**（检查会不会编）。后者常被忽略，但它才是"能不能给别人用"的分界线。

`eval.py`：

```python
"""评测：检索召回率 + 无答案时是否拒答。用法：python eval.py evalset.jsonl"""
import json, sys
from search import search
from ask import ask

def main(path):
    cases = [json.loads(l) for l in open(path, encoding="utf-8") if l.strip()]
    hit = n_ans = refuse = n_none = 0
    for c in cases:
        if c.get("expect") == "none":
            n_none += 1
            answer, _ = ask(c["q"])
            ok = "没有相关信息" in answer
            refuse += ok
            if not ok:
                print(f"✗ 应拒答却回答了：{c['q']}\n    {answer[:80]}")
        else:
            n_ans += 1
            rows = [r for r, _ in search(c["q"], top_k=5)]
            ok = any(c["source"] in r[1] for r in rows)
            hit += ok
            if not ok:
                top3 = " | ".join(r[1].split("/")[-1] for r in rows[:3])
                print(f"✗ 未召回 {c['source']}：{c['q']}\n    实际前三：{top3}")
    print(f"\n召回率 {hit}/{n_ans}   拒答率 {refuse}/{n_none}")

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "evalset.jsonl")
```

```bash
python eval.py evalset.jsonl
```

::: tip 把这个数字记下来，每次改参数前后各跑一遍
第一次跑出来的数字不重要，**变化才重要**。

调 `max_chars` 从 900 到 600、开重排、换嵌入模型——每做一次改动跑一遍，你会很快建立起"哪些旋钮真的有用"的判断。实测经验是：**加重排的收益通常大于调切分参数**，而换更大的生成模型对召回率**毫无帮助**（那是检索环节的问题）。

评测集怎么扩、还该测什么维度，见 [RAG 评估](/07-rag-memory/rag-eval)。
:::

**验收点**：召回率 ≥ 80%，拒答率 100%。**拒答率必须是 100%**——一个会编答案的知识库，比没有知识库更危险。

### 第 7 步 · 让它一直活着

两件事：索引自动更新，服务自动重启。

索引更新最省事的方式是定时跑增量（因为增量脚本在没变化时几乎零开销）：

```bash
*/10 * * * * cd /home/you/rag && /usr/bin/python3 index_inc.py /home/you/kb >> /var/log/rag-index.log 2>&1
```

服务用 systemd 守护（Linux）或 launchd（macOS）。写法参考 [OpenClaw 运维 · 装成系统服务](/05-agent/openclaw-ops)那一节的思路，`Restart=always` 别忘。

**验收点**：改一个文档，10 分钟内不重启服务就能问到新内容；`kill` 掉服务进程，30 秒内自己起来。

## 验收清单

索引：

- [ ] 连跑两次增量，第二次全 0 且瞬间返回
- [ ] 改文件 → 新内容可检索
- [ ] 删文件 → 旧内容**检索不到**
- [ ] 空文件、超大文件、非 UTF-8 文件不会让脚本崩

检索质量：

- [ ] 用精确标识符（型号、函数名、编号）搜，目标文档排第一
- [ ] 评测集召回率 ≥ 80%
- [ ] 评测集拒答率 **100%**
- [ ] 回答里每条结论都带 `[编号]`，编号能对上出处列表

权限：

- [ ] `groups=["public"]` 查不到 `private/` 里的内容
- [ ] 权限组来自服务端配置或 Data Table，**不来自调用方声明**
- [ ] 出处列表里不会出现无权限的文档名

可用性：

- [ ] 网页能问能答
- [ ] 手机上（Telegram 或 tailnet 上的网页）能问能答
- [ ] 服务默认绑 127.0.0.1，局域网直连不上
- [ ] 服务挂掉能自己起来
- [ ] 索引定时更新

## 常见问题

::: details 增量索引之后，检索结果变了
正常。全量重建时 `chunks.id` 从 1 连续排；增量之后 id 有洞、顺序也不同，BM25 的语料集合略有差异，融合排名会有微小变化。

**但如果变化很大，说明有 bug。** 查两件事：`load()` 里的 `ORDER BY id` 有没有丢（向量矩阵和 rows 必须严格同序），以及 `np.frombuffer(...).reshape(len(rows), -1)` 的维度对不对——某个块的向量维度不一致时，reshape 会失败或悄悄错位。

排查命令：

```bash
sqlite3 rag.db "SELECT COUNT(DISTINCT length(vec)) FROM chunks"
```

结果必须是 `1`。不是的话，说明索引里混了不同嵌入模型产生的向量——**换过嵌入模型就必须全量重建**。
:::

::: details 文档不是 Markdown 怎么办
`split_markdown` 靠标题切分，对纯文本和 PDF 转出来的文本效果很差。

务实的路线是**在入库前统一转成 Markdown**，而不是给每种格式写一套切分逻辑：PDF / DOCX / HTML → Markdown → 走同一条流水线。转换质量决定一切，PDF 尤其是重灾区（双栏、表格、扫描件），详见[文档解析与切分](/07-rag-memory/chunking)。

加一条护栏：转换后的文件小于 200 字符就告警。**扫描件解析失败会静默产生空文件**，然后你有一个索引里躺着但永远搜不到的文档。
:::

::: details 想让它记住上下文，做成多轮对话
先想清楚要的是哪一种：

| 需求 | 解法 |
| --- | --- |
| "它刚说的那条，展开讲讲" | 把上一轮的**检索结果**带进这一轮，不用重新检索 |
| "那这个呢" 这类指代 | 用上一轮对话做**查询改写**，再拿改写后的查询去检索 |
| 记住"我是财务部的" | 这是**用户属性**，存在会话之外（见第 3 步），不该靠对话记忆 |

第 2 条是关键：**直接拿"那这个呢"去做向量检索，一定检索不到任何东西**。做法见[检索策略 · 查询改写与扩展](/07-rag-memory/retrieval)。

第 3 条是安全问题：**权限绝不能从对话里推断**。
:::

::: details 资料涨到几十万块之后
暴力检索的分水岭大约在几万到十几万块之间，取决于你的 CPU 和向量维度。超过之后：

1. 先量一下到底慢在哪——多半是**嵌入查询的那一次 Ollama 调用**，不是矩阵乘法。让嵌入模型常驻（`keep_alive: -1`）能解决大半
2. 还慢就换带索引的向量库（[向量数据库选型](/07-rag-memory/vector-db)）。只有 `load()` 和 `search()` 里的 dense 那一路要改，**其余全部不动**——这是当初不用向量库的设计留下的余地
3. BM25 那一路也会变慢，届时换成 SQLite 的 FTS5

**别在没量之前先换。** 换向量库会让你多一个要运维的组件、多一处备份、多一类故障。
:::

::: details 多个人同时问会不会打架
`serve.py` 用的是 `ThreadingHTTPServer`，并发请求没问题。真正的瓶颈在 Ollama：**默认它一次只跑一个请求**，第二个人要排队。

三个层次的解法：并发不高就这么用（排几秒没人在意）；调 Ollama 的并行参数（[Ollama 进阶调优](/01-local-llm/ollama-advanced)）；再高就上 [vLLM / SGLang](/01-local-llm/vllm-sglang)。

顺带：`_cache` 是进程级的全局字典，多线程读没问题，但**索引更新后不会失效**。加个简单的处理——`load()` 里比对 `files` 表的最大 mtime，变了就清缓存。
:::

## 可以怎么扩展

| 扩展 | 做什么 | 去哪学 |
| --- | --- | --- |
| **加重排** | 召回率提升最明显的单项改动 | [嵌入与重排模型](/01-local-llm/embeddings-rerank) |
| **做成 MCP 工具** | 让 Agent 自己决定要不要查 | [手写一个 MCP Server](/06-mcp/build-server) |
| **自动入库** | [项目二](/10-projects/p2-monitor-alert)推过的信息自动进知识库 | 复用 `index_inc.py` |
| **结构化知识** | 关系型问题（"谁负责哪个项目"）向量检索答不好 | [GraphRAG](/07-rag-memory/graphrag) |
| **长期记忆** | 让它记住你的偏好，而不只是资料 | [Agent 长期记忆](/07-rag-memory/agent-memory) |
| **批量重建到多机** | 几十万文档的重建，一台跑太久 | [项目五](/10-projects/p5-agent-fleet) |

## 接下来

- [项目四 · 内容生产流水线](/10-projects/p4-content-pipeline) — 下一个难度，多阶段 + 人工关卡
- [RAG 评估](/07-rag-memory/rag-eval) — 评测集怎么做扎实
- [检索策略与重排](/07-rag-memory/retrieval) — 投入产出比最高的一章
- [全本地 RAG 实战](/07-rag-memory/local-rag-stack) — 这一页改的就是它
- [模块 10 导读](/10-projects/) — 看看五个项目的全貌
