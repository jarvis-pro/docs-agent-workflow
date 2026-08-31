# 结果回收与汇总

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8` · OpenClaw `2026.8.1` · Claude Code `2.1.247`

派活容易，收结果难。这一章解决三个问题：**结果怎么回来、多路结果怎么合并、部分失败怎么讲清楚。**

一句先行的判断：**多机编排里 80% 的"莫名其妙"都发生在回收环节。** 任务其实跑完了，但结果没回到你眼前——回调地址错了、格式对不上、合并节点等不到某条分支、或者结果太长被截断了。

## 三种回报方式

```
   ① 同步返回                    ② Webhook 回调                ③ 轮询状态
   ──────────                    ─────────────                 ──────────
   中枢 ──请求──▶ worker         中枢 ──请求──▶ worker         中枢 ──请求──▶ worker
    │              │              │  ◀─202+id──┘                │  ◀─202+id──┘
    │   （挂着等）   │             结束                          结束
    │              │                            干活             │            干活
    │  ◀──结果────┘              [Webhook] ◀──POST──┘          [定时] ──查──▶ /status
    ▼                                 ▼                          ▼
   继续                             继续                        done? 继续 : 下轮再查
```

| | ① 同步 | ② 回调 | ③ 轮询 |
| --- | --- | --- | --- |
| **实现难度** | 最低 | 中 | 中 |
| **适合任务时长** | < 60 秒 | **任意（默认选这个）** | 任意 |
| **要求 worker 能访问中枢** | 否 | **是** | 否 |
| **要求 worker 提供查询接口** | 否 | 否 | **是** |
| **延迟** | 无 | 无 | 有轮询间隔 |
| **中枢资源占用** | **高**（执行一直挂着） | 低 | 低 |
| **丢结果的风险** | 低 | 中（回调可能失败） | 低 |

**默认走 ②。** ① 只用于确定很快的任务，③ 用于"对方是个只有查询接口的黑盒"。

::: warning 同步等待会撞上一堆你控制不了的超时
n8n 的 HTTP Request 节点、你前面的反向代理、Cloudflare（如果流量过它）、操作系统的 TCP keepalive——每一层都有自己的超时，而且**默认值通常在 30–100 秒之间**。

更麻烦的是 n8n 的节点 Timeout 语义：它管的是**等待响应头**的时长，不管响应体。所以你既可能被别的层提前掐断，又不能靠 n8n 自己的 Timeout 兜底。

**Agent 任务动辄几分钟，同步就是在赌。别赌。**
:::

## 回调：把 URL 传给 worker

### 两种 URL 来源

| 来源 | 怎么拿 | 特点 |
| --- | --- | --- |
| **固定的 Webhook 工作流** | 建一个 Webhook Trigger，路径如 `/webhook/task-report` | 地址固定、独立工作流、**推荐** |
| **Wait 节点的 resume URL** | 用 <code v-pre>{{ $execution.resumeUrl }}</code> | 每次执行不同、能让原执行继续往下走 |

**编队推荐用固定 URL。** 理由：

- 任务生命周期长，中枢重启不该影响回调能否被接收
- 回调工作流可以独立演进、独立排错
- 一个执行挂着等回调，就是[队列与状态机](/08-fleet/queue)里说的占资源

Wait 节点适合"一次性、短、且必须在原执行里继续"的场景。它的关键性质：

| 项 | 说明 |
| --- | --- |
| **变量** | <code v-pre>$execution.resumeUrl</code>，**运行时生成**——发这个 URL 的节点必须和 Wait 节点在同一次执行里 |
| **认证** | 支持 Basic Auth / Header Auth / JWT Auth / None |
| **Limit Wait Time** | 设一个上限，到点自动继续，**必开** |
| **IP(s) Whitelist** | 逗号分隔的允许 IP，白名单外访问返回 403 |
| **Webhook Suffix** | 一个工作流有多个 Wait 节点时区分用。**注意：生成的 resume URL 不会自动带上这个后缀，要自己拼** |

::: danger 回调 URL 是一个能改你系统状态的入口
任何知道这个 URL 的人，都能往你的任务表里写"任务完成了，结果是……"。而这个结果会被转发到你的 Telegram，甚至可能触发后续动作。

四条必须做的：

1. **加认证**。Webhook 节点支持 Basic Auth / Header Auth / JWT。给回调建一条 Header Auth 凭据，worker 侧带上
2. **在回调体里带 `task_id`，服务端校验它存在且状态是 `running`**。不存在或已终态的一律拒绝
3. **别用可猜的路径**。`/webhook/report` 太好猜，用一段随机字符串
4. **把回调内容当外部输入**。它可能来自被注入的 Agent——**不要把回调里的文本直接当指令执行**，也不要不加转义地拼进任何命令

如果回调走的是 Tailscale 内网地址（`hub.tailnet-xxxx.ts.net`），公网根本访问不到，风险已经降了一大截。**这是把中枢的 webhook 放在 tailnet 里而不是公网上的重要理由**——只有真正需要外部服务调用的入口（Telegram、GitHub）才该走 Cloudflare Tunnel。
:::

### 怎么让 Agent 发这个回调

OpenClaw worker：**写进 prompt 就行**，因为它自己有网络工具。

```
【任务】
检查 /var/log/build.log 最近一次构建为什么失败。

【完成后必须做的事】
无论成功还是失败，都把结果 POST 到：
http://hub.tailnet-abcd.ts.net:5678/webhook/r-8f3a2c91
请求头：X-Fleet-Token: <token>
请求体（JSON，严格按这个结构）：
{
  "task_id": "T-20260831-0007",
  "status": "done" 或 "failed",
  "summary": "不超过 200 字的中文结论",
  "detail": "更详细的说明，可以为空",
  "artifacts": []
}
如果你无法完成任务，status 填 "failed"，summary 里写清楚卡在哪一步。
```

Claude Code worker：**别靠 prompt，用外层脚本。** 因为 `claude -p` 本来就会把结果打在 stdout 上，让它自己再发一次 HTTP 请求纯属多余，而且要给它额外的网络权限。

```bash
claude --bare -p "$(cat /tmp/prompt.txt)" --permission-mode dontAsk --max-turns 20 --output-format json > /tmp/result.json
```

然后由外层脚本（或 n8n 的 SSH 节点拿到 stdout 之后）负责回报。**这样 Agent 的权限可以收得更紧**——它连网络工具都不需要。

## 结果格式约定

### 定一个契约

**所有 worker 回报同一个结构**，这是让汇总变简单的唯一办法。

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `task_id` | string | ✅ | 对应任务表 |
| `worker_id` | string | ✅ | 谁回的 |
| `status` | string | ✅ | `done` / `failed` / `partial` |
| `summary` | string | ✅ | **给人看的一句话结论**，限长 |
| `detail` | string | | 长文，可空 |
| `artifacts` | array | | 产物引用（路径、URL、commit hash） |
| `metrics` | object | | 耗时、token、成本 |
| `error` | string | | 失败时的原因 |

::: tip summary 限长，detail 分离，artifacts 存引用不存内容
三条都是从"Telegram 消息有长度上限"和"Data Table 有 200 MiB 上限"倒推出来的。

- **`summary` 限 200 字**，直接进通知消息。让 Agent 自己压缩，比你在中枢截断强得多
- **`detail` 存表里但不进通知**，需要时用一条"查看详情"命令取
- **`artifacts` 只存引用**：文件路径、Git commit、对象存储 URL。**别把生成的文件塞进回调体**——[n8n 队列模式下大文件会直接进数据库](/04-workflow/n8n-recipes)

大产物的正确流转是：worker 写到共享位置（对象存储 / Git），回调里带 URL。
:::

### `partial` 这个状态值得单独设

Agent 任务经常是"做成了一部分"：查了三个日志文件，两个有结论，一个权限不够读不了。

强行归到 `done` 或 `failed` 都会丢信息。加一个 `partial`，让 Agent 有地方表达"我做了什么、什么没做成"。

### 从 Claude Code 的 JSON 里取值

`--output-format json` 的输出字段，挑编队用得上的：

| 字段 | 用途 |
| --- | --- |
| `is_error` | **判成败最直接的字段，先看它** |
| `result` | 最终文本。**失败时可能是 `null`** |
| `subtype` | `success` / `error_max_turns` 等 |
| `terminal_reason` | `completed` / `max_turns` / `api_error` |
| `session_id` | **要续跑就存下它** |
| `num_turns` | 实际跑了几轮 |
| `total_cost_usd` | 本次成本（客户端估算） |
| `permission_denials` | 被权限系统拒掉的调用，**复盘该补哪条规则** |
| `duration_ms` | 总耗时 |

映射到统一契约：

```javascript
const raw = JSON.parse($json.stdout);
return [{
  json: {
    task_id: $('派发').first().json.task_id,
    worker_id: $('派发').first().json.worker_id,
    status: raw.is_error ? 'failed' : 'done',
    summary: raw.is_error ? '' : String(raw.result || '').slice(0, 200),
    detail: raw.is_error ? '' : (raw.result || ''),
    error: raw.is_error ? (raw.subtype || raw.terminal_reason || 'unknown') : '',
    metrics: {
      turns: raw.num_turns,
      cost_usd: raw.total_cost_usd,
      duration_ms: raw.duration_ms,
    },
  },
}];
```

**注意 `String(raw.result || '')` 这个写法**：`result` 为 `null` 时不会变成字符串 `"null"`。直接 `raw.result.slice(...)` 会抛异常，`jq -r '.result'` 会给你字面量 `"null"`——这两个坑都很常见。

## 多路结果合并

### n8n 侧的合并

扇出到 N 台之后要等所有分支回来。

| 节点 | 用途 |
| --- | --- |
| **Merge** | 把多条分支汇到一起。`Append` 模式是"依次拼接"，`Combine` 模式按键或位置配对 |
| **Aggregate** | 把 N 个 item 收成 1 个 item，之后好拼消息 |

**扇出汇总用 `Merge (Append)` + `Aggregate`。** `Combine` 是给"按 ID 关联两份数据"用的，不是给这个场景的。

```
[HTTP → gpu-01] ─┐
[HTTP → gpu-02] ─┼─▶ [Merge: Append] ─▶ [Code: 分类] ─▶ [Aggregate] ─▶ [Telegram]
[SSH  → mac-01] ─┘
```

### 异步回调的合并：靠任务表，不靠 Merge

**这是关键区别。** 回调是异步到达的，每一条回调是一次**独立的 n8n 执行**——Merge 节点根本看不到它们。

正确的做法是**用任务表做汇聚点**：

```
   派发时：写一个 batch_id，N 条任务共用
   ───────────────────────────────────
   T-001  batch=B-42  status=running
   T-002  batch=B-42  status=running
   T-003  batch=B-42  status=running

   每条回调到达时：
   ───────────────────────────────────
   [Webhook] ──▶ [更新这一条的状态]
                       ↓
                 [Data Table] 查 batch=B-42 的所有行
                       ↓
                 [IF] 还有 running 的吗
                    ├─ 有 → [结束]（等下一条回调）
                    └─ 无 → [汇总] → [Telegram] 一次性汇报
```

**"最后一条回调负责汇总"** 是这个模式的核心。它天然处理了乱序到达。

::: warning 全部超时的批次永远等不到那条"最后的回调"
如果 batch 里最后一个任务超时了（而不是回调失败），上面的流程就断了——没有回调触发汇总。

**超时检测工作流也必须跑同样的汇总检查。** 把"检查 batch 是否完成"抽成一个子工作流，回调工作流和超时工作流都调它。

这类"两条路径必须做同一件事"的地方，是编队里最容易长出 bug 的位置。抽成子工作流，别复制粘贴。
:::

## 部分失败怎么呈现

编队里**部分失败是常态，不是异常**。三台机器干活，一台挂了——这既不是"成功"也不是"失败"。

### 反面教材

```
❌ "任务完成"                      → 掩盖了失败，你以为都好了
❌ "任务失败"                      → 掩盖了成功，你会重跑已经做完的部分
❌ 一台一条消息，共发三条            → 淹没在消息流里，看不出全貌
❌ 把三份完整输出拼起来发            → 超长，Telegram 截断，重点全无
```

### 推荐的呈现

```
✅ 任务 B-42 完成 2/3

  ✅ gpu-01   构建日志已分析：失败原因是 node 版本不匹配
  ✅ mac-01   已确认三个测试用例，全部通过
  ❌ gpu-02   超时（15 分钟）· 状态未知，需人工确认

  耗时 8m12s · 成本 $0.34
  详情：/task B-42
```

四条设计原则：

| 原则 | 为什么 |
| --- | --- |
| **标题给比例**（`2/3`） | 一眼看出完整度，不用读完 |
| **每台一行，状态符号在前** | 扫视时先看符号 |
| **失败的说清楚是哪一类** | `超时`（状态未知）和 `失败`（明确做不到）对用户的意义完全不同 |
| **详情用命令按需取** | 通知短，细节可查 |

### 拼消息的 Code 节点

```javascript
const rows = $input.all().map(i => i.json);
const ok = rows.filter(r => r.status === 'done');
const bad = rows.filter(r => r.status !== 'done');
const icon = { done: '✅', failed: '❌', timeout: '⏱', partial: '⚠️' };

const lines = rows.map(r =>
  `${icon[r.status] || '•'} ${r.worker_id}  ${r.summary || r.error || ''}`
);

const cost = rows.reduce((s, r) => s + (r.metrics?.cost_usd || 0), 0);

return [{ json: {
  text: [
    `任务 ${rows[0].batch_id} 完成 ${ok.length}/${rows.length}`,
    '',
    ...lines,
    '',
    `成本 $${cost.toFixed(2)} · 详情：/task ${rows[0].batch_id}`,
  ].join('\n'),
  has_failure: bad.length > 0,
}}];
```

`has_failure` 拿出来单独放，是为了让下游的 IF 节点决定要不要额外告警。

## 长任务的进度回报

一个跑 20 分钟的任务，中间完全没动静，用户体验非常糟——你分不清"在跑"和"死了"。

### 三个层次

| 层次 | 实现 | 用户体验 |
| --- | --- | --- |
| **一、接单确认** | 派发成功立刻回一条"已派给 gpu-01，任务号 T-xxx" | **最基本，必做** |
| **二、心跳** | worker 每 N 分钟回报一次"还活着，当前在做 X" | 好 |
| **三、流式** | 用 `stream: true` / `stream-json` 实时转发 | 最好，但复杂 |

### 一、接单确认（必做）

```
[Telegram Trigger]
      ↓
[鉴权 + 解析 + 选 worker]
      ↓
[Data Table] Insert：pending
      ↓
[Telegram] "收到。任务 T-20260831-0007 已派给 gpu-01，预计 5–15 分钟。"   ← 先回这一条
      ↓
[HTTP Request] 派发
```

**这条消息要在派发之前发**，不要等派发结果。理由：派发本身可能要几秒（连接、握手），而用户在等一个反馈。

### 二、心跳

让 Agent 在长任务中途回报一次进度。**prompt 里写清楚触发条件**：

```
【进度回报】
如果任务需要超过 5 分钟，请在完成一个主要阶段之后，POST 到：
http://hub.tailnet-abcd.ts.net:5678/webhook/r-8f3a2c91/progress
请求体：{"task_id": "T-20260831-0007", "stage": "当前阶段的简短描述"}
最多报 3 次，不要刷屏。
```

中枢侧把 `stage` 写进任务表，同时**刷新 `last_seen`**。这样超时检测就能区分两种情况：

| 情况 | 判定 |
| --- | --- |
| 有心跳，但总时长超了 deadline | 在跑，只是慢 → **可以延长一次 deadline** |
| 没有心跳，且超过心跳间隔的 2 倍 | 大概率死了 → 判 timeout |

**"延长一次"要有次数上限**，否则一个死循环的 Agent 会永远续命。

### 三、流式

两边都支持流式：

- **OpenClaw**：请求体加 `"stream": true`
- **Claude Code**：`--output-format stream-json --verbose --include-partial-messages`，每行一个 JSON 事件，**最后一行是 `result` 消息**

```bash
claude -p "重构这个模块" --output-format stream-json --verbose --include-partial-messages
```

::: warning n8n 不适合做流式转发
n8n 的 HTTP Request 节点是"请求-响应"模型，它会等整个响应结束才输出。**你拿不到中间的流。**

真要做实时进度，路径是：worker 侧包一个小脚本消费流、把关键事件（`system/init`、工具调用开始、阶段完成）转成离散的 HTTP 回调发给中枢。**把流转成事件，而不是让 n8n 处理流。**

Claude Code 的 `stream-json` 里有两个特别值得转发的事件：`system/api_retry`（带 `attempt`、`error` 如 `rate_limit`）说明模型侧在重试；`parent_tool_use_id` 非 `null` 的消息来自子 Agent。见 [Headless 与 SDK](/05-agent/claude-code-headless)。
:::

## 常见问题

::: details 回调发过来了，n8n 说 404
最常见的原因：**工作流没激活**。

n8n 的 Webhook 节点有两个 URL——**Test URL 只在你点了 "Listen for test event" 之后短暂有效，Production URL 需要工作流处于 active 状态**。把 Test URL 配给 worker，测试时能通、上线后全挂。

第二个原因是 `WEBHOOK_URL` 环境变量没配对，n8n 显示的 URL 和实际可达的地址不一致。见 [n8n 部署](/04-workflow/n8n-install)。
:::

::: details 结果里带了大段 ANSI 颜色码 / 控制字符
Claude Code 在检测到非 TTY 时通常不会输出颜色，但某些工具的输出会带。用 Code 节点清一下：

```javascript
const clean = String($json.detail || '').replace(/\x1b\[[0-9;]*m/g, '');
return [{ json: { ...$json, detail: clean } }];
```

顺便也把它截到合理长度再存表——**这是 Data Table 撑爆的头号来源**。
:::

::: details 想让用户能追问上一个任务的结果
存 `session_id`（Claude Code）或用同一个 `user` 值（OpenClaw），然后：

```
[Telegram Trigger] 收到 "继续" 或 "详细说说"
      ↓
[Data Table] 查这个用户最近一条 done 的任务
      ↓
[HTTP/SSH] 用 --resume <session_id> 或同一个 user 值再发一次
```

**注意 Claude Code 恢复时启动参数要重新传**——`--mcp-config`、`--settings`、`--plugin-dir`、`--fallback-model`、`--add-dir` 都不会被恢复。而且 `-p` 和 SDK 创建的会话不在 `--resume` 的交互式选择器里，只能拿 ID 恢复。
:::

::: details 多个 worker 回报的结果互相矛盾
先确认这不是设计问题：**同一个事实性问题不该派给多台机器**（见[任务派发 · FAQ](/08-fleet/dispatch)）。

如果确实是"多个角度看同一件事"（比如三台机器各查自己的日志），那矛盾本身就是有价值的信息。**呈现时保留矛盾，别让中枢去"综合"出一个统一结论**——那一步的正确做法是把三份结论都给你看，由你判断。

真要自动裁决，那是一次独立的 LLM 调用（"这三份结论矛盾在哪，最可能的真相是什么"），并且**必须标注它是推测**。
:::

## 接下来

- [ChatOps](/08-fleet/chatops) — 把这些结果推到你手机上
- [定时与事件驱动](/08-fleet/scheduling) — 什么时候触发这一切
- [队列与状态机](/08-fleet/queue) — 回调更新的那张表
- [完整案例走通](/08-fleet/case-study) — 端到端跑一遍
