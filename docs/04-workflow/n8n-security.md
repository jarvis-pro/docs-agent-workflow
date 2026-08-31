# 安全与运维

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

n8n 是一台**存着你全部凭据、还能执行代码的机器**。它被攻破的后果比大多数自建服务都严重。这一章讲怎么不裸奔、怎么备份得能恢复、怎么升级不炸。

## 先想清楚威胁模型

| 你有什么 | 丢了之后 |
| --- | --- |
| 各家 SaaS 的 API token | 别人以你的身份发消息、改数据、花钱 |
| 数据库连接串 | 数据全泄 |
| 模型 API key | 账单爆炸 |
| Code 节点 / task runner | 在你的机器上执行任意代码 |
| Webhook 端点 | 被人随意触发工作流 |
| 执行历史 | 里面存着流过的所有明文数据 |

::: danger 最重要的一条：别把 n8n 的 UI 暴露到公网
一个能访问 n8n 编辑器的人，等于拿到了上面全部东西——他不需要看到凭据明文，直接建个工作流用那些凭据发请求就行。

**推荐做法，按优先级**：

1. **只绑 loopback + Tailscale 访问** —— 最安全也最方便，见[模块 8 · 组网](/08-fleet/networking)
2. **Cloudflare Tunnel + Cloudflare Access** —— 在 n8n 之前先过一层身份认证
3. **反代 + HTTPS + IP 白名单** —— 至少要有

如果外部服务必须回调你的 webhook，**只把 `/webhook/` 路径开出去**，UI 和 REST API 路径保持在内网。
:::

## 认证与账号

| 项 | 做法 |
| --- | --- |
| 实例所有者账号 | 第一次打开时创建，用强密码 + **打开 2FA** |
| 用户管理 | Settings → Users，别共用一个账号 |
| 公共 API | 不用就**关掉**（官方有 "Disable the public API" 一节的开关） |
| OAuth 回调 | 2.0 起 `N8N_SKIP_AUTH_ON_OAUTH_CALLBACK` 默认 `false`，别改回去 |

注意社区版**没有 SSO、没有工作流/凭据共享**——多人协作只能靠"大家都是完整用户"，权限粒度很粗。这本身就是"n8n 不该多人共用"的一个理由。

## n8n 2.0 收紧的安全默认值

2.0 把一批默认值改严了。**这些改动是好事，别为了跑通老工作流而改回去。**

::: danger 打 ⚠️ 的两项：官方文档自相矛盾，必须显式设置
`N8N_BLOCK_ENV_ACCESS_IN_NODE` 和 `N8N_RESTRICT_FILE_ACCESS_TO` 的 2.x 默认值，官方[破坏性变更页](https://docs.n8n.io/changelog/v20-breaking-changes.md)（说已收紧）和[环境变量参考页](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/security.md)（说仍是宽松值）给出了相反答案，核实于 2026-08-31。

**赌错的代价是你的 API Key 暴露给任何能编辑工作流的人——以及任何能影响工作流的 Agent。** 显式写上，别依赖默认值。详见 [n8n 部署](/04-workflow/n8n-install#节点)。
:::

| 变量 | 1.x 默认 | 2.x 默认 | 影响 |
| --- | --- | --- | --- |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `false` | ⚠️ 文档矛盾 | Code 节点和表达式能否读 `process.env` |
| `N8N_RESTRICT_FILE_ACCESS_TO` | 空 | ⚠️ 文档矛盾 | 文件访问白名单（分号分隔） |
| `N8N_BLOCK_FILE_ACCESS_TO_N8N_FILES` | `true` | `true` | 禁止访问 n8n 自己的配置文件 |
| `N8N_GIT_NODE_DISABLE_BARE_REPOS` | `false` | **`true`** | 禁止 Git 节点操作裸仓库 |
| `N8N_SKIP_AUTH_ON_OAUTH_CALLBACK` | `true` | **`false`** | OAuth 回调也要认证 |
| `NODES_EXCLUDE` | `[]` | **`["n8n-nodes-base.executeCommand", "n8n-nodes-base.localFileTrigger"]`** | 两个高危节点默认禁用 |
| 设置文件权限 | – | **要求 `0600`** | `N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS` |
| Task runners | 可选 | **默认开启** | 所有 Code 执行走 runner |

另外 `$evaluateExpression` 在 Code 节点里被移除了，见 [Code 节点](/04-workflow/n8n-code)。

### 该不该恢复 Execute Command 节点

**不该。** 恢复它（`NODES_EXCLUDE: "[]"`）意味着任何能编辑工作流的人都能在 n8n 容器里执行任意命令。

需要在机器上跑命令时，正确的做法是**把执行能力放在 n8n 外面**：起一个受控的 HTTP 服务（或[模块 5](/05-agent/) 的 Agent 运行时），n8n 通过 HTTP Request 调它。这样：

- 权限边界清晰（那个服务只能做它被允许做的事）
- 有独立的日志和审计
- n8n 被攻破不等于机器被攻破

## 凭据加密与密钥

`N8N_ENCRYPTION_KEY` 加密数据库里的凭据。规则：

- **自己生成、自己保管**，别让 n8n 随机生成后忘在容器里
- **main、所有 worker、所有 webhook 进程必须完全一致**
- 用 `_FILE` 后缀从 Docker secret 读，别写在 compose 里
- 丢了 = 所有凭据永久解不开

```bash
openssl rand -hex 32
```

### 密钥轮换（自建全版本可用）

n8n 现在用**两层密钥**模型：

```
N8N_ENCRYPTION_KEY  （实例主密钥，部署时定，永不改变）
        │ 加密
        ▼
   数据加密密钥      （真正加密凭据的那把，可以轮换）
        │ 加密
        ▼
     凭据数据
```

打开轮换（**所有 main 和 worker 都要设**）：

```bash
export N8N_ENV_FEAT_ENCRYPTION_KEY_ROTATION=true
```

重启后 n8n 自动生成初始的数据加密密钥。之后在 **Settings → Data Encryption Keys** 里点 **Rotate key** 轮换，或 `POST /encryption/keys`。轮换后新写入用新密钥，旧数据仍可读，下次更新该记录时静默重新加密。

::: danger 开启密钥轮换是单向操作，先备份数据库
一旦开启，n8n 开始用**带密钥标识的新格式**写敏感数据。

- **不能关回去**：删掉或设 `false`，开启之后写入的所有数据**永久不可读**
- **不能降级 n8n 版本**：老版本认不了新格式

所以顺序是：**先做完整数据库备份 → 再开启**。另外 n8n 3.0 计划**默认开启密钥轮换**，提前了解一下没坏处。
:::

## 安全审计

n8n 自带审计命令，能扫出常见问题：

```bash
docker compose exec n8n n8n audit
```

也可以 `POST /audit`（需要实例所有者身份），或者用 **n8n 节点**（Resource = Audit，Operation = Generate）把它做成定时工作流。

报告分五块：

| 报告 | 查什么 |
| --- | --- |
| **Credentials** | 没被任何工作流使用 / 没被已发布工作流使用 / 长期未活跃的凭据 |
| **Database** | SQL 节点的 Execute Query 和 Query Parameters 字段里用了表达式（**SQL 注入风险**）、未使用的参数字段 |
| **File system** | 哪些节点在碰文件系统 |
| **Nodes** | 官方认定的高危节点、社区节点、自定义节点 |
| **Instance** | **没加认证的 webhook**、缺失的安全设置、实例版本是否过旧 |

::: tip 把 audit 做成每周自动跑的工作流
用 Schedule Trigger + n8n 节点（Audit / Generate）+ 一个 IF 判断，有新增风险项就推 Telegram。

最值得盯的是 **Instance 报告里的"未受保护的 webhook"**——这是最容易被忘记的口子：调试时建了个没认证的 webhook，然后就一直留在那了。
:::

## 其他值得配的开关

| 设置 | 说明 |
| --- | --- |
| **SSRF 保护** | 一组 env 变量，防止工作流被诱导去请求内网地址。有 HTTP Request 节点接收外部 URL 的场景必开 |
| **执行数据脱敏** | 工作流设置里的 Redact，或实例级强制（`redact-execution-data`）。执行历史里存着流过的所有明文 |
| `N8N_DIAGNOSTICS_ENABLED=false` | 关遥测 |
| `N8N_CONTENT_SECURITY_POLICY` | helmet.js 的 CSP 配置 |
| **表达式引擎** | `N8N_EXPRESSION_ENGINE=vm` 把表达式放进 V8 isolate 沙箱，见[数据结构与表达式](/04-workflow/n8n-data) |
| **Task runner 加固** | 生产用 `N8N_RUNNERS_MODE=external`，见 [Code 节点](/04-workflow/n8n-code) |

## 备份：能恢复的才叫备份

三样东西缺一不可：

```bash
docker compose exec -T postgres pg_dump -U n8n n8n | gzip > n8n-db-$(date +%F).sql.gz
```

```bash
docker run --rm -v n8n_data:/data -v $(pwd):/backup alpine tar czf /backup/n8n-data-$(date +%F).tar.gz -C /data .
```

```bash
cp .env .env.backup-$(date +%F)
```

| 备份物 | 里面是什么 |
| --- | --- |
| Postgres dump | 工作流、凭据（**密文**）、执行历史、Data tables、用户 |
| `n8n_data` 卷 | settings 文件、自定义节点、本地文件 |
| `.env` | **`N8N_ENCRYPTION_KEY`**——没有它，上面两个都白备 |

::: warning 没演练过的备份等于没有备份
真正会出事的场景不是"忘了备份"，而是"备份了但恢复不了"。至少做一次完整演练：

1. 在另一台机器（或另一个 compose 项目）起一套空的 n8n + Postgres
2. **先设好一样的 `N8N_ENCRYPTION_KEY`**，再导入数据库
3. 起服务，登录，**打开一个用了凭据的工作流，手动跑一次**
4. 确认凭据能用、定时任务能正常发布

跑通一次，你才知道自己的备份是有效的。之后每次改架构（换数据库、上队列模式）都值得重跑一遍。
:::

## 升级策略

n8n **每周二发一个 minor**，官方建议至少每月更新一次。个人自建的务实节奏：

| 频率 | 做什么 |
| --- | --- |
| 每月 | 升一次 minor，升之前看 changelog |
| 大版本（2.x → 3.0） | 单独安排，**先在测试实例上跑通再动生产** |
| 出安全公告时 | 立刻升 |

标准流程：

```bash
docker compose exec -T postgres pg_dump -U n8n n8n | gzip > pre-upgrade-$(date +%F).sql.gz
```

改 compose 里的版本号，然后：

```bash
docker compose pull
```

```bash
docker compose up -d
```

几条硬规则：

- **钉死版本号**（`n8nio/n8n:2.36.8`），别用 `stable` / `latest`
- 队列模式下 **`n8nio/runners` 的版本必须和 `n8nio/n8n` 一致**
- 队列模式升级顺序：先 main 和 webhook，再逐个滚动 worker
- 升级前必看 [changelog](https://docs.n8n.io/changelog/release-notes.md)

**3.0 会带来的破坏性变更**（2026 年 10 月）：npm 安装彻底不支持；Function / Function Item / Item Lists 节点移除；AI Agent v1 移除；`$getPairedItem` 移除；Chat Hub 退役；`N8N_COMPRESSION_NODE_MAX_DECOMPRESSED_SIZE_BYTES` 从 2 GiB 降到 256 MiB、`N8N_COMPRESSION_NODE_MAX_ZIP_ENTRIES` 从 5000 降到 1000（要恢复就显式设回 `2147483648` 和 `5000`）。

## 日志

n8n 用 winston，靠环境变量配：

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `N8N_LOG_LEVEL` | `info` | `silent` / `error` / `warn` / `info` / `debug` |
| `N8N_LOG_OUTPUT` | `console` | `console` / `file`，逗号分隔可同时用 |
| `N8N_LOG_FILE_LOCATION` | `<n8n目录>/logs/n8n.log` | |
| `N8N_LOG_FILE_SIZE_MAX` | `16`（MB） | 单文件上限 |
| `N8N_LOG_FILE_COUNT_MAX` | `100` | 保留文件数。**用 worker 时一定要设** |

**日志流（Log streaming）是 Enterprise 功能**，普通日志社区版都有。

排查问题时临时开 debug：

```bash
export N8N_LOG_LEVEL=debug
```

## 监控与健康检查

| 端点 | 谁提供 | 说明 |
| --- | --- | --- |
| `/healthz` | main（worker 需 `QUEUE_HEALTH_CHECK_ACTIVE=true`） | 存活 |
| `/healthz/readiness` | worker | 就绪 |
| `/metrics` | 需 `N8N_METRICS=true` | Prometheus |

值得配的额外指标开关：`N8N_METRICS_INCLUDE_SCHEDULER_METRICS`（持久化调度器）、`N8N_METRICS_INCLUDE_POLL_TRIGGER_METRICS`（轮询触发器）。

**2.15 起支持 OpenTelemetry 工作流追踪**，可以接 Jaeger、Datadog、Grafana Tempo、Honeycomb、New Relic、Splunk。节点级和工作流级的自定义 span 属性是 Enterprise 功能。

要盯的四个信号：**执行失败率**、**队列长度**、**数据库大小增长**、**实例版本是否落后**。具体做法见[模块 9 · 可观测性](/09-production/observability)。

## 数据库会一直涨

执行历史是数据库膨胀的主因。三个开关：

```bash
export EXECUTIONS_DATA_PRUNE=true
```

`EXECUTIONS_DATA_MAX_AGE` 默认 `336` 小时（14 天），`EXECUTIONS_DATA_PRUNE_MAX_COUNT` 默认 `10000` 条。

高频工作流还可以在工作流设置里**关掉成功执行的保存**，只留失败的——这是最有效的一招。

另外 **Data tables 有每实例 200 MiB 的默认总量上限**（`N8N_DATA_TABLES_MAX_SIZE_BYTES`），到 80% 会警告，100% 硬停止写入。用 Data table 做去重表时要留意。

## 接下来

- [实用配方集](/04-workflow/n8n-recipes) — 把这一章的规矩落到具体工作流里
- [模块 9 · 安全加固](/09-production/security) — 整个系统层面的安全
- [模块 9 · 备份与灾备](/09-production/backup) — 更完整的备份方案
