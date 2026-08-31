# 队列模式与扩展

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

单进程的 n8n 有个硬上限：所有执行都挤在一个 Node.js 进程里。队列模式把执行搬到独立的 worker 上，横向加机器就能扩容。

**而且它在社区版是免费的**——这一点被误传了太多次。

::: tip 队列模式免费，多主才收费
官方原文写得很清楚：多主模式（multi-main）是 Enterprise 功能，而**队列模式是包含在内的**。

社区版能用的：`EXECUTIONS_MODE=queue`、任意数量的 worker 进程、独立的 webhook 进程。
社区版没有的：多个 **main** 实例做高可用、Settings 里查看运行中 worker 的那个 UI 页面。

对个人和小团队来说，**一个 main + N 个 worker 完全够用，一分钱不花**。
:::

## 什么时候该上

| 信号 | 要不要上 |
| --- | --- |
| 执行经常排队，CPU 长期打满 | ✅ 上 |
| 有耗时长的工作流（AI 调用、大文件处理）堵住别的任务 | ✅ 上 |
| 想让 n8n 升级/重启时不中断正在跑的任务 | ✅ 上（worker 可以逐个滚动重启） |
| 想把执行分散到多台机器 | ✅ 上 |
| 每天几十次执行，都是秒级 | ❌ 不必，纯属给自己找运维活 |
| 还在用 SQLite | ❌ **先迁 Postgres**，队列模式必须 Postgres |

## 架构

```
                       ┌─────────────────┐
   webhook 请求 ──────▶│  webhook 进程    │──┐
                       │ (可多个副本)      │  │
                       └─────────────────┘  │
                                            │  创建 execution
   定时器 / 编辑器 ────▶┌─────────────────┐  │  推 execution ID
                       │   main 进程      │──┼──────────┐
                       │ (社区版只能一个)   │  │          │
                       └────────┬────────┘  │          ▼
                                │           │   ┌──────────────┐
                                │           └──▶│    Redis     │
                    完成通知 ◀───┘               │  (BullMQ)    │
                                                └──────┬───────┘
                                                       │ 取任务
                              ┌────────────────────────┼───────────┐
                              ▼                        ▼           ▼
                        ┌──────────┐            ┌──────────┐  ┌──────────┐
                        │ worker 1 │            │ worker 2 │  │ worker N │
                        └────┬─────┘            └────┬─────┘  └────┬─────┘
                             └───────────┬───────────┴─────────────┘
                                         ▼
                                  ┌─────────────┐
                                  │  Postgres   │  读工作流定义 / 写执行结果
                                  └─────────────┘
```

完整流程：

1. main 管定时器和 webhook 注册，事件到达时**创建一条 execution 记录**
2. 把 execution ID 推进 **Redis**（BullMQ 队列）
3. 某个 worker 领走这个 ID
4. worker **从数据库读工作流定义**并执行
5. 结果写回数据库
6. 完成信号发回 Redis，Redis 通知 main

注意第 4 步：**队列里传的只是一个 ID，不是数据**。所有 worker 必须能访问同一个数据库。

## 前置条件

| 组件 | 要求 |
| --- | --- |
| **Postgres** | 必需。官方明确**不支持/不推荐** SQLite 跑队列模式 |
| **Redis** | 必需，做队列 |
| **`N8N_ENCRYPTION_KEY`** | **main、每个 worker、每个 webhook 进程必须完全一致**，否则 worker 解不开凭据 |

```bash
docker run --name some-redis -p 6379:6379 -d redis
```

## 三种进程

| 命令 | 角色 | 数量 |
| --- | --- | --- |
| `n8n`（默认） | **main**：UI、API、定时器、webhook 注册、任务分发 | 社区版 **1 个** |
| `n8n worker` | **worker**：真正执行工作流 | 任意多个 |
| `n8n webhook` | **webhook 进程**：只接收 webhook 请求 | 0 个或多个（可选） |

worker 和 webhook 进程**都不提供 UI**。

## Docker Compose 全套

```yaml
x-n8n-common: &n8n-common
  image: n8nio/n8n:2.36.8
  restart: unless-stopped
  environment: &n8n-env
    EXECUTIONS_MODE: queue
    N8N_ENCRYPTION_KEY: ${N8N_ENCRYPTION_KEY}

    DB_TYPE: postgresdb
    DB_POSTGRESDB_HOST: postgres
    DB_POSTGRESDB_PORT: "5432"
    DB_POSTGRESDB_DATABASE: ${POSTGRES_DB}
    DB_POSTGRESDB_USER: ${POSTGRES_USER}
    DB_POSTGRESDB_PASSWORD: ${POSTGRES_PASSWORD}

    QUEUE_BULL_REDIS_HOST: redis
    QUEUE_BULL_REDIS_PORT: "6379"

    GENERIC_TIMEZONE: Asia/Shanghai
    TZ: Asia/Shanghai
  depends_on:
    postgres:
      condition: service_healthy
    redis:
      condition: service_started

services:
  postgres:
    image: postgres:18
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
      PGDATA: /var/lib/postgresql/data
    volumes:
      - db_storage:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h localhost -U ${POSTGRES_USER} -d ${POSTGRES_DB}"]
      interval: 5s
      timeout: 5s
      retries: 10

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    volumes:
      - redis_data:/data

  n8n-main:
    <<: *n8n-common
    ports:
      - "5678:5678"
    volumes:
      - n8n_data:/home/node/.n8n

  n8n-worker:
    <<: *n8n-common
    command: worker --concurrency=5
    deploy:
      replicas: 2

  n8n-webhook:
    <<: *n8n-common
    command: webhook
    ports:
      - "5679:5678"

volumes:
  db_storage:
  redis_data:
  n8n_data:
```

单独起一个 worker 容器时：

```bash
docker run --name n8n-worker -e EXECUTIONS_MODE=queue n8nio/n8n:2.36.8 worker --concurrency=5
```

::: danger 加密密钥不一致 = worker 全部失败
每个 worker 和 webhook 进程都必须拿到**和 main 完全一样的** `N8N_ENCRYPTION_KEY`。

不一致的表现很迷惑：任务能被领走、能开始执行，但一到需要凭据的节点就报解密相关的错误。上面 compose 里用 YAML 锚点（`&n8n-env`）共享环境变量就是为了避免手抖漏配。
:::

## 环境变量

### Redis

| 变量 | 默认 |
| --- | --- |
| `QUEUE_BULL_REDIS_HOST` | `localhost` |
| `QUEUE_BULL_REDIS_PORT` | `6379` |
| `QUEUE_BULL_REDIS_USERNAME` | – |
| `QUEUE_BULL_REDIS_PASSWORD` | – |
| `QUEUE_BULL_REDIS_DB` | `0` |
| `QUEUE_BULL_REDIS_TIMEOUT_THRESHOLD` | `10000`（ms） |
| `QUEUE_BULL_REDIS_TLS` | `false` |
| `QUEUE_BULL_REDIS_CLUSTER_NODES` | – |
| `QUEUE_BULL_REDIS_DUALSTACK` | `false` |
| `QUEUE_BULL_PREFIX` | – |

### Worker

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `QUEUE_HEALTH_CHECK_ACTIVE` | `false` | 开了才有 `/healthz` |
| `QUEUE_HEALTH_CHECK_PORT` | `5678` | |
| `QUEUE_WORKER_LOCK_DURATION` | `60000`（ms） | 任务锁时长 |
| `QUEUE_WORKER_LOCK_RENEW_TIME` | `10000`（ms） | 续锁间隔 |
| `QUEUE_WORKER_STALLED_INTERVAL` | `30000`（ms） | 检查僵死任务的间隔 |
| `OFFLOAD_MANUAL_EXECUTIONS_TO_WORKERS` | `false` | 把编辑器里的手动执行也扔给 worker |
| `N8N_GRACEFUL_SHUTDOWN_TIMEOUT` | `30`（秒） | 优雅退出等待时间 |
| `N8N_CONCURRENCY_PRODUCTION_LIMIT` | `-1` | 生产执行并发上限，`-1` 不限 |

`--concurrency` 默认 **10**。官方建议**不要低于 5**，太低会浪费；也别设太高，每个并发执行都会占数据库连接。

::: warning 2.0 移除了 stalled job 的自动重试
`QUEUE_WORKER_MAX_STALLED_COUNT` 在 2.0 被移除了——Bull 的重试机制没了，**僵死任务不会自动重跑**。

后果：worker 被 OOM kill、机器断电这类硬故障，正在跑的那个执行就丢了，没有自动补偿。

对策：① 关键工作流做成幂等（见[错误处理](/04-workflow/n8n-error)）② 用 Data table 记录处理状态，配一个定时的"扫描未完成任务"补偿工作流 ③ 监控 `n8n_scheduler_*` 和队列长度指标。
:::

## 负载均衡与路由

有多个 webhook 进程时，路由规则是硬性的：

| 路径 | 必须路由到 |
| --- | --- |
| `/webhook/*` | **webhook 进程** |
| `/webhook-waiting/*` | **webhook 进程** |
| `/webhook-test/*` | **main 进程**（不能走 webhook 进程！） |
| `/mcp*` | **单个固定的 webhook 副本**（见下） |
| 其余（UI、REST API） | **main 进程** |

官方建议**不要把 main 放进负载均衡池**。可选地在 main 上设 `N8N_DISABLE_PRODUCTION_MAIN_PROCESS=true`，让它彻底不处理生产 webhook。

::: warning MCP 流量必须固定到一个副本
n8n 的 MCP Server Trigger 用的是 SSE 或 streamable HTTP——**长连接**。

如果负载均衡把 `/mcp*` 的请求轮询分发到多个 webhook 副本，连接会不断被打断，表现是 MCP 客户端反复重连、工具列表拉不到。

**所有 `/mcp*` 流量必须路由到同一个专用的 webhook 副本。** 反代那边还得关掉缓冲：

```
location /mcp/ {
    proxy_http_version          1.1;
    proxy_buffering             off;
    gzip                        off;
    chunked_transfer_encoding   off;
    proxy_set_header            Connection '';
}
```
:::

## 二进制数据：队列模式的一个真问题

| 模式 | 队列模式下可用？ |
| --- | --- |
| `memory` | ❌ **2.0 已移除** |
| `filesystem` | ❌ **不支持**（worker 和 main 不共享文件系统） |
| `database` | ✅ 队列模式的默认 |
| `s3` | ✅ 但**外部二进制存储是 Enterprise 功能** |

用 `N8N_DEFAULT_BINARY_DATA_MODE` 配置。

现实一点说：**社区版跑队列模式时，二进制数据只能走 `database`**——文件内容进 Postgres。小文件没问题，大文件会让数据库迅速膨胀。

对策：别让大文件进 n8n。文件处理让外部服务做，n8n 只传 URL 和元数据。这条建议在[实用配方集](/04-workflow/n8n-recipes)的"文件处理"一节展开。

### 大 webhook 响应（2.34.0 起）

webhook 响应要经过 Redis 中转回 main/webhook 进程，大响应会撑爆 Redis 内存：

```bash
export N8N_WEBHOOK_RESPONSE_RELAY_SIZE_MAX=64
```

单位 MiB，默认 64。**Redis 每个响应大约会占用该值 1.5 倍的内存**。

超大响应可以走对象存储卸载：

```bash
export N8N_WEBHOOK_RESPONSE_RELAY_OFFLOAD_ENABLED=true
```

升级顺序有讲究：**先把 main 和 webhook 进程升到 2.34.0+，再在 worker 上打开 offload**。反过来做会出现 worker 卸载了但 main 不认识的情况。

## 多主（Enterprise）

社区版只能有一个 main。Enterprise 的多主模式：

| 变量 | 说明 |
| --- | --- |
| `N8N_MULTI_MAIN_SETUP_ENABLED` | 所有 main 都要设 `true` |
| `N8N_MULTI_MAIN_SETUP_KEY_TTL` | `10`（秒） |
| `N8N_MULTI_MAIN_SETUP_CHECK_INTERVAL` | `3`（秒） |

要求：队列模式 + Postgres + Redis，**所有 main 的版本必须完全一致**，负载均衡要开**粘性会话**。Leader 负责"至多执行一次"的任务（触发器、清理），follower 提供 API/UI/webhook。

自建想做高可用又不想买 Enterprise，务实的替代方案是：**main 单点 + 快速恢复**——main 无状态化（数据全在 Postgres），配好健康检查和自动重启，加上定时备份。见[安全与运维](/04-workflow/n8n-security)。

## 观测

worker 进程暴露的端点：

| 端点 | 说明 |
| --- | --- |
| `/healthz` | 存活（需要 `QUEUE_HEALTH_CHECK_ACTIVE=true`） |
| `/healthz/readiness` | 就绪 |
| `/metrics` | Prometheus 指标（需要 `N8N_METRICS=true`） |

要盯的几个信号：**队列长度**（在涨说明 worker 不够）、**worker CPU/内存**、**数据库连接数**、**执行失败率**。具体做法见[模块 9 · 可观测性](/09-production/observability)。

## 接下来

- [安全与运维](/04-workflow/n8n-security) — 扩容之后攻击面也变大了
- [实用配方集](/04-workflow/n8n-recipes) — 并发控制的工作流写法
- [模块 8 · 队列与状态机](/08-fleet/queue) — 把这套思路用到多机任务派发上
