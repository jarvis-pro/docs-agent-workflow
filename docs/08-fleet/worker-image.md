# Worker 标准化

> **最后实测**：2026-08-31 · **对应版本**：OpenClaw `2026.8.1` · Claude Code `2.1.247` · n8n `2.36.8`

**目标：加一台机器 = 十分钟，而且不用你回忆上次是怎么装的。**

这一章讲怎么把"装一台 worker"从一场考古变成一条命令。如果你的编队只有两台机器且不打算再加，可以跳过——但等你第三次手动重装的时候会回来的。

## 为什么要做这件事

手动装机的真实代价，不在第一次，在之后：

| 症状 | 根因 |
| --- | --- |
| "gpu-02 上那个任务总是失败，gpu-01 就正常" | 两台机器装的版本/配置不一样 |
| "我忘了当时是怎么让它开机自启的" | 步骤没记录 |
| "升级之后三台机器有一台起不来" | 差异只在那一台上，你不知道差在哪 |
| "新机器装了两小时还没跑通" | 每次都在重新发现同样的坑 |

**版本漂移是多机编排里最阴险的问题**：它不会立刻炸，而是让某台机器"偶尔"表现异常，你会花大量时间怀疑代码、怀疑网络、怀疑模型，最后发现是那台机器上的 Node 版本低了一个大版本。

## 一份 worker 清单

### 分层

```
┌─────────────────────────────────────────────────────────┐
│ 第 4 层：编队身份（每台不同）                              │
│   机器名 · Gateway token · agent id · capabilities       │
│   模型选择 · 工作目录 · max_concurrent                    │
├─────────────────────────────────────────────────────────┤
│ 第 3 层：Agent 运行时（按角色不同）                        │
│   OpenClaw     或     Claude Code     或    两个都装      │
├─────────────────────────────────────────────────────────┤
│ 第 2 层：通用依赖（所有 worker 一样）                      │
│   Node.js · Python · git · curl · jq · ripgrep · tmux    │
│   Docker（要沙箱就必需）                                  │
├─────────────────────────────────────────────────────────┤
│ 第 1 层：基础设施（所有机器一样，含中枢）                   │
│   Tailscale · SSH（密钥+config） · NTP · 系统时区         │
│   日志轮转 · 自动重启策略                                  │
└─────────────────────────────────────────────────────────┘
```

**从下往上装，每层装完就验证。** 跳过验证直接往上堆，出问题时你分不清是哪一层的。

### 逐层清单

**第 1 层 · 基础设施**

| 项 | 做什么 | 验证 |
| --- | --- | --- |
| Tailscale | 装 + `tailscale up --auth-key=...` + 打 tag | `tailscale status` 里能看到中枢 |
| SSH | 装公钥到 `authorized_keys`（权限 `700`/`600`） | 中枢上 `ssh -o BatchMode=yes <host> uptime` 通 |
| 时区 | 统一 UTC 或统一同一个本地时区 | `date` 和中枢一致 |
| NTP | 确认在跑 | 时间偏差 < 1 秒 |
| 自动重启 | Docker `restart: unless-stopped` / systemd `Restart=always` | 手动 kill 进程，看它起不起来 |

**第 2 层 · 通用依赖**

| 项 | 为什么 |
| --- | --- |
| Node.js（LTS，**版本要统一**） | Agent 运行时和大量工具依赖它 |
| Python 3 | Ansible 要求目标机有解释器；很多脚本也要 |
| `git` | Agent 的常用工具 |
| `curl` | 健康检查、回调 |
| `jq` | 解析 Claude Code 的 JSON 输出 |
| `ripgrep` | Agent 搜代码用，比 grep 快很多 |
| `tmux` 或 `screen` | 手动排障时保持会话 |
| Docker | **要用 OpenClaw 沙箱就必需** |

**第 3 层 · Agent 运行时**

OpenClaw worker：

```bash
openclaw gateway install
```

它会按平台选形态：macOS 是 LaunchAgent（`ai.openclaw.gateway`）、Linux 单用户是 systemd **user** unit + lingering、Linux 系统级是 systemd system unit、Windows 是计划任务。

**Linux 上的 lingering 必须确认**——默认 systemd user unit 在你登出后就停了：

```bash
loginctl enable-linger $USER
```

装完必跑：

```bash
openclaw doctor
```

Claude Code worker：

```bash
claude --version
```

**认证要用 API key，不是 OAuth。** `claude setup-token` 生成的令牌绑定在跑这条命令的那个人的订阅上，多机共享的应该是 Console 的 API key，存进 `ANTHROPIC_API_KEY`。而且 `--bare` 模式**不读 OAuth 凭据、不读系统钥匙串**，必须有这个环境变量。

**第 4 层 · 编队身份**（下一节详解）

## 配置模板与差异项

### 把"一样的"和"不一样的"分开

这是标准化的核心动作。**所有配置文件都应该是模板 + 变量**，不该有任何一台机器有"手改过的独一份配置"。

| 项 | 所有 worker 一样 | 每台不同 |
| --- | --- | --- |
| 系统依赖版本 | ✅ | |
| 日志路径与轮转策略 | ✅ | |
| 服务自启方式 | ✅ | |
| 工具白名单/黑名单基线 | ✅ | |
| **机器名 / hostname** | | ✅ |
| **Gateway token** | | ✅ |
| **Gateway 端口** | 通常一样（18789） | 多实例时不同 |
| **agent id** | | ✅ |
| **模型选择** | | ✅（GPU 机器跑本地模型，其余走 API） |
| **capabilities** | | ✅ |
| **max_concurrent** | | ✅ |
| **workspace 路径** | 通常一样 | 多实例时不同 |

### Ansible 变量组织

```
inventory.ini              # 谁是谁
group_vars/
  all.yml                  # 所有机器共享
  workers.yml              # 所有 worker 共享
host_vars/
  gpu-01.yml               # 只属于 gpu-01
  gpu-02.yml
  mac-mini.yml
templates/
  openclaw.json.j2         # 配置模板
  worker.env.j2            # 环境变量模板
```

`host_vars/gpu-01.yml` 长这样：

```yaml
worker_id: gpu-01
worker_kind: openclaw
agent_id: ops
capabilities: "gpu,local-model"
max_concurrent: 1
primary_model: "ollama/qwen3:14b"
```

`host_vars/mac-mini.yml`：

```yaml
worker_id: mac-mini
worker_kind: claude-code
capabilities: "code,files"
max_concurrent: 2
```

::: danger 密钥不进模板，也不进 Git
配置模板可以进版本管理（很有价值——能看到谁在什么时候改了哪条安全策略），但**密钥必须走另一条路**。

三条规矩：

1. **配置里的密钥全部写成 `${VAR}` 插值**，值放 `.env`
2. **`.env` 加进 `.gitignore`**
3. **不要用符号链接**把 `openclaw.json` 指到仓库里——OpenClaw 用原子 rename 写配置，rename 会把符号链接本身替换成普通文件，你的版本管理就断了

正确做法是用环境变量指过去：

```bash
export OPENCLAW_CONFIG_PATH=~/dotfiles/openclaw/openclaw.json
```

密钥的分发用 **Ansible Vault** 或者你已有的密钥管理方案，见[模块 2 · 密钥管理](/02-model-api/key-management)和[模块 9 · 密钥与凭据](/09-production/secrets)。

**每台 worker 用独立的模型 API key。** 共用一把的话，一台触发限流全部一起挂，而且账单没法分辨是谁花的——这是[拓扑设计 · 坑二](/08-fleet/topology)。
:::

### `.env` 模板

```
FLEET_WORKER_ID={{ worker_id }}
FLEET_HUB_URL=http://hub.tailnet-abcd.ts.net:5678
FLEET_CALLBACK_PATH=/webhook/r-8f3a2c91
FLEET_CALLBACK_TOKEN={{ vault_callback_token }}
ANTHROPIC_API_KEY={{ vault_anthropic_key }}
OPENCLAW_GATEWAY_TOKEN={{ vault_gateway_token }}
```

（这段是 Jinja2 模板文件的内容，双花括号由 Ansible 渲染。）

## 装机脚本

### 从脚本开始，别一上来就 Ansible

**两台机器以内，一个 shell 脚本足够。** Ansible 的价值在幂等和批量，两台机器体现不出来，反而先要学它的心智模型。

一个能用的骨架 `bootstrap.sh`：

```bash
set -euo pipefail
```

分阶段，每阶段可独立重跑：

| 阶段 | 做什么 |
| --- | --- |
| `preflight` | 检查 OS、架构、磁盘空间、网络 |
| `base` | 装系统依赖 |
| `network` | 装 Tailscale 并上线 |
| `runtime` | 装 Agent 运行时 |
| `config` | 渲染配置和 `.env` |
| `service` | 装服务、开自启 |
| `register` | 注册到中枢 |
| `verify` | 跑验证清单 |

**每个阶段都要能单独跑**（`./bootstrap.sh runtime`）。装机失败时你需要从中间某一步继续，而不是从头再来一遍。

### 迁到 Ansible

三台以上就该迁。playbook 骨架：

```yaml
- name: 部署 worker
  hosts: workers
  tasks:
    - name: 基础依赖
      ansible.builtin.package:
        name: [git, curl, jq, ripgrep, tmux]
        state: present
      become: true

    - name: 渲染 OpenClaw 配置
      ansible.builtin.template:
        src: templates/openclaw.json.j2
        dest: "{{ ansible_env.HOME }}/.openclaw/openclaw.json"
        mode: "0600"

    - name: 渲染环境变量
      ansible.builtin.template:
        src: templates/worker.env.j2
        dest: "{{ ansible_env.HOME }}/.openclaw/.env"
        mode: "0600"
      notify: restart gateway

  handlers:
    - name: restart gateway
      ansible.builtin.command: openclaw gateway restart
```

**先干跑**：

```bash
ansible-playbook -i inventory.ini worker.yml --check --diff
```

`--diff` 会把配置文件的改动逐行打出来。**这是防止"一条 playbook 把八台机器同时改坏"的最后一道闸。**

## 加入 tailnet

装机脚本里这一步要用 **auth key**，不能走交互式登录。

```bash
tailscale up --auth-key=tskey-auth-xxxxxxxxxxxx --hostname=gpu-01
```

::: warning auth key 的四个开关，编队里该怎么选
| 开关 | 编队里的建议 |
| --- | --- |
| **Reusable** | **装机脚本要用可复用 key**，但它一旦泄露非常危险——放进密钥保管方案，别写进脚本文件 |
| **Ephemeral** | 容器/临时 worker **开**（离线自动从 tailnet 移除）；长期机器**关** |
| **Pre-approved** | 开了设备审批的话**开**，否则新机器要手动批 |
| **Tags** | **必开**，打 `tag:worker` |

**Tags 尤其重要**，三个理由：
1. 设备不再绑定某个用户，删用户不会连带删机器
2. **带 tag 的设备默认关闭 key expiry**——不然 node key 到期会让 worker 突然失联（默认 180 天），症状是"昨天还好好的今天连不上了"
3. ACL 可以按 tag 写规则，见[组网](/08-fleet/networking)

一个限制要知道：**用 auth key 上线的设备不能用 `--advertise-tags=` 摘掉 tag**，只能重新生成一个带新 tag 的 key。
:::

`--hostname` 决定 MagicDNS 名字，**必须和注册表里的 `worker_id` 一致**。不一致的话你会在排障时反复对不上号。

## 注册到中枢

装完之后 worker 要"报到"。两种做法：

| 做法 | 怎么做 | 适合 |
| --- | --- | --- |
| **中枢侧手动加一行** | 在 n8n 的 Data tables UI 里填 | **≤5 台，最简单** |
| **worker 自注册** | 装机脚本最后 POST 到中枢的注册 webhook | 机器多、经常增减 |

自注册的 webhook：

```bash
curl -fsS -X POST "$FLEET_HUB_URL/webhook/register" -H "X-Fleet-Token: $FLEET_CALLBACK_TOKEN" -H 'Content-Type: application/json' -d "{\"id\":\"$FLEET_WORKER_ID\",\"kind\":\"openclaw\",\"endpoint\":\"http://$FLEET_WORKER_ID.tailnet-abcd.ts.net:18789\",\"capabilities\":\"gpu,local-model\",\"max_concurrent\":1}"
```

中枢侧的注册工作流用 **Data Table 的 Upsert Row**，按 `id` 为键——这样重复注册（重装、重跑脚本）是幂等的。

**注册 webhook 必须鉴权。** 它能往你的调度器里塞一台机器，塞进去之后就会收到真实任务。不鉴权的话，任何能访问这个 URL 的人都可以让你的中枢把活派到他的机器上。

## 验证清单

装完不验证等于没装。**这份清单应该是 `bootstrap.sh verify` 或一条 Ansible play，不是一份让人照着点的文档。**

| # | 检查 | 命令 / 方法 | 期望 |
| --- | --- | --- | --- |
| 1 | 在 tailnet 里 | `tailscale status` | 列出来了，能看到中枢 |
| 2 | 中枢能解析它 | 中枢上 `ping gpu-01.tailnet-abcd.ts.net` | 通 |
| 3 | SSH 免密通 | 中枢上 `ssh -o BatchMode=yes gpu-01 uptime` | 有输出 |
| 4 | 时钟一致 | 对比 `date -u` | 偏差 < 1 秒 |
| 5 | 运行时装好了 | `openclaw doctor` / `claude --version` | 无错误 |
| 6 | 服务自启 | 重启机器，再查 | 服务自己起来了 |
| 7 | 健康端点 | 中枢上 `curl -fsS <endpoint>/readyz` | 200 |
| 8 | **能真的干活** | 派一个最小任务，等结果 | 收到正确回报 |
| 9 | **回调能通** | worker 上 `curl` 中枢的回调 URL | 有响应 |
| 10 | 权限收住了 | 让它试一个应该被拒的操作 | **被拒绝** |
| 11 | 注册表有它 | 查 Data Table | 一行，`status=up` |
| 12 | 别的 worker 连不上它 | 从 gpu-02 `curl` gpu-01 的 18789 | **不通**（如果配了 ACL） |

::: tip 第 8、9、10、12 条是真正有价值的
前七条基本是"装没装上"，任何一个装机脚本跑完都会通过。

**第 8 条**（端到端派一个任务）是唯一能证明整条链路通的检查。
**第 9 条**是最常见的漏配——派发能通不代表回调能通，方向是反的。
**第 10 条**验证的是安全边界，比验证功能更重要。
**第 12 条**验证 ACL 真的生效了。

一个具体的第 8 条：

```bash
curl -fsS <endpoint>/v1/chat/completions -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{"model":"openclaw/default","messages":[{"role":"user","content":"回复两个字：就绪"}]}'
```
:::

## 批量升级

### 升级什么，多久一次

| 组件 | 节奏 | 风险 |
| --- | --- | --- |
| **OpenClaw** | stable 大致月更、dev 大致周更 | **配置 schema 偶尔会变** |
| **Claude Code** | 频繁 | 参数偶有变动 |
| **系统包** | 按发行版 | 低 |
| **本地模型** | 你决定 | 换模型 = 换行为，要重测 |

**生产用 `stable`。** `dev` 是 beta 通道，能接受配置字段变动才用。

### 三条规矩

**一、先在一台上试，别全推。**

```bash
ansible-playbook -i inventory.ini upgrade.yml --limit gpu-02
```

`--limit` 是 Ansible 最该记住的参数。**先升那台最不重要的**，观察 24 小时，再推其余。

**二、升级前备份。**

OpenClaw 一条命令备份全部：

```bash
tar czf ~/openclaw-backup-$(date +%Y%m%d).tar.gz -C ~ .openclaw .config/openclaw
```

要备份的是：`openclaw.json`（主配置）、`.env`（**含密钥，加密存放**）、`skills/`、`~/.config/openclaw/`（认证密钥）。渠道 session 状态也在状态目录里——备份了它，换机器时 WhatsApp 不用重新扫码。

**三、升级后必跑 doctor。**

```bash
openclaw doctor
```

它除了检查环境依赖和配置合法性，还会做旧版路径迁移。

### 升级期间怎么不影响任务

**滚动升级，一次一台：**

```
for each worker:
    1. 中枢：把这台的 enabled 改成 false      ← 不再派新任务
    2. 等它当前的任务跑完（轮询 running == 0）
    3. 升级
    4. 跑验证清单
    5. 中枢：enabled 改回 true
    6. 观察 10 分钟，确认有任务派进去且成功
```

**第 1 步和第 5 步就是注册表里 `enabled` 字段存在的理由。** 没有这个字段，升级期间的任务会派到一台正在重装的机器上。

### 升级失败的识别

::: warning 服务反复重启 = 配置文件不合法，退出码 78
**OpenClaw 在配置无效时以退出码 78 退出**（`EX_CONFIG`，来自 BSD 的 `sysexits.h`）。

这个码是刻意选的：它告诉 launchd 和 Windows 计划任务"**别重试了，这不是崩溃，是配置问题**"——否则服务管理器会陷入"启动 → 崩溃 → 重启"的无限循环，日志刷屏但问题一直不解决。

看到服务起不来时，**先手动前台跑一次**，报错会直接打在终端上：

```bash
openclaw gateway
```

配置类问题（JSON5 语法错、字段类型不对、必填项缺失）一目了然。改不动就恢复备份，先跑起来再慢慢迁。

升级之后起不来，八成就是配置 schema 变了。
:::

## 容器化：值得吗

| | 容器化 worker | 裸机 worker |
| --- | --- | --- |
| **环境一致性** | ✅ 最好 | 靠 Ansible 保证 |
| **升级** | ✅ 换镜像 | 跑 playbook |
| **回滚** | ✅ 换回旧镜像 | 恢复备份 |
| **GPU 直通** | ⚠️ 要配 runtime，NVIDIA 可行，Apple Silicon **不行** | ✅ 直接用 |
| **访问宿主机文件** | 要挂卷，且要想清楚挂什么 | ✅ 直接用 |
| **调试** | 多一层 | 简单 |

**建议：**

- **跑本地模型的 worker → 裸机。** GPU 直通的麻烦不值得，尤其 Apple Silicon 上容器根本用不了 GPU
- **调云端 API 的 worker → 容器。** 没有硬件依赖，容器的一致性收益纯赚
- **处理外部内容的 worker → 容器，而且是沙箱。** 这里容器不是为了方便，是为了[隔离](/09-production/sandbox)

OpenClaw 容器化要挂三个卷：`/home/node/.openclaw`（配置+状态）、`/home/node/.openclaw/workspace`、`/home/node/.config/openclaw`（认证密钥）。健康检查用 `/readyz` 做 readiness、`/healthz` 做 liveness，`start_period` 给到 60 秒以上——渠道连接可能要几十秒。

## 常见问题

::: details 同一台机器要跑两个 Gateway 实例
必须隔离**四样东西**，漏一个两个实例就会互相踩：

| 项 | 怎么隔离 |
| --- | --- |
| 端口 | `gateway.port` |
| 配置路径 | `OPENCLAW_CONFIG_PATH` |
| 状态目录 | `OPENCLAW_STATE_DIR` |
| workspace | `agents.defaults.workspace` |

**最常见的是漏掉状态目录**——两个 Gateway 共用会话状态和渠道 session，症状是消息乱串、渠道反复掉线。

用 profile 而不是自己手搓环境变量：服务名、日志名、状态目录一整套都自动分开（macOS `ai.openclaw.<profile>`、Linux `openclaw-gateway-<profile>.service`、日志 `openclaw-<profile>-YYYY-MM-DD.log`）。
:::

::: details Ansible 连某台机器报 Python 相关的错
Ansible 需要目标机上有 Python 解释器。macOS 自带的位置和版本不一定合用。

在 inventory 或 host_vars 里显式指定：

```ini
mac-mini ansible_python_interpreter=/opt/homebrew/bin/python3
```

具体路径先 `ssh mac-mini 'which python3'` 确认。
:::

::: details 新机器装好了但派不进任务
按顺序查：

1. 注册表里有它吗，`enabled` 是 true 吗，`status` 是 up 吗
2. `running` 是不是卡在一个虚高的值（计数器漏减，见[队列与状态机](/08-fleet/queue)）
3. `capabilities` 写对了吗——路由筛选会把它过滤掉
4. 中枢上 `curl <endpoint>/readyz` 通吗
5. n8n 的凭据建了吗（每台 worker 一条 Header Auth 凭据）

第 3 条和第 5 条是新机器最常见的两个漏项。
:::

::: details 想给不同的 worker 装不同的模型
这是正常需求，不是例外。用 `host_vars` 里的 `primary_model` 变量渲染进配置模板即可。

一个实用的分工：

| worker | 模型 | 派什么任务 |
| --- | --- | --- |
| 有大显存的 | 本地模型 | 隐私敏感、批量、常驻监控 |
| 低配的 | 云端 API | 需要顶级推理能力的 |
| 处理外部内容的 | 便宜的小模型 | 分类、过滤、初筛 |

模型选型见[模块 1 · 开源模型选型](/01-local-llm/model-selection)，路由策略见[模型路由与降级](/02-model-api/routing-fallback)。
:::

## 接下来

- [完整案例走通](/08-fleet/case-study) — 把前面十章装配成一套能跑的系统
- [模块 9 · 安全加固](/09-production/security) — 上线前的加固清单
- [模块 9 · 备份与灾备](/09-production/backup) — 整个编队的备份策略
- [OpenClaw 运维](/05-agent/openclaw-ops) — 单机运维的完整细节
