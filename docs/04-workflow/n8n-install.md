# n8n 部署

> **最后实测**：2026-08-31 · **对应版本**：`stable` = **2.36.8**
>
> n8n 每周二发一个 minor。命令有出入时以 [docs.n8n.io](https://docs.n8n.io) 为准（每页 URL 后加 `.md` 可拿到 Markdown 原文）。

## 部署方式怎么选

| 方式 | 适合 | 说明 |
| --- | --- | --- |
| **一行安装脚本** | 想最快跑起来 | 官方新增，自动生成完整 compose 栈 |
| **手写 Docker Compose** | **推荐**，想搞懂每一块 | 可控，方便加 Postgres / worker |
| **npm / npx** | ❌ **别用** | **n8n 3.0（2026 年 10 月）将彻底取消支持** |
| **n8n Cloud** | 不想运维 | 收费，且数据在别人那 |

::: danger npm 安装方式即将消失
`npm install n8n` 和 `npx n8n` 在 **n8n 3.0 起不再支持**，自建将只剩 Docker 一条路。

如果你现在还在用 npm 装，趁早迁到 Docker。搜到的老教程里 `npx n8n` 的写法就是过期标志。
:::

## 前置要求

| 项 | 要求 |
| --- | --- |
| Docker + Docker Compose | 必需。不熟的看[Docker 速成](/00-foundations/docker-primer) |
| 内存 | 官方 compose 栈要求 **≥4GB RAM / 2 vCPU**（因为自带沙箱服务） |
| 端口 | `5678`（Web UI + Webhook） |

## 方式一：一行安装（最快）

```bash
curl -fsSL https://get.n8n.io | sh
```

它会在当前目录创建 `./n8n/`，里面有 `compose.yml`、`searxng-settings.yml` 和一个生成了随机密钥的 `.env`，然后拉镜像启动。这个脚本是幂等的，重复跑不会搞坏。

升级：

```bash
curl -fsSL https://get.n8n.io | sh -s -- --upgrade
```

卸载：

```bash
docker compose -f ./n8n/compose.yml down -v
```

::: danger `-v` 会删掉所有数据
上面这条命令里的 `-v` 表示同时删除数据卷——你的工作流、凭据、执行历史全没了。只是想停服务的话用 `docker compose -f ./n8n/compose.yml down`（不带 `-v`）。
:::

**优点**：快。**缺点**：它生成的是官方那套完整栈，包含 AI Assistant 的沙箱服务，比较重。想搞清楚每一块干什么，走方式二。

## 方式二：手写 Docker Compose（推荐）

### 先理解官方 compose 现在长什么样

::: warning 一个容易困惑的变化
官方文档里的 compose 示例**已经不是简单的 n8n + Postgres 了**。现在默认包含一整套 AI Assistant 的代码执行沙箱：

| 服务 | 干什么 |
| --- | --- |
| `n8n` | 主服务 |
| `sandbox-certs` | 一次性任务，生成 mTLS 证书 |
| `sandbox-api` | 沙箱 API |
| `sandbox-runner-1` | **特权 Docker-in-Docker 容器** |
| `searxng` | 自带的网络搜索引擎 |

而且**默认不含 Postgres 也不含 Redis**，会回退到容器内的 SQLite。

如果你不用 n8n 内置的 AI Assistant（本手册的路线是用外部 Agent，不太需要它），这套沙箱可以不装——省内存，也少一个特权容器的攻击面。
:::

### 最小可用版本（SQLite）

先跑起来体验一下，适合本机试玩：

```yaml
# compose.yml
services:
  n8n:
    image: n8nio/n8n:2.36.8
    restart: unless-stopped
    ports:
      - "5678:5678"
    environment:
      # 时区——默认是纽约，一定要改
      GENERIC_TIMEZONE: Asia/Shanghai
      TZ: Asia/Shanghai
      # 本机 HTTP 访问必须关掉安全 cookie，否则登录不了
      N8N_SECURE_COOKIE: "false"
      # 加密密钥：加密数据库里的凭据，务必自己生成并保存好
      N8N_ENCRYPTION_KEY: ${N8N_ENCRYPTION_KEY}
      # 关掉遥测（可选）
      N8N_DIAGNOSTICS_ENABLED: "false"
    volumes:
      - n8n_data:/home/node/.n8n

volumes:
  n8n_data:
```

生成加密密钥并写进 `.env`：

```bash
echo "N8N_ENCRYPTION_KEY=$(openssl rand -hex 32)" >> .env
```

启动：

```bash
docker compose up -d
```

浏览器打开 `http://localhost:5678`，第一次会让你建管理员账号。

::: danger `N8N_ENCRYPTION_KEY` 丢了 = 所有凭据作废
这个密钥用来加密数据库里存的 API Key、密码等凭据。**弄丢了就再也解不开**，所有已保存的凭据都要重新填。

- 现在就把它备份到密码管理器
- 后面加 worker 时，**每个 worker 必须用完全相同的密钥**
:::

::: warning `N8N_SECURE_COOKIE` 这个坑
默认值是 `true`，意思是 cookie 只在 HTTPS 下发送。如果你用 `http://` 访问（本机或局域网 IP），**会出现"登录了但一直跳回登录页"的现象**，且没有明显报错。

本机开发设 `false`。上了 HTTPS 反代之后改回 `true`。
:::

::: tip 时区默认是纽约
`GENERIC_TIMEZONE` 默认值是 `America/New_York`。不改的话，你的定时任务会按美东时间跑——这是个非常常见的"为什么我的定时任务半夜才执行"的原因。
:::

### 生产版本（Postgres）

SQLite 适合单机试玩，正经用建议上 Postgres——尤其是你后面要开队列模式（**队列模式必须用 Postgres**）。

```yaml
# compose.yml
services:
  postgres:
    image: postgres:18
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: ${POSTGRES_DB}
      # ★ PG18 必须显式设置，否则数据卷挂了个寂寞
      PGDATA: /var/lib/postgresql/data
    volumes:
      - db_storage:/var/lib/postgresql/data
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -h localhost -U ${POSTGRES_USER} -d ${POSTGRES_DB}"]
      interval: 5s
      timeout: 5s
      retries: 10

  n8n:
    image: n8nio/n8n:2.36.8
    restart: unless-stopped
    depends_on:
      postgres:
        condition: service_healthy
    ports:
      - "5678:5678"
    environment:
      DB_TYPE: postgresdb
      DB_POSTGRESDB_HOST: postgres
      DB_POSTGRESDB_PORT: "5432"
      DB_POSTGRESDB_DATABASE: ${POSTGRES_DB}
      DB_POSTGRESDB_USER: ${POSTGRES_USER}
      DB_POSTGRESDB_PASSWORD: ${POSTGRES_PASSWORD}

      GENERIC_TIMEZONE: Asia/Shanghai
      TZ: Asia/Shanghai
      N8N_ENCRYPTION_KEY: ${N8N_ENCRYPTION_KEY}
      N8N_SECURE_COOKIE: "false"
      N8N_DIAGNOSTICS_ENABLED: "false"

      # 执行历史清理，不然数据库会一直涨
      EXECUTIONS_DATA_PRUNE: "true"
      EXECUTIONS_DATA_MAX_AGE: "336"          # 小时，14 天
      EXECUTIONS_DATA_PRUNE_MAX_COUNT: "10000"
    volumes:
      - n8n_data:/home/node/.n8n

volumes:
  db_storage:
  n8n_data:
```

`.env`：

```bash
POSTGRES_USER=n8n
POSTGRES_PASSWORD=<改成强密码>
POSTGRES_DB=n8n
N8N_ENCRYPTION_KEY=<openssl rand -hex 32 生成的>
```

::: danger Postgres 18 的三个坑（官方点名）
**1. 必须设 `PGDATA: /var/lib/postgresql/data`**

PG18 改了默认数据目录。不显式设置的话，卷挂载会落空，你的数据库每次重启都是空的——而且不报错，只是"数据莫名其妙没了"。

**2. 已有的旧版 PG 卷不能直接升到 18**

会报 `database files are incompatible with server`。必须先 `pg_dumpall` 备份、再导入新库。

**3. n8n 不会自动把 SQLite 迁移到 Postgres**

上面这套配置是给**全新实例**的。如果你已经用 SQLite 跑了一阵，切到 Postgres 意味着从空白开始。迁移方案见下面的"从 SQLite 迁移"。
:::

::: warning MySQL / MariaDB 已经不能用了
n8n 2.0 **移除了 MySQL/MariaDB 作为后端存储的支持**（MySQL *节点* 还在，那是用来连别人的 MySQL 的，两回事）。

老教程里 `DB_TYPE=mysqldb` 的写法现在跑不起来。只有 `sqlite` 和 `postgresdb` 两个选项。
:::

## 关键环境变量速查

### 网络与访问

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `N8N_HOST` | `localhost` | 主机名 |
| `N8N_PORT` | `5678` | 端口 |
| `N8N_PROTOCOL` | `http` | `http` / `https` |
| `N8N_LISTEN_ADDRESS` | `::` | 绑定地址 |
| `N8N_PATH` | `/` | 子路径部署 |
| `N8N_EDITOR_BASE_URL` | – | 对外的编辑器 URL |
| **`N8N_WEBHOOK_URL`** | – | **对外的 webhook 基地址** |
| `N8N_PROXY_HOPS` | `0` | 反代后面设 `1` |

::: warning `WEBHOOK_URL` 已经改名
老变量 `WEBHOOK_URL` 从 **2.35.0 起废弃**，新名字是 **`N8N_WEBHOOK_URL`**。旧名还能用（是别名），但 n8n 会打废弃警告，未来会删。
:::

### 安全

| 变量 | 2.x 默认 | 说明 |
| --- | --- | --- |
| `N8N_ENCRYPTION_KEY` | 随机 | **凭据加密密钥，必须自己设并备份** |
| `N8N_SECURE_COOKIE` | `true` | HTTP 访问时要设 `false` |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` | ⚠️ 见下方警告 | 屏蔽 Code 节点与表达式读 `process.env` |
| `N8N_RESTRICT_FILE_ACCESS_TO` | ⚠️ 见下方警告 | 文件访问白名单，分号分隔 |
| `N8N_GIT_NODE_DISABLE_BARE_REPOS` | **`true`** | |

::: danger 这两个安全开关的默认值，官方文档自相矛盾——请显式设置
核实于 2026-08-31，n8n 官方两个页面给出了**相反**的默认值：

| 官方来源 | `N8N_BLOCK_ENV_ACCESS_IN_NODE` | `N8N_RESTRICT_FILE_ACCESS_TO` |
| --- | --- | --- |
| [2.0 破坏性变更页](https://docs.n8n.io/changelog/v20-breaking-changes.md) | 默认改为 **`true`** | 默认 **`~/.n8n-files`** |
| [环境变量参考页](https://docs.n8n.io/deploy/host-n8n/configure-n8n/basic-configuration/use-environment-variables/security.md) | 默认 **`false`** | **无默认值**（空） |

两个页面都是官方的，无法判断哪个反映了当前代码行为。

**所以：不要依赖默认值，自己显式写上。** 这两个开关决定了「Code 节点和表达式能不能读到你的环境变量」以及「文件节点能读写哪些目录」——如果实际默认是宽松的那一版，而你以为是收紧的那一版，你的 API Key 就暴露给了任何能编辑工作流的人（以及任何能影响工作流的 Agent）。

```yaml
environment:
  N8N_BLOCK_ENV_ACCESS_IN_NODE: "true"
  N8N_RESTRICT_FILE_ACCESS_TO: "/data/n8n-files"
```

想确认你这个实例的真实行为，在 Code 节点里跑一次 `return [{json: {n: Object.keys(process.env).length}}]`——报错或拿到 0 就是被屏蔽了。
:::

### 节点

::: danger 两个常用节点在 2.0 被默认禁用了
`NODES_EXCLUDE` 的默认值现在是：

```json
["n8n-nodes-base.executeCommand", "n8n-nodes-base.localFileTrigger"]
```

也就是说 **Execute Command 节点和 Local File Trigger 节点开箱即用是找不到的**。老教程里用它们跑本地脚本的做法会直接卡住。

想恢复（**确认你理解风险再做**——Execute Command 让工作流能在容器里执行任意命令）：

```yaml
environment:
  NODES_EXCLUDE: "[]"
```

更好的做法是**别恢复**：需要执行命令时，走 HTTP 调用外部服务（比如模块 5 的 OpenClaw HTTP API），而不是让 n8n 直接 exec。这样权限边界清晰得多。
:::

### 执行数据

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `EXECUTIONS_MODE` | `regular` | `queue` 开队列模式 |
| `EXECUTIONS_DATA_PRUNE` | `true` | 自动清理旧执行记录 |
| `EXECUTIONS_DATA_MAX_AGE` | `336` | 小时（14 天） |
| `EXECUTIONS_DATA_PRUNE_MAX_COUNT` | `10000` | 最多保留条数 |
| `EXECUTIONS_DATA_SAVE_ON_SUCCESS` | `all` | 成功时存什么 |
| `EXECUTIONS_DATA_SAVE_ON_ERROR` | `all` | 失败时存什么 |
| `N8N_CONCURRENCY_PRODUCTION_LIMIT` | `-1` | 并发上限，`-1` 不限 |

::: tip 用 `_FILE` 后缀读 Docker secret
**任何** n8n 环境变量都支持加 `_FILE` 后缀，从文件读值：

```yaml
environment:
  N8N_ENCRYPTION_KEY_FILE: /run/secrets/n8n_key
```

比把密钥写在 compose 文件里安全。
:::

## 反向代理与 HTTPS

想从公网访问（或者只是想要 HTTPS），需要在前面放一层反代。

```yaml
environment:
  N8N_WEBHOOK_URL: https://n8n.example.com/
  N8N_EDITOR_BASE_URL: https://n8n.example.com/
  N8N_PROTOCOL: https
  N8N_PROXY_HOPS: "1"
  N8N_SECURE_COOKIE: "true"
```

反代那侧要传这三个头：

```
X-Forwarded-For
X-Forwarded-Host
X-Forwarded-Proto
```

`N8N_PROXY_HOPS` 要等于你前面反代的层数（一层就是 `1`）。设错会导致 n8n 拿到错误的客户端 IP，影响 IP 白名单和限流。

::: danger 别把 n8n 裸奔到公网
n8n 里存着你所有服务的凭据，还能执行代码。直接暴露到公网 = 把钥匙串挂在门口。

**推荐做法（按安全性排序）**：
1. **只绑 loopback + Tailscale 访问**（见[模块 8 · 组网](/08-fleet/networking)）——最安全，也最方便
2. Cloudflare Tunnel + Access 认证
3. 反代 + HTTPS + 强密码 + IP 白名单

Webhook 需要接收外部服务回调时，只把 `/webhook/` 路径暴露出去，UI 路径保持内网。
:::

## Webhook 的公网地址

::: warning `n8n --tunnel` 被删了
1.x 时代 `n8n start --tunnel` 能一键拿到一个公网 webhook 地址，用于本地开发。**这个功能在 2.0 被移除了。**

替代方案：
- **ngrok** / **localtunnel** — 临时调试
- **Cloudflare Tunnel** — 长期用，免费，还能加认证
:::

Cloudflare Tunnel 示例：

```bash
cloudflared tunnel --url http://localhost:5678
```

拿到临时域名后设进去：

```yaml
environment:
  N8N_WEBHOOK_URL: https://<你的隧道域名>/
```

## 验证部署

```bash
docker compose ps
```

```bash
docker compose logs -f n8n
```

健康检查端点：

```bash
curl http://localhost:5678/healthz
```

进 UI 后可以在 **Settings → 关于**（或右下角）确认版本号，跟你 compose 里钉的一致。

## 升级

::: tip 钉死版本号，别用 latest
```yaml
image: n8nio/n8n:2.36.8    # ✅ 明确
image: n8nio/n8n:stable    # ⚠️ 会自动跟着走
image: n8nio/n8n:latest    # ❌ 遗留 tag，语义已变
```

n8n 2.0 把发布通道 tag 改了：`latest` → **`stable`**，`next` → **`beta`**。旧 tag 目前还能解析，但未来大版本会删除。

每周都在发新版，钉死版本号能让你在自己选的时间升级，而不是某天重启容器之后突然发现工作流坏了。
:::

升级流程：

```bash
# 1. 先备份（见下）
# 2. 改 compose.yml 里的版本号
# 3. 拉新镜像并重建
docker compose pull
docker compose up -d
```

升级前**务必**看一眼[官方 changelog](https://docs.n8n.io/changelog/release-notes.md)有没有破坏性变更。

## 备份

三样东西要备：

```bash
# 1. 数据库
docker compose exec postgres pg_dump -U n8n n8n > n8n-backup-$(date +%F).sql

# 2. n8n 数据卷（含 settings 文件）
docker run --rm -v n8n_data:/data -v $(pwd):/backup alpine \
  tar czf /backup/n8n-data-$(date +%F).tar.gz -C /data .

# 3. .env 文件（尤其是 N8N_ENCRYPTION_KEY）
cp .env .env.backup-$(date +%F)
```

::: warning 备份了数据库但没备份加密密钥 = 白备份
数据库里的凭据是用 `N8N_ENCRYPTION_KEY` 加密的。恢复时密钥对不上，工作流能恢复但所有凭据都是乱码。
:::

## 从 SQLite 迁移到 Postgres

n8n **不提供**自动迁移。手工路线：

1. 在旧实例上，**Settings → 导入/导出**，或用 CLI 导出所有工作流和凭据
2. 起一个全新的 Postgres 实例，**用同一个 `N8N_ENCRYPTION_KEY`**
3. 导入工作流和凭据
4. 逐个检查凭据是否正常、定时任务是否需要重新发布

::: tip 用同一个加密密钥能省很多事
如果新旧实例的 `N8N_ENCRYPTION_KEY` 一致，导出的凭据能直接解开，不用一个个重填。
:::

## 常见问题

::: details 登录后一直跳回登录页
`N8N_SECURE_COOKIE` 是 `true` 但你在用 HTTP 访问。设成 `false`，或者上 HTTPS。
:::

::: details 定时任务时间不对
`GENERIC_TIMEZONE` 没设，默认是 `America/New_York`。设成 `Asia/Shanghai`，同时也设一下 `TZ`。

注意：改了之后已存在的工作流可能需要重新发布才生效。
:::

::: details 数据库重启后是空的
Postgres 18 的 `PGDATA` 没设。加上 `PGDATA: /var/lib/postgresql/data`。
:::

::: details 找不到 Execute Command 节点
2.0 默认禁用了。见上面的 `NODES_EXCLUDE` 说明——但更建议你不要打开它。
:::

::: details Webhook 收不到外部请求
按顺序查：
1. `N8N_WEBHOOK_URL` 设的是**外部能访问到的地址**吗？
2. 工作流**发布**了吗？（2.0 起叫 Publish，不叫 Activate）
3. 用的是 Production URL（`/webhook/`）还是 Test URL（`/webhook-test/`）？Test URL 只在你点了"Listen for Test Event"之后短暂有效。
4. 防火墙 / 反代规则放行了吗？
:::

::: details 容器起不来，日志说权限问题
2.0 起 settings 文件要求 `0600` 权限（`N8N_ENFORCE_SETTINGS_FILE_PERMISSIONS`）。如果你手动改过卷里的文件权限，修回来：
```bash
docker compose exec n8n chmod 600 /home/node/.n8n/config
```
:::

## 接下来

- [核心概念](/04-workflow/n8n-concepts) — 节点、触发器、凭据怎么回事
- [队列模式与扩展](/04-workflow/n8n-scale) — 想上多 worker 的话
- [安全与运维](/04-workflow/n8n-security) — 暴露到公网之前必读
