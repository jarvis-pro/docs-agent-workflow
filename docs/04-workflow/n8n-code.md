# Code 节点

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

节点搞不定的时候写代码。但 n8n 2.0 把 Code 节点的执行架构整个换了一遍——**所有代码现在都跑在 task runner 里**，Python 从 Pyodide 换成了原生 Python 且**写法不兼容**。老教程在这一章的失效率最高。

## 先问一句：真的需要 Code 节点吗

| 需求 | 更好的做法 |
| --- | --- |
| 改字段名、加字段、删字段 | **Edit Fields (Set)** 节点 |
| 把嵌套数组摊平成多个 item | **Split Out** 节点 |
| 把多个 item 收成一个 | **Aggregate** 节点 |
| 分组统计、求和、计数 | **Summarize** 节点 |
| 过滤 | **Filter** 节点 |
| 排序 / 取前 N | **Sort** / **Limit** 节点 |
| 去重 | **Remove Duplicates** 节点 |
| 发 HTTP 请求 | **HTTP Request** 节点（Code 节点里发不了） |
| 读写文件 | **Read/Write Files from Disk** 节点（Code 节点里读不了） |
| 复杂的数据变换、自定义算法、调用某个库 | ✅ Code 节点 |

用内置节点的好处不只是省事：**它们自动维护 [item linking](/04-workflow/n8n-data)**，而 Code 节点里你得自己管 `pairedItem`。

## 两种模式

| 模式 | 代码跑几次 | 拿到什么 |
| --- | --- | --- |
| **Run Once for All Items**（默认） | 一次 | 全部 item 的数组 |
| **Run Once for Each Item** | 每个 item 一次 | 单个 item |

一般用默认模式：一次拿到全部数据，自己 `map`，性能也好。逐项模式适合"每条数据的处理逻辑较重且互不相关"。

## JavaScript

跑在 Node.js 上，支持 `async`/`await`、Promise、`console.log`（输出到浏览器控制台）。

全量模式：

```javascript
const items = $input.all();

return items.map((item) => ({
  json: {
    id: item.json.id,
    fullName: `${item.json.firstName} ${item.json.lastName}`,
    processedAt: new Date().toISOString(),
  },
  pairedItem: { item: items.indexOf(item) },
}));
```

逐项模式：

```javascript
const name = $input.item.json.name;
$input.item.json.slug = name.toLowerCase().replace(/\s+/g, '-');
return $input.item;
```

### 能用的内置

表达式里的那套 <code v-pre>$</code> 变量在 Code 节点里基本都能用：<code v-pre>$input</code>、<code v-pre>$('节点名')</code>、<code v-pre>$json</code>（仅逐项模式）、<code v-pre>$execution</code>、<code v-pre>$workflow</code>、<code v-pre>$now</code>、<code v-pre>$runIndex</code>、<code v-pre>$jmespath()</code>。

另外 Code 节点专属：

| 方法 | 用途 |
| --- | --- |
| `$getWorkflowStaticData('global')` | 读写跨执行持久化的小块数据（比如上次同步的时间戳） |
| `$('节点名').all(branchIndex?, runIndex?)` | 拿指定分支/轮次的数据 |
| `this.helpers.getBinaryDataBuffer(itemIndex, propName)` | 拿二进制数据的 Buffer |

### 明确做不到的事

| 做不到 | 替代 |
| --- | --- |
| 读写文件系统 | **Read/Write Files from Disk** 节点 |
| 发 HTTP 请求 | **HTTP Request** 节点 |
| 读 `process.env` | 受 `N8N_BLOCK_ENV_ACCESS_IN_NODE` 控制，**默认值官方文档自相矛盾**（见 [n8n 部署](/04-workflow/n8n-install#节点)），请显式设为 `true`。配置用凭据或 Data table 传 |
| 直接读写 Data tables | 官方明说**不支持从 Code 节点编程访问 data tables**，只能用 **Data Table** 节点 |
| <code v-pre>$evaluateExpression()</code> | **2.0 起在 Code 节点不可用**（安全模式）。改写成纯 JS，或先用 Edit Fields 节点把值算好 |

**关于 <code v-pre>$evaluateExpression</code>**：n8n 2.0 的安全模式把它从 Code 节点里移除了，老工作流里用它做"动态表达式"的写法会直接报错。官方留了个逃生舱 `N8N_RUNNERS_INSECURE_MODE=true`，但**不推荐**——那等于把整个沙箱关掉。正确做法是把动态逻辑改写成普通 JavaScript。

## Python：2.0 是破坏性变更

::: danger Pyodide 没了，写法不兼容
n8n 1.x 的 Python 是浏览器版 Pyodide（WASM），能用 `_input`、`_json` 这些封装。**n8n 2 移除了 Pyodide**，换成经 task runner 跑的**原生 Python**。官方原话是"升级到原生 Python 是破坏性变更"。

差别大到几乎要重写：

| | Pyodide（1.x，已移除） | 原生 Python（2.x） |
| --- | --- | --- |
| 可用变量 | `_input`、`_json`、`_items` 等一整套 | **只有 `_items`（全量模式）和 `_item`（逐项模式）** |
| 其他 n8n 内置方法 | 有 | **完全没有** |
| 取值方式 | 点号和方括号都行 | **只能方括号** |
| import | 受限但可用 | 需要**已烘焙进镜像** + **显式白名单** |
| n8n Cloud 上 | 能 import 一部分 | **完全不能 import，标准库也不行** |
:::

正确写法（全量模式）：

```python
results = []
for item in _items:
    item["json"]["full_name"] = item["json"]["first_name"] + " " + item["json"]["last_name"]
    results.append(item)
return results
```

**点号取值会报错**：

```python
item.json.first_name    # ❌ 不行
item["json"]["first_name"]  # ✅ 只能这样
```

逐项模式用 `_item`：

```python
_item["json"]["upper"] = _item["json"]["name"].upper()
return _item
```

不安全的 builtins 默认被拒（`N8N_RUNNERS_BUILTINS_DENY` 里是一份很长的默认拒绝列表）。整个 Python 支持可以用 `N8N_PYTHON_ENABLED=false` 关掉（默认 `true`）。

**结论：自建实例上如果不是特别需要某个 Python 库（numpy/pandas 之类），JavaScript 是省事得多的选择。**

## Task runner 架构

2.0 起 **task runner 默认开启**，所有 Code 节点的执行都走它。

```
┌─────────────────────────────────────────────────────────┐
│  n8n main / worker 进程                                  │
│                                                          │
│   Code 节点 ──────────▶ task broker                      │
│  (task requester)        (内置在 n8n 进程里)              │
└──────────────────────────────┬──────────────────────────┘
                               │ WebSocket
                               ▼
                    ┌──────────────────────┐
                    │   task runner        │
                    │  JavaScript / Python │
                    └──────────────────────┘
```

三个角色：**task requester**（Code 节点）→ **task broker**（n8n 进程内）→ **task runner**（真正执行代码的地方）。runner 通过 WebSocket 连 broker。

### internal 还是 external

| 模式 | `N8N_RUNNERS_MODE` | 怎么跑 | 安全性 |
| --- | --- | --- | --- |
| **Internal**（默认） | `internal` | n8n 进程的**子进程**，同 uid/gid | 官方直言 **"insecure by design"**——沙箱一旦逃逸，攻击者就拿到 n8n 的凭据和加密密钥 |
| **External**（生产推荐） | `external` | 独立的 `n8nio/runners` 容器 | 进程和文件系统隔离 |

**什么时候可以用 internal**：单人自建、只跑自己写的代码、实例本身已经隔离。**什么时候必须 external**：多人共用、会跑别人贡献的工作流、处理敏感数据。

### External 模式的 compose

```yaml
services:
  n8n:
    image: n8nio/n8n:2.36.8
    environment:
      N8N_RUNNERS_MODE: external
      N8N_RUNNERS_BROKER_LISTEN_ADDRESS: 0.0.0.0
      N8N_RUNNERS_AUTH_TOKEN: ${RUNNER_TOKEN}
    ports:
      - "5678:5678"
    volumes:
      - n8n_data:/home/node/.n8n

  task-runners:
    image: n8nio/runners:2.36.8
    environment:
      N8N_RUNNERS_TASK_BROKER_URI: http://n8n:5679
      N8N_RUNNERS_AUTH_TOKEN: ${RUNNER_TOKEN}
    depends_on:
      - n8n

volumes:
  n8n_data:
```

::: tip 三条容易踩的部署规则
1. **`n8nio/runners` 的版本必须和 `n8nio/n8n` 一致。** 官方文档自己的示例里还钉着过时的 `1.111.0`，别照抄版本号
2. **`N8N_RUNNERS_BROKER_LISTEN_ADDRESS` 默认是 `127.0.0.1`**，跨容器必须改成 `0.0.0.0`，否则 runner 连不上 broker
3. **队列模式下每个 worker 都需要自己的 runners sidecar**；如果 `OFFLOAD_MANUAL_EXECUTIONS_TO_WORKERS=false`（默认），main 也需要一个
:::

### 环境变量

**n8n 侧**：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `N8N_RUNNERS_ENABLED` | – | **2.0 起废弃**，不再需要设（1.x 上必须 `true`） |
| `N8N_RUNNERS_MODE` | `internal` | `internal` / `external` |
| `N8N_RUNNERS_AUTH_TOKEN` | 随机 | broker 与 runner 之间的共享密钥 |
| `N8N_RUNNERS_BROKER_PORT` | `5679` | |
| `N8N_RUNNERS_BROKER_LISTEN_ADDRESS` | `127.0.0.1` | 多容器改 `0.0.0.0` |
| `N8N_RUNNERS_MAX_PAYLOAD` | `1073741824` | 1 GiB |
| `N8N_RUNNERS_MAX_CONCURRENCY` | `5` | 单个 runner 的并发任务数 |
| `N8N_RUNNERS_TASK_TIMEOUT` | `300` | 秒 |
| `N8N_RUNNERS_HEARTBEAT_INTERVAL` | `30` | 秒 |
| `N8N_RUNNERS_TASK_REQUEST_TIMEOUT` | `60` | 秒 |

**runners 容器侧**：`N8N_RUNNERS_AUTH_TOKEN`、`N8N_RUNNERS_TASK_BROKER_URI`、`N8N_RUNNERS_AUTO_SHUTDOWN_TIMEOUT`（默认 15 秒，`0` 禁用）。

**JS 相关**：`NODE_FUNCTION_ALLOW_BUILTIN`、`NODE_FUNCTION_ALLOW_EXTERNAL`、`N8N_RUNNERS_ALLOW_PROTOTYPE_MUTATION`（默认 `false`）。

**Python 相关**：`N8N_RUNNERS_STDLIB_ALLOW`、`N8N_RUNNERS_EXTERNAL_ALLOW`、`N8N_RUNNERS_ALLOW_TRANSITIVE_IMPORTS`（默认 `false`）、`N8N_RUNNERS_BUILTINS_DENY`、`N8N_BLOCK_RUNNER_ENV_ACCESS`（默认 `true`）。

## 装依赖

### JavaScript 内置模块与 npm 包

```bash
export NODE_FUNCTION_ALLOW_BUILTIN=crypto,fs
```

```bash
export NODE_FUNCTION_ALLOW_EXTERNAL=moment,lodash
```

`*` 表示放开全部内置模块（不建议）。n8n Cloud 上只有 `crypto` 和 `moment`。

**关键点：开了 task runners（2.0 默认开）之后，这两个变量要设在 runners 那一侧，不是设在 n8n 上。** 设错地方是"我明明配了但还是 module not found"的常见原因。

### 把库烘焙进 runner 镜像

需要 `n8nio/runners:1.121.0` 或更新。**2.0 的 runners 镜像移除了 npm，要用 pnpm**：

```dockerfile
FROM n8nio/runners:2.36.8
USER root
RUN cd /opt/runners/task-runner-javascript && pnpm add moment uuid
RUN cd /opt/runners/task-runner-python && uv pip install numpy pandas
COPY n8n-task-runners.json /etc/n8n-task-runners.json
USER runner
```

装完还要在 `/etc/n8n-task-runners.json` 里显式加白名单，否则 import 依然被拒：

```json
{
  "task-runners": [
    {
      "runner-type": "javascript",
      "env-overrides": {
        "NODE_FUNCTION_ALLOW_BUILTIN": "crypto",
        "NODE_FUNCTION_ALLOW_EXTERNAL": "moment,uuid"
      }
    },
    {
      "runner-type": "python",
      "env-overrides": {
        "PYTHONPATH": "/opt/runners/task-runner-python",
        "N8N_RUNNERS_STDLIB_ALLOW": "json",
        "N8N_RUNNERS_EXTERNAL_ALLOW": "numpy,pandas"
      }
    }
  ]
}
```

**装进去 + 加白名单，两步缺一不可。**

::: warning `N8N_NATIVE_PYTHON_RUNNER` 的状态未核实
官方 task runner 的 compose 示例里出现了 `N8N_NATIVE_PYTHON_RUNNER=true`，但这个变量**不在 task runner 环境变量参考页上**。考虑到 2.x 里原生 Python 已经是唯一的 Python 实现，它很可能已经过时。

我没能从官方文档确认它在 2.x 上是否还有效。**不要依赖它**——如果你的 Python 代码跑不起来，先查白名单和镜像，而不是加这个变量。
:::

## 常见问题

::: details Code 节点报 `Cannot find module 'xxx'`
三件事按顺序查：① 模块装进 **runners 容器**了吗（不是 n8n 容器）② `NODE_FUNCTION_ALLOW_EXTERNAL` 设在 **runners 那一侧**了吗 ③ `/etc/n8n-task-runners.json` 里加白名单了吗。
:::

::: details Python 代码报属性错误
八成是在用点号取值。原生 Python 里**只能方括号**：`item["json"]["field"]`。另外确认你没在用 `_input`、`_json` 这些 Pyodide 时代的变量——现在只有 `_items` 和 `_item`。
:::

## 接下来

- [AI 节点体系](/04-workflow/n8n-ai-nodes) — Code 之外的另一条扩展路线
- [安全与运维](/04-workflow/n8n-security) — task runner 加固
- [模块 9 · 沙箱与隔离](/09-production/sandbox) — 代码执行的隔离策略
