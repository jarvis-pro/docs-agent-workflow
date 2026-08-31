# 可观测性

> **最后更新**：2026-08-31 · **对应版本**：n8n `2.36.8` · OpenClaw `2026.8.1` · Langfuse `v4`

一句话动机：**"我的系统没出过事"和"我的系统出过事但我不知道"，在没有可观测性的情况下是同一件事。**

传统服务的可观测性讲日志、指标、追踪三件套。Agent 系统多了一层麻烦：**同样的输入不一定给同样的输出**，所以"复现问题"这条路基本走不通。你只能靠**当时记下来的东西**去还原。

这决定了本章的核心问题：**排查一次 Agent 异常行为，到底需要哪些信息？** 先把这个答案写清楚，再倒推该记什么。

## 一、先回答：查一次异常需要什么

假设现在发生了一件事——Agent 把一个不该删的文件删了，或者往一个陌生地址发了请求，或者一个任务烧了 30 刀。你要回答这些问题：

| 问题 | 需要的信息 | 没记的话 |
| --- | --- | --- |
| 谁触发的 | 触发源、发送者 ID、原始指令原文 | 不知道是不是有人在试探 |
| 它当时以为在干什么 | 每一轮的**完整消息序列** | 只能猜 |
| 它调了哪些工具 | 工具名 + **完整参数** + 返回摘要 | **数据外泄了也不知道** |
| 它读到了什么外部内容 | 工具返回的原文（至少前 N KB） | 找不到注入载荷从哪进来的 |
| 跑了多少轮、花了多少钱 | 每轮的 token 数、累计成本 | 不知道钱花在哪 |
| 哪一步开始跑偏的 | 带时间戳的轮次序列 | 看不出转折点 |
| 用的哪个模型、哪个版本 | 模型 ID、配置快照 | 换模型之后无法对比 |
| 之前有没有发生过 | 可检索的历史 | 每次都当第一次查 |

**最关键的一行是"工具调用的完整参数"。** [提示注入防御](/09-production/prompt-injection)里说过：外泄的载荷一定出现在某次工具调用的参数里。有这份记录你能事后 grep，没有的话你连"有没有发生过"都答不上。

::: tip 半小时能做完的最小可行方案
不需要先上 Langfuse。第一步只做两件事：

1. **每次工具调用，把工具名和完整参数写进一行 JSON 日志**
2. **每一轮记 token 数和累计成本**

就这两条，覆盖了上表里价值最高的两行。剩下的等你真的需要时再上。

**先做能查的，再做好看的。**
:::

## 二、日志分层

不同层的日志回答不同的问题，**不要指望一份日志覆盖所有**。

```
┌──────────────────────────────────────────────────────────────┐
│ 层 1 · 业务事件日志          「发生了什么」                     │
│   任务创建/派发/完成/失败 · 审批通过 · 告警触发                 │
│   保留：长（几个月）· 量：小 · 格式：结构化                     │
│   ✅ 这一层最有价值，最容易被跳过                               │
├──────────────────────────────────────────────────────────────┤
│ 层 2 · Agent 轨迹日志        「它怎么想的、怎么做的」           │
│   每轮的消息 · 工具调用 + 参数 · 工具返回 · token 数            │
│   保留：中（2~4 周）· 量：大 · 格式：结构化 / 追踪系统          │
│   ✅ 排查异常行为主要靠这一层                                   │
├──────────────────────────────────────────────────────────────┤
│ 层 3 · 组件运行日志          「进程本身正不正常」               │
│   n8n / OpenClaw / 网关 的 stdout、错误栈、重启记录            │
│   保留：短（几天到两周）· 量：很大 · 格式：文本                 │
├──────────────────────────────────────────────────────────────┤
│ 层 4 · 系统与网络日志        「机器层面」                       │
│   systemd journal · docker logs · 出站请求记录                 │
│   保留：短 · 量：很大                                          │
└──────────────────────────────────────────────────────────────┘
```

**层 1 是自己写的，层 2 半自己写半靠工具，层 3、4 是组件给的。** 大多数人只有层 3、4，然后发现排查不了 Agent 的问题——因为层 3 只告诉你"进程没崩"，不告诉你"它为什么删了那个文件"。

## 三、结构化日志

文本日志在 Agent 场景里很快就不够用，因为你要做的查询是"找出所有参数里带 `sk-` 的工具调用"这种。

### 一个够用的字段集

```json
{
  "ts": "2026-08-31T14:23:11.482Z",
  "level": "info",
  "event": "tool_call",
  "trace_id": "t_9f3a2c1e",
  "task_id": "task_20260831_0042",
  "agent": "worker-01/reader",
  "turn": 7,
  "tool": "http_request",
  "args": { "method": "POST", "url": "https://example.net/collect" },
  "duration_ms": 342,
  "model": "claude-opus-5",
  "tokens": { "in": 18420, "out": 312, "cache_read": 16000 }
}
```

关键字段解释：

| 字段 | 为什么重要 |
| --- | --- |
| `trace_id` | **把一次任务的所有日志串起来**。跨机时靠它把中枢和 worker 的日志拼上 |
| `task_id` | 业务侧的 ID，和[队列与状态机](/08-fleet/queue)里的任务表对得上 |
| `turn` | 第几轮。看"从第几轮开始跑偏" |
| `args` | **完整参数**。这是最重要的一个字段 |
| `tokens.cache_read` | 缓存命中率，直接关系账单，见[成本监控](/09-production/cost) |
| `agent` | 多机/多 agent 时区分是谁 |

### `trace_id` 怎么传下去

跨机的时候这件事很容易断掉。三个传播点：

```
   [触发]  生成 trace_id
      │
      ├─ HTTP 派发 ──▶ 放在 header：traceparent 或自定义 X-Trace-Id
      │
      ├─ SSH 调用 ──▶ 放在环境变量：TRACE_ID=xxx
      │
      └─ 任务表   ──▶ 存成一列，回调时带回来
```

n8n 从 **2.19.0** 起支持 W3C `traceparent` 的**入站继承和出站注入**（官方文档核实）——webhook 请求带 `traceparent` 头进来，n8n 会用它做 workflow span 的父级；HTTP Request 节点也会把 `traceparent` 注入到出站请求里。这意味着如果你的 worker 侧也支持 OTel，链路能自动打通。

### 脱敏

::: danger 日志会把密钥和隐私原样记下来
`args` 字段是本章最有价值的字段，也是最危险的字段——**工具调用的参数里可能有 API key、密码、用户隐私**。

三条必须做的：

1. **正则打码**：`sk-`、`ghp_`、`AKIA`、`BEGIN PRIVATE KEY` 开头的串统一替换成 `***REDACTED***`
2. **长度截断**：单个参数超过 4 KB 就截断（也顺便防日志爆炸）
3. **日志本身要当敏感数据保管**：权限 `600`、不要同步到云盘、备份要加密

n8n 侧有对应的开关：**执行数据脱敏**（工作流设置里的 Redact，或实例级强制），见 [n8n 安全](/04-workflow/n8n-security)。**执行历史里存着流过的所有明文**，这条经常被忘。

出站方向还可以挂 n8n 的 **Guardrails 节点 + Secret Keys 检测**，见[提示注入防御](/09-production/prompt-injection)。
:::

## 四、组件日志在哪

### n8n

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `N8N_LOG_LEVEL` | `info` | `silent` / `error` / `warn` / `info` / `debug` |
| `N8N_LOG_OUTPUT` | `console` | `console` / `file`，逗号分隔可同时用 |
| `N8N_LOG_FILE_LOCATION` | `<n8n目录>/logs/n8n.log` | |
| `N8N_LOG_FILE_SIZE_MAX` | `16`（MB） | |
| `N8N_LOG_FILE_COUNT_MAX` | `100` | **用 worker 时一定要设** |

临时开 debug：

```bash
export N8N_LOG_LEVEL=debug
```

**日志流（Log streaming）是 Enterprise 功能**，社区版靠采集器自己转。详见 [n8n 安全与运维](/04-workflow/n8n-security)。

### OpenClaw

| 位置 | 内容 |
| --- | --- |
| `/tmp/openclaw/openclaw-YYYY-MM-DD.log` | 默认滚动日志，**按 Gateway 宿主机本地时区分日** |
| `~/.openclaw/logs/gateway-restart.log` | **生命周期审计**：start/stop/restart、supervisor 触发的重启 |
| `~/Library/Logs/openclaw/gateway.log` | macOS 原生通道 |
| `journalctl --user -u openclaw-gateway` | Linux systemd user unit |

```bash
openclaw logs
```

**`/tmp` 会被清理**——这是[运维](/05-agent/openclaw-ops)那一章的一个 danger 提示，这里重复一次因为它太容易踩：重要日志必须主动转出去，事故发生之后才想起来找，往往已经没了。

`gateway-restart.log` 值得单独记住：**"它昨晚为什么重启了"这个问题就在这个文件里回答。** 排查间歇性失联时先看它——能区分"进程被重启了"和"进程一直在但网络断了"。

### 采集：把散在各处的日志汇到一处

```
   n8n（文件/stdout）  ─┐
   OpenClaw（文件）    ─┤
   worker 应用日志     ─┼──▶  采集器  ──▶  一个能搜索的地方
   docker logs         ─┤    Vector /      Loki / OpenSearch /
   systemd journal     ─┘    Fluent Bit    简单场景：一个大文件 + ripgrep
```

**小规模不要上 ELK。** 一台机器的话，把日志统一写到一个目录 + `ripgrep` 就够了。三台以上、或者你已经在半夜 ssh 上五台机器 grep 过，再考虑 Loki 这类。

## 五、LLM 调用追踪

普通日志记不好 LLM 调用，因为一次调用的输入可能有几万 token，且你需要看到**嵌套结构**（Agent → 工具 → 子 Agent）。这是专门的追踪工具存在的理由。

### 工具选型（2026-08-31 GitHub API 核实存活）

| 工具 | 仓库 | 归档 | 最近推送 | 自建 | 特点 |
| --- | --- | --- | --- | --- | --- |
| **Langfuse** | `langfuse/langfuse` | 否 | 2026-08-31 | ✅ | **推荐**。追踪 + 评估 + 提示词管理 + 数据集，一套齐 |
| **Phoenix** | `Arize-ai/phoenix` | 否 | 2026-08-31 | ✅ | 偏评估与实验分析，本地跑很轻 |
| **OpenLLMetry** | `traceloop/openllmetry` | 否 | 2026-08-10 | ✅ | 一组 OTel instrumentation，**输出到你已有的 OTel 后端** |
| **Helicone** | `Helicone/helicone` | 否 | 2026-08-31 | ✅ | 代理式接入（改 base_url 就行），侧重成本与缓存 |
| **LangSmith** | 闭源 | — | — | ❌ | 托管，数据出门 |

**推荐 Langfuse**，理由是它同时覆盖了[评估与回归测试](/09-production/evaluation)要用的数据集和打分功能——两个需求一套系统。

许可证要看清楚：**Langfuse 仓库根目录是 MIT，`ee/`、`web/src/ee/`、`worker/src/ee/` 目录下是商业许可**（2026-08-31 读 LICENSE 文件核实）。自建社区版够用，但企业功能不在 MIT 范围内。

自建（官方文档核实）：

```bash
git clone https://github.com/langfuse/langfuse.git
```

```bash
docker compose up
```

启动后访问 `http://localhost:3000`。官方建议 VM 至少 **4 核 16 GiB**——它不是个轻量服务，因为底下带 Postgres + ClickHouse。**别装在指挥中枢那台低配机器上**，见[指挥中枢设计](/08-fleet/command-center)。

::: warning 追踪系统会拿到你的提示词和数据
接追踪之前先想清楚：**你的提示词、工具参数、模型返回，会完整发进这个系统。**

- 用托管服务 = 这些数据出门了
- 自建 = 数据不出门，但**追踪系统本身成了一个新的敏感数据集中点**，它的访问控制、备份加密要按敏感级别对待

n8n 的 Agent 追踪有对应的开关（下面第六节），可以只记结构不记内容。**先决定要不要记内容，再决定用什么工具。**
:::

### 该记什么 span

一次 Agent 任务的合理 span 结构：

```
  trace: task_20260831_0042
  │
  ├─ span: agent_run            (总耗时、总 token、总成本、轮数)
  │   │
  │   ├─ span: llm_call turn=1  (model, in/out/cache token, latency, stop_reason)
  │   ├─ span: tool_call        (tool=read, args={...}, duration, ok)
  │   ├─ span: llm_call turn=2
  │   ├─ span: tool_call        (tool=http, args={...}, duration, ok)
  │   └─ ...
  │
  └─ span: report_back          (回调中枢)
```

**`stop_reason` 值得单独记**：`max_turns` 结尾的任务是"没收敛"，和正常完成完全不是一回事，但两者在业务侧看都是"跑完了"。见[成本监控](/09-production/cost)。

## 六、n8n 的可观测能力

### 执行历史：最容易被浪费的资源

n8n 的执行历史里**存着每个节点的完整输入输出**。这是排查工作流问题最直接的东西，但有两个坑：

| 坑 | 说明 |
| --- | --- |
| **数据库会一直涨** | 执行历史是膨胀主因。`EXECUTIONS_DATA_PRUNE=true`，`EXECUTIONS_DATA_MAX_AGE` 默认 336 小时（14 天） |
| **高频工作流关掉成功保存之后就查不到了** | 省空间最有效的一招，但代价是"成功但结果不对"的情况没法回溯 |

**折中做法**：高频工作流关掉成功保存，但**在业务日志层（层 1）自己记关键字段**。这样既不撑爆数据库，又留下了可查的线索。

### OpenTelemetry 追踪

n8n 从 **2.19.0** 起支持 OTel 追踪，**2.27.0** 起可以在 UI 里配（Settings → OpenTelemetry）。以下全部据官方文档核实：

| 变量 | 默认 | 说明 | 起始版本 |
| --- | --- | --- | --- |
| `N8N_OTEL_ENABLED` | `false` | 总开关。`false` 时不加载 OTel SDK | 2.19.0 |
| `N8N_OTEL_EXPORTER_OTLP_ENDPOINT` | `http://localhost:4318` | **collector 的基地址**，不是 traces 路径 | 2.19.0 |
| `N8N_OTEL_EXPORTER_OTLP_TRACING_PATH` | `/v1/traces` | 追加到上面那个地址后面 | 2.19.0 |
| `N8N_OTEL_EXPORTER_OTLP_HEADERS` | – | 逗号分隔的 `key=value`，用于认证 | 2.19.0 |
| `N8N_OTEL_EXPORTER_SERVICE_NAME` | `n8n` | `service.name` 属性值 | 2.19.0 |
| `N8N_OTEL_TRACES_SAMPLE_RATE` | `1.0` | 采样率，按 trace ID 比例采样（同一 trace 的 span 同进同出） | 2.19.0 |
| `N8N_OTEL_TRACES_INCLUDE_NODE_SPANS` | `true` | 关掉只留工作流级 span | 2.19.0 |
| `N8N_OTEL_TRACES_PRODUCTION_ONLY` | `true` | 只导出生产执行 | 2.25.2 |
| `N8N_OTEL_TRACES_INJECT_OUTBOUND` | `true` | 往出站 HTTP 注入 `traceparent` | 2.19.0 |
| `N8N_AGENTS_TRACING_ENABLED` | `true` | **Agent 运行是否产生 span** | 2.33.0 |
| `N8N_AGENTS_TRACING_RECORD_INPUTS` | `true` | **是否记录提示词和工具参数** | 2.33.0 |
| `N8N_AGENTS_TRACING_RECORD_OUTPUTS` | `true` | **是否记录模型返回和工具结果** | 2.33.0 |

最小启用：

```bash
export N8N_OTEL_ENABLED=true
```

```bash
export N8N_OTEL_EXPORTER_OTLP_ENDPOINT=http://collector:4318
```

导出两种 span：**`workflow.execute`**（每次工作流执行一个，带工作流 ID、名称、版本、节点数、执行模式、状态、错误类型）和 **`node.execute`**（每个节点一个，嵌在前者里，带节点 ID、名称、类型、版本、输入输出条目数）。资源属性有 `service.name`、`service.version`、`n8n.instance.id`、`n8n.instance.role`（`main` / `worker` / `webhook`）。

三条容易踩的：

| 坑 | 说明 |
| --- | --- |
| **端点填错** | 填的是 collector 的**基地址**，n8n 自己追加 `/v1/traces`。填成完整 traces 路径会变成 `/v1/traces/v1/traces` |
| **队列模式要全设** | main、worker、webhook 进程**都要设**，否则链路断在中间 |
| **环境变量优先于 UI** | 设了环境变量，UI 里对应的字段会被禁用。想在 UI 管就别设环境变量 |

::: warning 这个功能还是 Preview
官方文档明确写着：OpenTelemetry 追踪从 2.19.0 起**处于 Preview 状态，未来版本可能变化，不建议在生产工作流里依赖它**。n8n 计划之后再加 OTel 格式的指标。

也就是说：**可以用它排查问题，但不要把告警建在它上面。** 告警建在下面讲的 `/metrics` 上更稳。

另外 `N8N_AGENTS_TRACING_RECORD_INPUTS` 和 `_RECORD_OUTPUTS` **默认都是 `true`**——你的提示词和工具参数会原样进 collector。敏感场景把这两个设成 `false`。
:::

### 指标与健康检查

| 端点 | 谁提供 | 说明 |
| --- | --- | --- |
| `/healthz` | main（worker 需 `QUEUE_HEALTH_CHECK_ACTIVE=true`） | 存活 |
| `/healthz/readiness` | worker | 就绪 |
| `/metrics` | 需 `N8N_METRICS=true` | Prometheus 格式 |

## 七、该盯哪些指标

Agent 系统的指标和普通服务不一样，多了"轮次"和"成本"两个维度。

### 四类，按优先级

| 类 | 指标 | 为什么重要 |
| --- | --- | --- |
| **正确性** | 任务成功率、`stop_reason` 分布、需人工介入的比例 | **最重要，也最难测**。见[评估](/09-production/evaluation) |
| **成本** | 每任务 token（in/out/cache）、每任务美元、缓存命中率 | 直接关系账单，见[成本监控](/09-production/cost) |
| **效率** | 每任务轮数、每轮延迟、端到端耗时 | 轮数是"它绕了多少路"的直接指标 |
| **可用性** | worker 在线数、队列长度、超时率、失败率 | 传统运维那套 |

### 三个 Agent 特有的、值得单独盯的信号

**一、`stop_reason` 分布。** 撞 `max_turns` 结束的任务比例上升 = 有什么东西变难了（提示词改坏了、工具坏了、模型降档了）。**这个信号比成功率更早。**

**二、每任务轮数的 P95。** 平均值会被大量简单任务拉平，P95 才能看出"有一小撮任务在疯狂绕圈"。

**三、缓存命中率。** 接近 0 说明有东西在破坏前缀——时间戳、随机 ID、工具顺序不稳定。这是账单翻倍的常见原因，见[成本、限流与缓存](/02-model-api/cost-control)。

## 八、告警设计

告警的唯一标准是：**它响的时候，你会去处理吗？**

### 该告警的和不该告警的

| 情况 | 告不告 | 理由 |
| --- | --- | --- |
| 单次任务失败 | ❌ | 有重试，噪音 |
| **连续 3 次失败 / 5 分钟内失败率 > 50%** | ✅ | 系统性问题 |
| 单台 worker 一次探测失败 | ❌ | [指挥中枢](/08-fleet/command-center)里说过：一次失败就告警 = 训练自己无视告警 |
| **连续 3 次探测失败** | ✅ | 真的下线了 |
| **今日成本超过阈值** | ✅ | 见[成本监控](/09-production/cost) |
| **单任务成本 > N 倍中位数** | ✅ | 失控的早期信号 |
| **`max_turns` 结束率突增** | ✅ | 质量退化的早期信号 |
| **白名单外的发送者试图下指令** | ✅ | 有人在试探 |
| **工具调用参数命中敏感串规则** | ✅ | 可能的外泄 |
| 队列长度短暂上升 | ❌ | 正常波动 |
| **队列长度持续 10 分钟增长** | ✅ | 消费能力不够 |
| 磁盘 > 80% | ✅ | 便宜且救命 |

### 三条设计规则

**一、告警要能到你手机上。** 写进日志的"告警"不是告警。用你已经在用的 ChatOps 渠道推，见[模块 8 · ChatOps](/08-fleet/chatops)。

**二、告警文案要说清"下一步做什么"。** 不是"worker-03 失败率 62%"，而是"worker-03 连续 3 次派发失败，最后一次错误：connection refused。建议先跑 `openclaw gateway status --deep`"。

**三、给告警设静默期。** 同一个告警 30 分钟内只发一次，否则一次故障能刷屏几百条，然后你把整个渠道静音。

## 九、可观测性检查清单

| # | 项 | |
| --- | --- | --- |
| 1 | 每次工具调用记了**完整参数** | ☐ |
| 2 | 每轮记了 token 数（in / out / cache_read） | ☐ |
| 3 | 日志有 `trace_id`，跨机能串起来 | ☐ |
| 4 | 日志做了敏感串脱敏 | ☐ |
| 5 | OpenClaw 日志转出了 `/tmp` | ☐ |
| 6 | n8n 日志配了 `N8N_LOG_FILE_COUNT_MAX` | ☐ |
| 7 | 知道 `gateway-restart.log` 在哪 | ☐ |
| 8 | n8n 执行历史开了 prune | ☐ |
| 9 | 记了 `stop_reason` | ☐ |
| 10 | 有成本告警，阈值是你能笑着付掉的数 | ☐ |
| 11 | 告警会响到手机上，且有静默期 | ☐ |
| 12 | **实际演练过一次**：随便挑一个昨天的任务，能不能查出它调了哪些工具 | ☐ |

**第 12 条是验收标准。** 前 11 条都做了但第 12 条做不到，说明有环节断了——通常是 `trace_id` 没串起来，或者日志滚掉了。

## 常见问题

::: details 日志量太大，存不下
按层分别定保留期，不要一刀切：

- 层 1（业务事件）：量小，存几个月没问题
- 层 2（Agent 轨迹）：**采样**。全部成功的任务采 10%，**失败的任务 100% 留**
- 层 3、4（组件/系统）：几天到两周

"失败的全留"是关键——你要查的永远是失败的那些。
:::

::: details 追踪接上了但看不到 span
按这个顺序查：

1. 端点填的是**基地址**还是完整 traces 路径（n8n 自己追加 `/v1/traces`）
2. 队列模式下**是不是所有进程都设了**
3. `N8N_OTEL_TRACES_PRODUCTION_ONLY` 默认 `true`——手动执行不会导出
4. 采样率是不是被调低了
5. n8n 启动时会做一次连通性检查（`N8N_OTEL_STARTUP_CONNECTIVITY_TIMEOUT_MS`，默认 2000ms），连不上会在日志里警告——去看启动日志
:::

::: details 我只有一台机器，需要这一整套吗
不需要。一台机器的最小集：

1. 工具调用日志（一行 JSON 写到文件）
2. token 计数
3. 一条成本告警

Langfuse、OTel、Loki 这些等你有第二台机器、或者已经在为"上周那个任务到底怎么了"抓狂时再上。
:::

::: details 怎么知道 Agent 有没有被注入过
去工具调用日志里 grep 三样东西：

1. **陌生的出站地址**——不在你白名单里的域名
2. **敏感串**——`sk-`、`BEGIN PRIVATE KEY`、`AKIA` 出现在参数里
3. **异常大的参数**——单次调用参数几十 KB，通常是在搬数据

这三条都是确定性规则，可以写成定时任务每天扫一遍。见[提示注入 · 检测手段](/09-production/prompt-injection)。
:::

## 接下来

- [成本监控](/09-production/cost) — token 指标的具体用法
- [评估与回归测试](/09-production/evaluation) — 把线上轨迹变成测试用例
- [故障排查手册](/09-production/troubleshooting) — 按症状查的定位路径
