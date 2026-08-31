# Docker 速成

> **最后实测**：2026-08-31 · **对应版本**：Docker Engine `29.7.2` · Docker Compose `v5.4.0`（本机实跑）

这章**只讲你后面用得上的那部分 Docker**。不讲 Dockerfile 优化、多阶段构建、镜像分层缓存——那些是"造镜像"的知识，而本手册里 99% 的场景是**用别人造好的镜像**。

用得上的地方：[模块 4 的 n8n 部署](/04-workflow/n8n-install)、[模块 7 的向量库](/07-rag-memory/vector-db)、[模块 9 的沙箱隔离](/09-production/sandbox)。三个都绕不开。

## 为什么这份手册离不开 Docker

| 理由 | 说明 |
| --- | --- |
| **官方部署方式就是它** | n8n、Qdrant、Dify、LiteLLM 的一等公民安装方式都是容器。照着装最不容易出错 |
| **卸载干净** | 试完一个工具，`docker compose down -v` 就没了，不会在系统里留下一堆残骸 |
| **它是最便宜的隔离** | Agent 要跑不可信的命令时，容器是第一道边界。这是[模块 9](/09-production/sandbox)的地基 |

## 安装

**macOS / Windows**：装 Docker Desktop。Windows 上要在设置里勾选 WSL2 集成，然后在 WSL 的 Ubuntu 终端里用 `docker` 命令。

```bash
brew install --cask docker
```

**Linux**：用官方脚本装 Engine（不需要 Desktop）：

```bash
curl -fsSL https://get.docker.com | sh
```

装完把自己加进 `docker` 组，免得每条命令都要 `sudo`：

```bash
sudo usermod -aG docker $USER
```

**要重新登录才生效。** 验证：

```bash
docker info
```

不报 `Cannot connect to the Docker daemon` 就说明通了。

::: danger `docker` 组等同于 root
能连 Docker socket 的用户，可以启动一个挂载了宿主机根目录的特权容器——也就是能读写宿主机上任何文件。

**加进 `docker` 组等于给了这个用户 root。** 在个人机器上无所谓，在多人共用的服务器上要想清楚。这条在[模块 9 · 沙箱与隔离](/09-production/sandbox)里还会展开：**容器是隔离，但 Docker socket 是隔离的洞。**
:::

## 三个核心概念

新手的困惑几乎全部来自没分清这三样东西：

```
┌───────────────────────────────────────────────────────────────┐
│  镜像 Image ── 只读模板                                        │
│                                                               │
│  例：n8nio/n8n:2.36.8                                         │
│  性质：不可变。从 registry 拉下来，所有人拿到的都一样            │
│  类比：一个装好系统的光盘 / 一个类                              │
└───────────────────────────┬───────────────────────────────────┘
                            │ docker run
                            ▼
┌───────────────────────────────────────────────────────────────┐
│  容器 Container ── 镜像的一次运行                              │
│                                                               │
│  性质：可写层是临时的。容器删掉，改动全没                        │
│  类比：开机运行中的那台机器 / 一个实例                          │
│                                                               │
│  ⚠️ 同一个镜像可以同时跑 100 个容器，互不相干                    │
└───────────────────────────┬───────────────────────────────────┘
                            │ -v / --mount
                            ▼
┌───────────────────────────────────────────────────────────────┐
│  卷 Volume ── 独立于容器生命周期的数据                          │
│                                                               │
│  性质：容器删了它还在。这是你唯一能信任的存数据的地方             │
│  类比：外接硬盘                                                │
└───────────────────────────────────────────────────────────────┘
```

**一句话记住：镜像不变、容器随时可扔、数据必须放卷里。**

理解了这三层，后面所有"我的数据怎么没了"的问题都能自己诊断。

## `docker run` 的关键参数

绝大多数教程里的长命令，拆开就是这几个：

| 参数 | 作用 | 不加会怎样 |
| --- | --- | --- |
| `-d` | 后台运行 | 终端被占住，Ctrl+C 就停了 |
| `--name X` | 给容器起名 | 分配一个随机名，后续操作只能用 ID |
| `-p 主机:容器` | 端口映射 | 服务在容器里跑着，但你访问不到 |
| `-v 卷名:容器路径` | 挂卷 | **容器一删数据全没** |
| `-e KEY=VALUE` | 设环境变量 | 配置传不进去 |
| `--env-file .env` | 从文件批量设变量 | 一堆 `-e` 堆成一行 |
| `--restart unless-stopped` | 开机自启、崩溃重启 | 重启机器后服务不见了 |
| `--rm` | 退出后自动删容器 | 攒一堆停止的容器占磁盘 |
| `-it` | 交互式 + 终端 | 进不去 shell |
| `--network X` | 接到指定网络 | 走默认 bridge，**容器之间不能按名字互访** |
| `--gpus all` | 把 GPU 给容器 | 本地模型只能跑 CPU（见[模块 1](/01-local-llm/ollama)） |

一条典型命令拆解：

```bash
docker run -d --name ollama --restart unless-stopped -p 11434:11434 -v ollama:/root/.ollama ollama/ollama
```

读作：后台跑一个叫 `ollama` 的容器，崩了自动重启，把宿主机 `11434` 转到容器 `11434`，把名为 `ollama` 的卷挂到容器内 `/root/.ollama`（模型就存这儿），镜像是 `ollama/ollama`。

::: warning 端口映射的方向别记反
`-p 8080:5678` 是 **`宿主机端口:容器端口`**。浏览器访问 `localhost:8080`，流量进到容器的 `5678`。

写反了的典型症状：服务启动日志一切正常，但浏览器打不开。
:::

## 数据持久化：新手丢数据的头号原因

这一节是全章最重要的部分。

### 两种挂载方式

| | 命名卷（volume） | 绑定挂载（bind mount） |
| --- | --- | --- |
| 写法 | `-v n8n_data:/home/node/.n8n` | `-v ./data:/home/node/.n8n` |
| 怎么区分 | 冒号左边**不带 `/` 或 `.`** | 冒号左边是**路径** |
| 数据存哪 | Docker 自己管理的目录 | 你指定的宿主机目录 |
| 你能直接看到文件吗 | 不方便（要 `docker volume inspect` 找路径） | ✅ 就在你眼前 |
| 权限问题 | 少 | **多**（容器内用户 UID 和你不一致时写不进去） |
| 跨平台 | 一致 | macOS/Windows 上性能差一截 |
| 适合 | **数据库、应用状态** | **配置文件、代码、要用编辑器改的东西** |

**推荐组合**：状态用命名卷，配置用绑定挂载。n8n 的标准部署就是这个形状——`n8n_data` 卷存工作流和凭据，`.env` 文件绑定挂载进去。

还有第三种：**匿名卷**。`-v /data` 只写容器内路径，Docker 会建一个随机名字的卷。它能保住数据，但你几乎不可能再找到它——**当成"临时空间"用，别指望它**。

### 三条会让你丢数据的命令

```bash
docker compose down -v
```

`-v` 会**删掉这个 compose 项目的命名卷**。`docker compose down` 不带 `-v` 只删容器和网络，数据还在。**这两条命令差一个字符，后果差一个数据库。**

```bash
docker volume prune
```

删除所有**没有被任何容器使用**的卷。注意：容器被删掉之后，它的卷就变成"未使用"了——**你昨天 `docker rm` 了一个容器，今天 prune 就会顺手清掉它的数据。**

```bash
docker system prune -a --volumes
```

核弹级清理。`--volumes` 在当前版本的说明里写的是 "Prune anonymous volumes"（只清匿名卷），但**别把这个细节当护身符**——不同版本行为变过。

::: danger 备份不是 Docker 的事，是你的事
容器和卷都不是备份。宿主机磁盘挂了、你误删了卷、`prune` 手滑了，数据就没了。

**从第一天就做备份。** 卷的备份就是起一个临时容器把卷打包出来：

```bash
docker run --rm -v n8n_data:/data -v $(pwd):/backup alpine tar czf /backup/n8n-$(date +%F).tar.gz -C /data .
```

数据库类的服务应该用它自己的导出工具（比如 `pg_dump`），见 [n8n 部署](/04-workflow/n8n-install)里的备份小节。备份策略见[模块 9 · 备份与灾备](/09-production/backup)。
:::

## Docker Compose

一个服务用 `docker run` 还行，两个以上就该用 Compose 了——把配置写进文件，可读、可版本控制、可复现。

### 最小结构

```yaml
# compose.yml
services:
  app:                              # 服务名，也是容器间的 DNS 名
    image: n8nio/n8n:2.36.8         # 用哪个镜像（锁版本，别用 latest）
    restart: unless-stopped         # 重启策略
    ports:
      - "5678:5678"                 # 宿主机:容器
    environment:
      TZ: Asia/Shanghai             # 环境变量
    env_file:
      - .env                        # 也可以从文件读
    volumes:
      - app_data:/home/node/.n8n    # 命名卷
      - ./config:/config:ro         # 绑定挂载，:ro 表示只读
    depends_on:
      - db                          # 启动顺序（注意：只保证启动，不保证就绪）

  db:
    image: postgres:17
    restart: unless-stopped
    environment:
      POSTGRES_PASSWORD: ${DB_PASSWORD}
    volumes:
      - db_data:/var/lib/postgresql/data

volumes:
  app_data:                         # 声明命名卷
  db_data:
```

文件名用 `compose.yml`（新规范）或 `docker-compose.yml`（旧名，仍然支持）都行。

::: tip `depends_on` 不等于"等它准备好"
它只保证 `db` 容器**先启动**，不保证 Postgres **已经能接受连接**。应用容器常常在数据库还没就绪时就去连，然后崩掉。

两个解法：给应用配 `restart: unless-stopped`（崩了自动重来，最省事），或者给 `db` 加 `healthcheck` 并用 `depends_on: { db: { condition: service_healthy } }`。
:::

### 常用命令

| 命令 | 干什么 |
| --- | --- |
| `docker compose up -d` | 后台起全部服务（改了配置也用它，会自动重建） |
| `docker compose ps` | 看这个项目的容器状态 |
| `docker compose logs -f n8n` | 跟踪某个服务的日志 |
| `docker compose pull` | 拉取更新后的镜像 |
| `docker compose restart n8n` | 重启单个服务 |
| `docker compose exec n8n sh` | 进容器的 shell（容器必须在跑） |
| `docker compose run --rm n8n <cmd>` | 起一个一次性容器跑命令 |
| `docker compose stop` | 停止但不删除 |
| `docker compose down` | 停止并删除容器和网络，**保留卷** |
| `docker compose config` | 渲染出最终配置，排查变量替换问题时必用 |

升级一个 Compose 服务的标准三步是 `docker compose pull` → `docker compose up -d` → `docker compose logs -f`。**升级前先备份卷**，理由见上一节。

## 网络：容器之间怎么互相访问

这是第二大困惑来源。实测结论（Docker `29.7.2`）：

### 结论一：容器里的 `localhost` 是容器自己

容器内的 `127.0.0.1` 指向**这个容器**，不是宿主机，也不是别的容器。

n8n 容器里填 `http://localhost:11434` 连宿主机上的 Ollama——**必然连不上**，这是本手册里最高频的报错之一。

### 结论二：要连宿主机，用 `host.docker.internal`

macOS / Windows 的 Docker Desktop 上，这个域名**开箱可用**（实测在容器内 `getent hosts host.docker.internal` 能解析到宿主）。

Linux 上默认没有，要显式加：

```bash
docker run --rm --add-host=host.docker.internal:host-gateway alpine:3 getent hosts host.docker.internal
```

Compose 里的等价写法是给服务加 `extra_hosts: ["host.docker.internal:host-gateway"]`。

### 结论三：同一个自定义网络里，按服务名互访

实测对比：

| 场景 | 容器 B 里 `getent hosts 容器A名` | 结果 |
| --- | --- | --- |
| 都在**默认** `bridge` 网络 | 解析失败 | ❌ 只能用 IP |
| 都在**自定义**网络里 | 返回容器 A 的 IP | ✅ 按名字通 |

**Compose 会自动为每个项目建一个自定义网络**，所以同一个 `compose.yml` 里的服务天生能用服务名互相访问：n8n 连数据库写 `postgres:5432`，不用管 IP。

两个不同 Compose 项目要互通时，手动建一个共享网络：

```bash
docker network create shared
```

然后在两边的 `compose.yml` 里都声明 `networks: { shared: { external: true } }`。

::: warning 端口映射和容器互访是两回事
`-p 5678:5678` 是给**宿主机和外部**用的。同一个网络里的容器之间访问，**不需要端口映射**，直接 `服务名:容器端口` 即可。

反过来说：不需要从外部访问的服务（比如数据库）**就不该映射端口**。把 Postgres 的 `5432` 映射到宿主机，等于给它开了一个对外的口子——这是[安全基线](/00-foundations/security-baseline)里"最小暴露面"的具体体现。
:::

## 日志与排障

按这个顺序查，几乎能定位所有问题：

```bash
docker compose ps
```

看 `STATUS` 列。`Exited (1)` 表示启动就崩了，`Restarting` 表示反复崩溃在重启循环里。

```bash
docker compose logs --tail 100 n8n
```

看最后 100 行。**容器崩溃的原因 90% 直接写在日志末尾**——缺环境变量、端口被占、权限不足、连不上数据库。

日志不够用时再往下走：

| 命令 | 干什么 |
| --- | --- |
| `docker compose logs -f --since 10m <svc>` | 跟踪最近 10 分钟，一边操作一边看 |
| `docker compose exec <svc> sh` | 进运行中的容器 |
| `docker run --rm -it --entrypoint sh <image>` | 容器已经退出、进不去时，用同一个镜像起临时 shell |
| `docker stats --no-stream` | 看哪个容器在吃内存 |
| `docker inspect <name>` | 看完整配置（挂载、网络、环境变量都在里面） |

## 清理磁盘

Docker 是磁盘黑洞。先看用了多少：

```bash
docker system df
```

然后按危险程度从低到高清理：

| 命令 | 删什么 | 风险 |
| --- | --- | --- |
| `docker container prune` | 已停止的容器 | 安全，卷不受影响 |
| `docker image prune -a` | 没被容器使用的镜像 | 安全，但下次启动要重新拉 |
| `docker builder prune` | 构建缓存 | 安全。**这一项经常是最大头**，几十 GB 很常见 |
| `docker volume prune` | 未被使用的卷 | ⚠️ **可能删掉你的数据** |

```bash
docker volume ls -f dangling=true
```

**先看**哪些卷没在用，确认里面没有你要的数据，**再**决定要不要 `docker volume prune`。顺序反了就是数据事故。

## 常见问题

::: details `port is already allocated`
宿主机上那个端口被别的程序占了。改映射的左半边即可，比如 `-p 5679:5678`。

查谁占着（macOS/Linux）：`lsof -i :5678`。
:::

::: details 绑定挂载后容器里写文件报 Permission denied
容器内进程的 UID 和宿主机目录的属主不一致。三个解法：

1. 给容器指定 UID：`--user $(id -u):$(id -g)`
2. 改宿主机目录属主，匹配镜像文档里写的 UID（比如 n8n 镜像用的是 `node` 用户）
3. **换成命名卷**——Docker 自己管权限，这类问题直接消失

大多数情况选 3。
:::

::: details 改了 compose.yml 但服务行为没变
`docker compose restart` **不会**重建容器，它只是重启现有容器。改了 `environment`、`volumes`、`image` 之后必须：

```bash
docker compose up -d
```

它会检测配置变化并重建受影响的服务。
:::

::: details 拉镜像特别慢或超时
配置镜像加速地址（写进 Docker Desktop 的 Settings → Docker Engine，或 Linux 上的 `/etc/docker/daemon.json` 的 `registry-mirrors`），改完重启 Docker。

注意：**Docker daemon 不读 shell 的 `http_proxy` 环境变量**，代理要单独给 daemon 配。
:::

::: details 容器里的时间不对，定时任务全乱
容器默认是 UTC。设 `TZ` 环境变量，比如 `TZ: Asia/Shanghai`。

n8n 还要额外设 `GENERIC_TIMEZONE`——它有两套时区概念，见 [n8n 部署](/04-workflow/n8n-install)。
:::

## 接下来

- [安全基线](/00-foundations/security-baseline) — 容器起来了，别急着往公网开端口
- [模块 4 · n8n 部署](/04-workflow/n8n-install) — 第一个真正要用 Docker 装的东西
- [模块 9 · 沙箱与隔离](/09-production/sandbox) — 把容器当成 Agent 的安全边界，那才需要深入
