# 指挥中枢设计

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8` · OpenClaw `2026.8.1`

中枢是整个编队里唯一一个"知道全局"的东西。它设计得好，加机器是几分钟的事；设计得差，你会在每次加机器时重写一遍工作流。

这一章讲中枢该长什么样。

## 一条原则：中枢管调度，不管干活

```
┌──────────────────────────────────────────────────────────┐
│                      指 挥 中 枢                           │
│                                                          │
│  ✅ 该放这里                        ❌ 不该放这里           │
│  ─────────────                     ─────────────         │
│  接收指令（消息/定时/webhook）        跑模型推理             │
│  解析意图、决定派给谁                 大文件处理             │
│  维护 worker 注册表                  长时间的批处理          │
│  任务状态与生命周期                   需要显卡的任何东西      │
│  超时检测与重试                      需要特定环境的工具       │
│  结果汇总与通知                      Agent 循环本身          │
│  健康检查                                                 │
│  审计日志                                                 │
└──────────────────────────────────────────────────────────┘
```

**判据很简单：这件事的耗时是可预测的吗？**

可预测（毫秒到秒级）→ 中枢可以做。
不可预测（取决于任务内容，可能几分钟也可能一小时）→ **必须推给 worker**。

理由：中枢是单点。它一旦被一个长任务占住，所有别的任务的调度、超时检测、告警全部停摆。一台机器上跑三个"顺手在中枢上处理一下"的任务，中枢就不再是中枢了。

::: danger 中枢上不要跑 Agent
这是最容易犯的错：在中枢的 n8n 里放一个 AI Agent 节点，"反正简单任务就地办了"。

三个后果：
1. **占住调度线程**。Agent 跑几分钟，这几分钟里中枢的其他执行在排队
2. **爆炸半径最大化**。中枢持有**所有** worker 的凭据、SSH key、消息渠道 token。在这台机器上跑一个会读外部内容的 Agent，等于把整个编队的钥匙交给提示注入
3. **失去了唯一的"清醒的观察者"**。中枢的价值就在于它自己不干活，所以永远知道谁在干什么

中枢上的 LLM 调用**只能用于确定性的小事**：把自然语言指令解析成结构化字段（用 [Information Extractor](/04-workflow/n8n-recipes) 而不是 Agent）、给结果润色成一段人话。**不给它工具，不让它执行。**
:::

## 中枢机器选型

中枢的硬性要求只有三条：**7×24 开着**、**网络稳定**、**功耗低**。算力完全不重要——n8n 本身很轻。

| 选项 | 优点 | 缺点 | 推荐度 |
| --- | --- | --- | --- |
| **小主机 / 迷你 PC** | 功耗 10–20W，性能富余，能装 Docker | 要占地方 | ⭐⭐⭐⭐⭐ |
| **NAS（群晖/威联通等）** | 已经在 7×24 跑了，有 Docker | 型号差异大，有些 CPU 太弱 | ⭐⭐⭐⭐ |
| **树莓派 4/5** | 最省电，最便宜 | SD 卡会坏，**务必换 SSD**；Postgres 吃力 | ⭐⭐⭐ |
| **便宜的云 VPS** | 公网 IP 现成，webhook 不用打洞 | n8n 和凭据在别人机器上；月租 | ⭐⭐⭐⭐ |
| **旧笔记本** | 免费 | **合盖会睡眠**，电池老化有风险 | ⭐⭐ |
| **你的主力工作机** | — | 你会关机、会重启、会拔网线 | ❌ |

::: warning 树莓派用 SD 卡当系统盘 = 定时炸弹
n8n + Postgres 的写入量足以在一年内写坏一张普通 SD 卡，而失效方式往往是**静默的数据损坏**而不是干脆的报废——你会先遇到"工作流偶尔莫名失败"，查半天查不出原因。

换成 USB SSD 启动，或者至少把数据库放在 SSD 上。这件事必须在部署时做，事后迁移很痛苦。
:::

一台机器同时当中枢和 worker 行不行？**起步阶段完全可以**——这就是[拓扑 A](/08-fleet/topology)。但要在部署时就把它们当成两个东西：n8n 一个容器、Agent 运行时另一个容器/进程，配置和凭据分开。这样将来拆到两台机器时，你只是改几个 URL。

## n8n 作为中枢的结构

不要把所有逻辑塞进一个工作流。中枢应该是**五个职责分明的工作流**：

```
┌─────────────────────────────────────────────────────────────────┐
│                                                                 │
│  ①【入口】接收与解析                                              │
│     Telegram Trigger / Webhook / Schedule Trigger                │
│              ↓                                                  │
│     鉴权 → 解析意图 → 选 worker → 写入任务表                       │
│              ↓                                                  │
│     Execute Sub-workflow ──────────────┐                        │
│                                        ↓                        │
│  ②【派发】把任务送出去                    │                        │
│     读 worker 注册表 → HTTP Request / SSH → 记录 dispatched      │
│                                                                 │
│  ③【回收】接收结果                                                │
│     Webhook（worker 回调）→ 更新任务表 → 汇总 → 通知你             │
│                                                                 │
│  ④【看守】定时巡检                                                │
│     Schedule Trigger（每分钟）                                    │
│       ├─ 健康检查：worker 还活着吗                                │
│       ├─ 超时检测：running 超过 N 分钟的任务                       │
│       └─ 补偿：捞回卡住的任务                                     │
│                                                                 │
│  ⑤【告警】统一的失败出口                                           │
│     Error Trigger → 格式化 → Telegram                            │
│     （在所有工作流的 Settings → Error Workflow 里选它）            │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

为什么要拆成五个：

| 好处 | 说明 |
| --- | --- |
| **能单独测** | 派发逻辑可以手动触发测试，不用真发一条 Telegram 消息 |
| **能复用** | 定时触发和消息触发共用同一个派发子工作流 |
| **失败隔离** | 回收工作流挂了不影响派发，反之亦然 |
| **执行记录清晰** | 出问题时你能一眼看出是哪一环 |

子工作流的传参和陷阱见[子工作流与模块化](/04-workflow/n8n-subworkflow)。**②的派发子工作流建议用 "Run once for each item" 模式**，理由和[配方 1](/04-workflow/n8n-recipes) 一样。

## Worker 注册表

中枢必须知道有哪些 worker、每台能干什么、现在在不在。这份数据放哪儿？

### 三种存法

| 方案 | 改起来 | 运行时可写 | 适合 |
| --- | --- | --- | --- |
| **写死在 Code 节点里** | 改工作流 | ❌ | 1–3 台，且几乎不变 |
| **n8n Data Table** | UI 里改 | ✅ | **3–10 台，本手册推荐** |
| **Postgres / Redis** | SQL / 客户端 | ✅ | 10 台以上，或需要在 n8n 之外读 |

Data Table 是最佳落点：**它就是"只有 n8n 关心的元数据"**，正好符合[配方 12](/04-workflow/n8n-recipes) 给的判据。

### 表结构

一张 `workers` 表，字段建议：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | `gpu-01`，唯一 |
| `kind` | string | `openclaw` / `claude-code` |
| `endpoint` | string | `http://gpu-01.tailnet-abcd.ts.net:18789` 或 SSH 主机名 |
| `agent_id` | string | OpenClaw 的 agent id，映射到 `model` 字段 |
| `capabilities` | string | 逗号分隔，如 `gpu,local-model,vision` |
| `max_concurrent` | number | 这台最多同时接几个任务 |
| `running` | number | 当前在跑几个 |
| `enabled` | boolean | 手动下线开关 |
| `last_seen` | string | 最近一次健康检查通过的时间（ISO8601） |
| `status` | string | `up` / `down` / `degraded` |

**`enabled` 这个字段值得单独说**：它让你能在 UI 里一键把某台机器摘出去（要重启了、要装驱动了、行为异常了），而不用改任何工作流。这是运维时用得最多的开关。

::: tip 别把 token 存进注册表
`endpoint` 可以存，**认证凭据不要存进 Data Table**。

n8n 的凭据系统是加密存储的（用 `N8N_ENCRYPTION_KEY`），Data Table 不是。正确做法：每台 worker 在 n8n 里建一条 **Header Auth 凭据**，HTTP Request 节点按 worker 选凭据。

代价是加机器时要多点几下建凭据，换来的是"数据库导出文件里没有明文 token"。密钥管理的完整讨论见[模块 2 · 密钥管理](/02-model-api/key-management)。
:::

### 按能力路由

有了 `capabilities`，派发时就能筛：

```
[解析出的任务]  needs = "gpu"
        ↓
[Data Table] Get Rows
   筛选：enabled = true
        AND status = "up"
        AND running < max_concurrent
        ↓
[Code] 过滤 capabilities 包含 needs 的行，按 running 升序取第一个
        ↓
[IF] 有可用 worker 吗
   ├─ 有 → [派发]
   └─ 无 → [排队] 或 [告诉用户：所有 worker 都忙]
```

**"没有可用 worker"必须是一个明确处理的分支**，不能让它默默失败。最差也要给用户一句"现在没空，稍后重试"。

## 健康检查与心跳

### 两种方向，都要有

```
   主动探测（中枢 → worker）              心跳（worker → 中枢）
   ──────────────────────                ────────────────────
   中枢定时 GET /healthz                  worker 定时 POST 中枢
        │                                      │
   ✅ 中枢完全掌控节奏                      ✅ 穿透 NAT，worker 不用可达
   ✅ 探测失败立刻知道                      ✅ 能带上负载、版本、磁盘等信息
   ❌ 要求 worker 可达                     ❌ worker 挂了要等超时才发现
```

**推模式的编队用主动探测，拉模式的用心跳**，两者都做最稳。

### 探测 OpenClaw worker

Gateway 在**同一个端口**上暴露两个端点：

```bash
curl -fsS http://gpu-01.tailnet-abcd.ts.net:18789/healthz
```

```bash
curl -fsS http://gpu-01.tailnet-abcd.ts.net:18789/readyz
```

| 端点 | 语义 | 用在哪 |
| --- | --- | --- |
| `/healthz` | 进程活着 | 判断要不要重启 |
| `/readyz` | **准备好接流量了** | **判断能不能派活** |

**编队的健康检查必须用 `/readyz`。** Gateway 启动之后要连各个消息渠道、加载插件，这段时间它**活着但没准备好**——用 `/healthz` 判断会导致任务在渠道还没就绪时就被派过去。渠道连接（尤其 WhatsApp）可能要几十秒。

### 探测 Claude Code worker

Claude Code 是"每次起一个进程"的形态，没有常驻的健康端点。能探的是它所在的那台机器：

```bash
ssh -o BatchMode=yes -o ConnectTimeout=5 gpu-02 'claude --version'
```

这条命令同时验证了三件事：SSH 通、二进制在、PATH 对。**加上 `-o ConnectTimeout=5`**，否则一台挂掉的机器会让健康检查工作流卡住。

想验证得更狠一点，跑一个最小的真实调用：

```bash
ssh -o BatchMode=yes gpu-02 'claude --bare -p "回复 ok" --permission-mode dontAsk --max-turns 1 --output-format json'
```

然后检查返回 JSON 的 `is_error` 字段。**注意这条要花钱**，别一分钟跑一次——十分钟或一小时一次足够。

### 巡检工作流

```
[Schedule Trigger]  每 1 分钟
       ↓
[Data Table] Get Rows：enabled = true
       ↓
[Loop Over Items]  逐台
       ↓
[HTTP Request] GET {endpoint}/readyz
   Timeout: 5000
   On Error: Continue (using error output)  ← 关键
       │
       ├─ 成功 → [Data Table] Update：status=up, last_seen=现在
       │
       └─ 失败 → [Code] 失败计数 +1
                     ↓
                 [IF] 连续失败 ≥ 3 次？
                     ├─ 是 → [Data Table] status=down
                     │           ↓
                     │       [Telegram] "gpu-01 掉线了"
                     └─ 否 → [Data Table] status=degraded（不告警）
```

::: warning 一次探测失败就告警 = 训练自己无视告警
网络抖动、Gateway 刚好在重启、DERP 中继切换——单次失败太常见了。**连续 N 次失败才判定为 down**（建议 3 次），才是有信噪比的告警。

同理，**恢复也要告警**。只报坏消息不报好消息，你永远不知道现在是什么状态。
:::

健康检查工作流的每个 HTTP 节点都要：**设 Timeout**、**On Error 设成 `Continue (using error output)`**。理由见[错误处理与重试](/04-workflow/n8n-error)——不这么配的话，第一台机器探测失败就会中断整个巡检，后面的机器根本没被检查。

## 中枢挂了怎么办

中枢是单点，这是拓扑 B 的已知代价。诚实的答案是：**接受它，但把恢复时间压到分钟级。**

### 中枢挂掉的实际后果

| 影响 | 严重度 |
| --- | --- |
| 定时任务不触发 | 中——n8n 默认调度器**不补跑** |
| Webhook 收不到 | 高——外部服务重试几次就放弃了 |
| 已派出去的任务 | **低——worker 会继续跑完** |
| worker 回调找不到接收方 | 中——回调失败，结果丢了 |

**注意第三条**：worker 上的 Agent 是独立进程，中枢挂了它照样跑完。真正丢的是**结果**。所以 worker 侧的回调应该带重试，见[结果回收与汇总](/08-fleet/report-back)。

### 三条防线

**第一条：让它自己起来。** 用 Docker 的 `restart: unless-stopped`，加上宿主机开机自启。这一条能解决 90% 的情况（进程崩溃、机器断电重启）。

**第二条：备份能在 10 分钟内还原。** 每天备份三样东西：

| 备份对象 | 为什么 |
| --- | --- |
| 数据库（Postgres dump 或 SQLite 文件） | 工作流、凭据密文、执行历史、Data Table |
| n8n 数据卷 | settings 文件 |
| **`.env`，尤其 `N8N_ENCRYPTION_KEY`** | **丢了这个，数据库里的凭据全部解不开** |

第三条最容易被忽略，后果最惨——工作流还在，但每一条凭据都要重新配。详见 [n8n 部署 · 备份](/04-workflow/n8n-install)。

**第三条：开持久化调度器。** n8n `2.36.0` 起支持把调度搬进数据库，重启不丢待跑任务：

```bash
export N8N_SCHEDULER_ENABLED=true
```

```bash
export N8N_USE_WORKFLOW_PUBLICATION_SERVICE=true
```

**两个必须一起开**——只开第一个的话 n8n 只打一条警告，Schedule Trigger 仍然跑在内存调度器上。细节和补跑策略见[触发器全解](/04-workflow/n8n-triggers)。

### 要不要做中枢高可用

**不要。** n8n 的多主（multi-main）是 Enterprise 功能，社区版做不了真正的中枢冗余。

而且对个人编队来说，投入产出比极差：中枢挂掉的代价是"几个定时任务延迟了"，不是"生意停了"。把同样的时间花在**把恢复流程演练一遍**上，收益大得多。

::: details 真的很在意可用性的话
社区版能做的是**降低恢复成本**，不是消除故障：

1. **配置即代码**：工作流用 n8n 的导出功能存成 JSON 进 Git，凭据靠 `.env` + 加密 key
2. **一条命令重建**：一个 `compose.yml` + 一个还原脚本，在任何一台装了 Docker 的机器上跑起来
3. **定期演练**：每季度在另一台机器上真的还原一次，计时。**没演练过的备份不算备份**

队列模式（Redis + worker 进程）在社区版是免费的，但它解决的是**吞吐**不是**可用性**——main 进程仍然是单点。见[队列模式与扩展](/04-workflow/n8n-scale)。
:::

## 中枢的最小检查清单

搭完之后逐条对：

| 项 | 确认方法 |
| --- | --- |
| 时区设对了 | 工作流设置里的 Timezone，**不要依赖默认值（纽约）** |
| 全局 Error Workflow 配了 | 每个工作流的 Settings → Error workflow |
| 每个工作流有 Timeout | Settings → Timeout Workflow，给正常耗时的 3–5 倍 |
| 每个外呼节点有 Timeout | HTTP Request / SSH 节点的选项 |
| 凭据用凭据系统存 | 节点参数里搜不到任何明文 token |
| `N8N_ENCRYPTION_KEY` 备份了 | 在备份文件之外的地方也有一份 |
| 执行历史有清理策略 | 否则数据库无限膨胀 |
| 容器 `restart: unless-stopped` | `docker inspect` 确认 |
| 巡检工作流在跑 | 手动停一台 worker，看告警来不来 |

最后一条是唯一能证明前面都对的验证。**主动制造一次故障**，比读十遍配置有用。

## 接下来

- [任务派发模式](/08-fleet/dispatch) — 中枢怎么把活送出去
- [队列与状态机](/08-fleet/queue) — 任务表的完整设计
- [结果回收与汇总](/08-fleet/report-back) — 结果怎么回来
- [n8n 实用配方集](/04-workflow/n8n-recipes) — 上面这些骨架的节点级实现
