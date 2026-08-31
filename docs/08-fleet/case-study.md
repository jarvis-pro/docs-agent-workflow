# 完整案例走通

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8` · OpenClaw `2026.8.1` · Claude Code `2.1.247` · cloudflared `2026.7.3`

**这一章把前面十章装成一套能跑的系统。**

从三台空机器开始，到你能在手机上发一句话、两台机器分头干活、结果汇总回来。全程按阶段走，每个阶段末尾有验收点——**没过验收点别往下走**，否则你会在第 6 阶段调试第 2 阶段的问题。

**只有一台机器也能做完这一章**，怎么合并见下面的[只有一台机器怎么办](#只有一台机器怎么办)。

## 最终形态

```
                        你的手机
                           │  Telegram
                           ▼
              ┌────────────────────────┐
              │  Cloudflare Tunnel     │  ← 只给 Telegram 回调用
              └───────────┬────────────┘
                          ▼
   ┌──────────────────────────────────────────────┐
   │  hub  （小主机 / NAS，7×24）                   │
   │                                              │
   │   n8n（Docker）:5678                          │
   │     ├── WF-1 入口（Telegram Trigger）          │
   │     ├── WF-2 派发（子工作流）                   │
   │     ├── WF-3 回收（Webhook）                   │
   │     ├── WF-4 巡检（Schedule）                  │
   │     └── WF-5 告警（Error Trigger）             │
   │                                              │
   │   Data Tables: tasks / workers                │
   └───────┬──────────────────────────┬───────────┘
           │        Tailscale         │
           │                          │
   ┌───────▼──────────┐      ┌────────▼─────────┐
   │  gpu-01          │      │  mac-01          │
   │  Linux + 显卡     │      │  Mac mini        │
   │                  │      │                  │
   │  OpenClaw        │      │  Claude Code     │
   │  Gateway :18789  │      │  （SSH 调用）      │
   │  本地模型         │      │  Claude API      │
   │                  │      │                  │
   │  HTTP 派发 ◀──────┼──────┼──▶ SSH 派发       │
   └───────┬──────────┘      └────────┬─────────┘
           │                          │
           └────────┬─────────────────┘
                    ▼
          回调 hub:5678/webhook/...
```

三台机器的分工：

| 机器 | 角色 | 为什么 |
| --- | --- | --- |
| `hub` | 中枢 | 低功耗常驻，不干活 |
| `gpu-01` | OpenClaw worker | 有显卡，跑本地模型，处理隐私敏感和批量任务 |
| `mac-01` | Claude Code worker | 处理代码和工程任务 |

**故意用两种不同的 worker**，这样你会同时走通 HTTP 派发和 SSH 派发两条路——真实编队里两条路都会用上。

## 只有一台机器怎么办

**三台是这一章的教学形态，不是入场门槛。** 三个角色可以全部压进一台机器，整条链路——注册表、派发、回调、状态机、超时、汇总——**一个环节都不用删**，只是它们跑在同一颗 CPU 上。

| 角色 | 三台版 | 单机简化版 |
| --- | --- | --- |
| **中枢** | `hub` 上的 Docker | 同一台机器上的 Docker（n8n + Postgres） |
| **OpenClaw worker** | `gpu-01`，HTTP 派发 | 本机进程。`workers.endpoint` 写 `http://host.docker.internal:18789`——**不能写 `127.0.0.1`**，那是 n8n 容器自己（见 [Docker 速成 · 要连宿主机](/00-foundations/docker-primer#结论二-要连宿主机-用-host-docker-internal)）。Gateway 相应地不能只绑 loopback，配法见 [3.1 的 `bind` 说明](#3-1-gpu-01-openclaw) |
| **Claude Code worker** | `mac-01`，SSH 派发 | 本机进程，`ssh localhost` 打回宿主机（**别换成 Execute Command**，理由见本页最后一组常见问题） |
| **组网** | Tailscale + ACL | **整个阶段 1 跳过** |
| **公网入口** | Cloudflare Tunnel | **仍然要**——Telegram 的 Approve Within Chat 需要公网 HTTPS |

**单机版失去了什么**

这四条不是"稍微差一点"，是结构性的，值得在动手前先认下来：

- **没有真正的并行。** 两个 worker 抢同一颗 CPU、同一张卡。`max_concurrent` 加起来超过 2，多出来的只是排队，不是吞吐
- **机器关机就全停。** 定时任务、巡检、Telegram 入口一起消失。这正是[演进路线](/00-foundations/hardware-planning#第四步-演进路线-第二台买什么)把"一台常开的低配中枢"排在第一位、排在买显卡前面的原因
- **爆炸半径合并了。** 阶段 1 那套 ACL 隔离（worker 之间互不可达）在单机上不存在，一个跑偏的 Agent 能碰到 n8n 的数据卷和另一个 Agent 的 workspace
- **两条派发路径的差别体会不到。** HTTP 和 SSH 在本机上都是"很快就回来了"，超时、断连、部分失败这些真正需要练的东西，要等拆开才会出现

**什么时候该拆开**

出现下面任意一条：**任务排队等得比跑得久** / **需要它半夜也在跑** / **某个 Agent 不敢和别的东西放一起**。在那之前，单机跑通比多机重要一百倍。第二台该买什么，见[硬件规划 · 演进路线](/00-foundations/hardware-planning#第四步-演进路线-第二台买什么)——答案通常不是显卡。

**但结构还是按多机搭。** endpoint 存在 `workers` 表里而不是硬编码进节点，是这一章唯一一个"现在没用、将来省一天"的设计。单机上那台机器的资源怎么分，见[硬件规划 · 单机起步的资源分配](/00-foundations/hardware-planning#第三步-单机起步的资源分配)。

## 前置

开始之前确认：

- ✅ 三台机器都能上网，都能 SSH 进去
- ✅ 有一个 Tailscale 账号（免费额度够用）
- ✅ 有一个 Telegram 账号
- ✅ `gpu-01` 上已经能跑通 [OpenClaw](/05-agent/openclaw-install)（单机）
- ✅ `mac-01` 上已经能跑通 [Claude Code](/05-agent/claude-code)（单机）
- ✅ 有 Anthropic 的 **API key**（不是 OAuth 令牌）

**只有一台机器的话**：第一条跳过（不需要 Tailscale），其余照旧，按上面那张对照表替换。

::: danger 单机没跑通就别开始
这一章假设你已经能在单台机器上让 Agent 可靠完成你要的那类任务。

如果 `gpu-01` 上的 OpenClaw 还经常跑偏、工具还没调好、提示词还没稳定，那么加上多机之后，**你会同时调试三台机器的同一个问题**，而且分不清是编排的问题还是 Agent 的问题。

**回去把单机跑稳一周，再回来。** 这是[导读](/08-fleet/)里的第一条冷水，这里再说一次。
:::

## 阶段 1 · 组网（约 30 分钟）

### 1.1 三台都装 Tailscale

Linux（`hub`、`gpu-01`）：

```bash
curl -fsSL https://tailscale.com/install.sh | sh
```

macOS（`mac-01`）装客户端，然后启用 CLI 集成。App Store 版的 CLI 在应用包里：

```bash
alias tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
```

### 1.2 上线并打 tag

先在管理后台的 Access controls 里定义 tag 属主：

```json
{
  "tagOwners": {
    "tag:hub":    ["you@example.com"],
    "tag:worker": ["you@example.com"]
  }
}
```

然后在 Keys 页面生成一个 **Reusable + Tags(`tag:worker`)** 的 auth key。

`hub` 上（用 `tag:hub` 的 key）：

```bash
sudo tailscale up --auth-key=tskey-auth-xxxx --hostname=hub
```

`gpu-01` 上：

```bash
sudo tailscale up --auth-key=tskey-auth-yyyy --hostname=gpu-01
```

`mac-01` 上同理，`--hostname=mac-01`。

**`--hostname` 必须和后面注册表里的 `worker_id` 一致。**

### 1.3 收紧 ACL

在 Access controls 里替换掉默认的"全通"策略：

```json
{
  "tagOwners": {
    "tag:hub":    ["you@example.com"],
    "tag:worker": ["you@example.com"]
  },
  "acls": [
    { "action": "accept", "src": ["tag:hub"],          "dst": ["tag:worker:18789,22"] },
    { "action": "accept", "src": ["tag:worker"],       "dst": ["tag:hub:5678"] },
    { "action": "accept", "src": ["autogroup:member"], "dst": ["tag:hub:5678", "tag:worker:22"] }
  ]
}
```

**worker 之间互相不通**——这是有意的爆炸半径控制。

### 1.4 SSH 免密（hub → mac-01）

在 `hub` 上生成专用密钥：

```bash
ssh-keygen -t ed25519 -C "hub@fleet" -f ~/.ssh/id_fleet
```

推过去：

```bash
ssh-copy-id -i ~/.ssh/id_fleet.pub jarvis@mac-01.tailnet-abcd.ts.net
```

`hub` 的 `~/.ssh/config`：

```
Host mac-01
    HostName mac-01.tailnet-abcd.ts.net
    User jarvis
    IdentityFile ~/.ssh/id_fleet
    IdentitiesOnly yes
    BatchMode yes
    ConnectTimeout 10
    ServerAliveInterval 30
    ServerAliveCountMax 3
```

### ✅ 阶段 1 验收

| # | 检查 | 期望 |
| --- | --- | --- |
| 1 | `tailscale status` | 三台都在 |
| 2 | `hub` 上 `ping gpu-01.tailnet-abcd.ts.net` | 通 |
| 3 | `hub` 上 `ssh mac-01 uptime` | 有输出，**不要密码** |
| 4 | `gpu-01` 上 `curl -m 5 http://mac-01.tailnet-abcd.ts.net:18789/healthz` | **不通**（ACL 生效） |
| 5 | 手机关掉 Tailscale，访问任一 worker 的公网 IP:18789 | **不通** |

第 4、5 条是安全边界，**必须验证**。

## 阶段 2 · 中枢部署（约 20 分钟）

### 2.1 n8n

`hub` 上用 Docker Compose 起 n8n。关键环境变量：

| 变量 | 值 | 为什么 |
| --- | --- | --- |
| `GENERIC_TIMEZONE` | `Asia/Shanghai` | **默认是纽约**，不设就是定时任务半夜跑 |
| `TZ` | `Asia/Shanghai` | 容器系统时区 |
| `N8N_ENCRYPTION_KEY` | 一段随机字符串 | **丢了所有凭据解不开，单独备份** |
| `WEBHOOK_URL` | `https://hook.yourdomain.com/` | 见 2.2 |
| `N8N_SCHEDULER_ENABLED` | `true` | 持久化调度器 |
| `N8N_USE_WORKFLOW_PUBLICATION_SERVICE` | `true` | **必须和上一条一起开** |

`restart: unless-stopped` 别忘了。完整 compose 见 [n8n 部署](/04-workflow/n8n-install)。

### 2.2 公网入口（Cloudflare Tunnel）

Telegram 的 **Approve Within Chat** 需要 n8n 从公网 HTTPS 可达（端口 443/80/88/8443）。用 Cloudflare Tunnel：

```bash
cloudflared tunnel login
```

```bash
cloudflared tunnel create fleet-hub
```

```bash
cloudflared tunnel route dns fleet-hub hook.yourdomain.com
```

```bash
cloudflared tunnel run fleet-hub
```

**只有 Telegram 需要走公网，worker 回调走 tailnet。** 两条入口路径要分清：

| 谁调 | 走哪条 | 地址 |
| --- | --- | --- |
| **Telegram**（外部服务） | Cloudflare Tunnel | `https://hook.yourdomain.com/webhook/...` |
| **worker 回调**（内部） | **Tailscale** | `http://hub.tailnet-abcd.ts.net:5678/webhook/...` |

**别让 worker 回调也绕公网。** 绕一圈没有任何好处，还多了一个暴露面——公网上那个地址任何人都能 POST。

n8n 的 `WEBHOOK_URL` 只有一个值，所以给 worker 的回调 URL 要在派发时**手写完整的 tailnet 地址**，别用 n8n 自动生成的那个。

### 2.3 建凭据

在 n8n 的 Credentials 里建四条：

| 凭据 | 类型 | 内容 |
| --- | --- | --- |
| `Telegram Bot` | Telegram | BotFather 给的 token |
| `SSH mac-01` | SSH | `hub` 上 `~/.ssh/id_fleet` 的**私钥内容** |
| `OpenClaw gpu-01` | Header Auth | Name=`Authorization`，Value=`Bearer <gateway token>` |
| `Fleet Callback` | Header Auth | Name=`X-Fleet-Token`，Value=一段随机字符串 |

**所有密钥只在这里出现一次。** 后面任何节点参数里都不该再有明文 token。

### ✅ 阶段 2 验收

- n8n UI 能打开（`http://hub.tailnet-abcd.ts.net:5678`）
- `https://hook.yourdomain.com` 能打开
- 时区对：新建一个工作流，Settings 里的 Timezone 显示正确
- 手动 `docker restart n8n`，30 秒后自己起来了

## 阶段 3 · Worker 部署

### 3.1 gpu-01（OpenClaw）

装成系统服务：

```bash
openclaw gateway install
```

Linux 上确认 lingering 开了（否则你一登出 Gateway 就停）：

```bash
loginctl enable-linger $USER
```

关键配置（`~/.openclaw/openclaw.json`）：

```json5
{
  gateway: {
    port: 18789,
    bind: "0.0.0.0",          // tailnet 内可达
    auth: { mode: "token" },  // 必须
  },
  agents: {
    defaults: {
      model: { primary: "ollama/qwen3:14b" },
      workspace: "~/.openclaw/workspace",
    },
    entries: {
      ops: {
        tools: { deny: ["browser", "x_search"] },
      },
    },
  },
}
```

::: danger `bind` 改成 `0.0.0.0` 之前，先确认认证是开的
`bind: "0.0.0.0"` + `auth.mode: "none"` = **一个能在你机器上执行命令的接口开到了网上**。

这台机器同时在 tailnet 和你的局域网里，`0.0.0.0` 意味着局域网里任何设备都能碰到这个端口。ACL 管的是 tailnet，管不了你家路由器下面的其他设备。

两条更稳的路：
1. **保持 `bind: "loopback"`，用 `tailscale serve` 代理出去**——官方推荐这条，Serve 出来的服务同样受 ACL 约束
2. 用 `0.0.0.0` 但**同时**确认 `auth.mode` 是 `token`，并且本机防火墙只放行 tailscale 接口

无论哪条，**`auth.mode: "none"` 在任何非 loopback 绑定下都是不可接受的**。
:::

验证：

```bash
openclaw doctor
```

```bash
curl -fsS http://127.0.0.1:18789/readyz
```

### 3.2 mac-01（Claude Code）

Claude Code 是"每次起一个进程"，不需要装服务。要做的是**把环境准备好，让非交互式 SSH 也能用**。

在 `~/.zshenv`（**不是 `.zshrc`**——非交互式 shell 不读 `.zshrc`）里：

```bash
export ANTHROPIC_API_KEY=sk-ant-xxxxxxxx
```

**这里必须用 API key，不能用 OAuth 令牌。** `claude setup-token` 生成的令牌绑定在跑这条命令的那个人的订阅上，而且 `--bare` 模式**不读 OAuth 凭据、不读系统钥匙串**。多机共享的应该是 Console 的 API key。

忘了设的话，实测表现是：退出码 1、stdout 上的 `result` 字段是 `Not logged in · Please run /login`——**注意它不写 stderr**，你在 n8n 里只看 stderr 会以为什么都没发生。

验证非交互式调用能通（在 `hub` 上跑）：

```bash
ssh mac-01 'which claude'
```

```bash
ssh mac-01 'echo $ANTHROPIC_API_KEY | head -c 10'
```

第二条应该有输出。**没有的话就是环境变量没进非交互式 shell**，这是本阶段最常见的坑。

### ✅ 阶段 3 验收

在 `hub` 上跑，两条都要过：

```bash
curl -fsS http://gpu-01.tailnet-abcd.ts.net:18789/readyz
```

```bash
ssh mac-01 'claude --bare -p "回复两个字：就绪" --permission-mode dontAsk --max-turns 1 --output-format json'
```

第二条的返回 JSON 里 `is_error` 应该是 `false`，`result` 是"就绪"。

## 阶段 4 · 数据表

在 n8n 的 **Data tables** 标签建两张表。

### `workers`

| 字段 | 类型 | gpu-01 | mac-01 |
| --- | --- | --- | --- |
| `id` | string | `gpu-01` | `mac-01` |
| `kind` | string | `openclaw` | `claude-code` |
| `endpoint` | string | `http://gpu-01.tailnet-abcd.ts.net:18789` | `mac-01` |
| `agent_id` | string | `ops` | （空） |
| `capabilities` | string | `gpu,local-model` | `code,files` |
| `max_concurrent` | number | `1` | `2` |
| `running` | number | `0` | `0` |
| `enabled` | boolean | `true` | `true` |
| `status` | string | `up` | `up` |
| `last_seen` | string | （空） | （空） |

### `tasks`

字段：`task_id`、`idem_key`、`batch_id`、`status`、`source`、`requester`、`prompt`、`worker_id`、`side_effect`、`attempt`、`created_at`、`dispatched_at`、`deadline_at`、`finished_at`、`summary`、`detail`、`error`。

字段含义见[队列与状态机](/08-fleet/queue)。

## 阶段 5 · 中枢工作流

五个工作流。**按顺序建，每建完一个先单独测。**

### WF-2 · 派发（先建这个）

先建派发，因为它是被调用的，可以脱离 Telegram 单独测。

**触发器**：`Execute Sub-workflow Trigger`（When Executed by Another Workflow）
**模式**：Run once for each item

| # | 节点 | 关键配置 |
| --- | --- | --- |
| 1 | **Execute Sub-workflow Trigger** | 输入字段：`task_id`、`prompt`、`needs`、`side_effect` |
| 2 | **Data Table** (Get Rows) | 表 `workers`，筛 `enabled = true` |
| 3 | **Code** — 选 worker | 见下 |
| 4 | **IF** — 有可用 worker 吗 | `ok === true` |
| 5a | **Data Table** (Update Row) — 占位 | `workers`：`running` +1 |
| 5b | **Data Table** (Update Row) — 记录 | `tasks`：`status=dispatched`、`worker_id`、`dispatched_at`、`deadline_at` |
| 6 | **Switch** — 按 `kind` 分流 | `openclaw` / `claude-code` |
| 7a | **HTTP Request** — OpenClaw | 见下 |
| 7b | **SSH** — Claude Code | 见下 |
| 8 | **Data Table** (Update Row) — 无可用机器分支 | `tasks`：`status=pending`（留在队列里） |

**节点 3（选 worker）**：

```javascript
const task = $('Execute Sub-workflow Trigger').first().json;
const needs = (task.needs || '').split(',').filter(Boolean);

const candidates = $input.all()
  .map(i => i.json)
  .filter(w => w.enabled && w.status === 'up')
  .filter(w => Number(w.running) < Number(w.max_concurrent))
  .filter(w => needs.every(n => (w.capabilities || '').split(',').includes(n)))
  .sort((a, b) => Number(a.running) - Number(b.running));

if (!candidates.length) {
  return [{ json: { ok: false, reason: 'no_available_worker', ...task } }];
}
const w = candidates[0];
const deadline = new Date(Date.now() + 15 * 60 * 1000).toISOString();
return [{ json: { ok: true, worker: w, deadline_at: deadline, ...task } }];
```

**节点 7a（HTTP Request → OpenClaw）**：

| 参数 | 值 |
| --- | --- |
| Method | `POST` |
| URL | 用表达式取 `worker.endpoint` 拼 `/v1/chat/completions` |
| Authentication | Generic → Header Auth → `OpenClaw gpu-01` |
| Send Body | 开，JSON，Using JSON |
| Options → Timeout | `20000` |
| Settings → Retry On Fail | 开，Max Tries `3`，Wait `2000` |
| Settings → On Error | `Continue (using error output)` |

Body：

```json
{
  "model": "openclaw/{{ $json.worker.agent_id }}",
  "messages": [
    { "role": "system", "content": "你是编队里的一台 worker。完成任务后必须发回调。" },
    { "role": "user", "content": "{{ $json.prompt }}\n\n【完成后必须做的事】\n把结果 POST 到 http://hub.tailnet-abcd.ts.net:5678/webhook/r-8f3a2c91\n请求头 X-Fleet-Token: 见配置\n请求体 JSON：{\"task_id\":\"{{ $json.task_id }}\",\"worker_id\":\"{{ $json.worker.id }}\",\"status\":\"done\" 或 \"failed\",\"summary\":\"不超过200字的中文结论\",\"detail\":\"\"}\n无论成功失败都要发。" }
  ]
}
```

**节点 7b（SSH → Claude Code）**：

| 参数 | 值 |
| --- | --- |
| Credential | `SSH mac-01` |
| Working Directory | `/Users/jarvis/work` |
| Command | 见下 |
| Settings → On Error | `Continue (using error output)` |

Command（**提示词从文件读，不拼进命令行**）：

```bash
timeout 900 claude --bare -p "$(cat /tmp/fleet-prompt.txt)" --permission-mode dontAsk --allowedTools "Read,Grep,Glob,Bash(npm test)" --max-turns 20 --max-budget-usd 1.00 --output-format json
```

::: danger 提示词绝对不能直接拼进 SSH 命令
把 `-p` 的参数写成一个直接引用消息内容的 n8n 表达式，就等于开了一条**从外部直通 shell 的路径**——内容来自 Telegram，一个包含 `"` 和 `$(...)` 的消息就能在你的 Mac 上执行任意命令。

**正确做法**：SSH 节点前先加一个节点，用 `cat > /tmp/fleet-prompt.txt` 配合 stdin 把提示词写过去；或者用 Upload File 操作传文件。命令里只引用文件路径。

即便如此，提示词本身还是攻击面——提示注入能让 Agent 干你没打算让它干的事。这就是 `dontAsk` + 窄 `--allowedTools` 比 `bypassPermissions` 重要得多的原因。见[提示注入防御](/09-production/prompt-injection)。
:::

Claude Code 是同步返回的，所以 7b 之后要接一个把 stdout 转成统一契约的 Code 节点，然后**直接调 WF-3 的逻辑**（或者干脆 POST 给自己的回调 webhook，让两条路统一）。**后者更简单**，推荐。

### WF-3 · 回收

**触发器**：`Webhook`
路径：`r-8f3a2c91`（**用随机串，别用 `report`**）
Authentication：Header Auth → `Fleet Callback`
Respond：**Immediately**

| # | 节点 | 关键配置 |
| --- | --- | --- |
| 1 | **Webhook** | 如上 |
| 2 | **Data Table** (Get Rows) | `tasks`，按 `task_id` 查 |
| 3 | **IF** — 任务存在且非终态？ | 否 → 丢弃并记日志 |
| 4 | **Data Table** (Update Row) | `tasks`：`status`、`summary`、`detail`、`finished_at` |
| 5 | **Data Table** (Update Row) | `workers`：`running` -1 |
| 6 | **Data Table** (Get Rows) | `tasks`，按 `batch_id` 查同批 |
| 7 | **IF** — 同批还有未完成的吗 | 有 → 结束 |
| 8 | **Code** — 拼汇总消息 | 见[结果回收与汇总](/08-fleet/report-back) |
| 9 | **Telegram** (Send Message) | Parse Mode `HTML`，**关掉 Append n8n Attribution** |

**节点 3 是安全检查，不是可选项。** 不存在的 `task_id`、已经终态的任务，一律拒绝——否则任何拿到这个 URL 的人都能往你的 Telegram 里推消息。

### WF-1 · 入口（Telegram）

| # | 节点 | 关键配置 |
| --- | --- | --- |
| 1 | **Telegram Trigger** | Trigger On `Message`；Options → **Restrict to User IDs** = 你的 id |
| 2 | **IF** — 二次校验 `from.id` | 不匹配 → 记日志 + 结束 |
| 3 | **Switch** — 是不是 `/` 开头 | 命令 / 自然语言 |
| 4a | **Switch** — 命令路由 | `/status` `/workers` `/task` `/stop` `/off` `/on` `/help` |
| 4b | **Information Extractor** | 抽 `intent`、`needs`、`danger`、`task_prompt` |
| 5 | **Code** — 算 `idem_key` | `tg:<chat_id>:<message_id>` |
| 6 | **Data Table** (Get Rows) | 按 `idem_key` 查重 |
| 7 | **IF** — 已存在？ | 是 → 回复"这个任务还在跑" |
| 8 | **IF** — `danger === true`？ | 是 → 走 9，否 → 走 10 |
| 9 | **Telegram** (Send and Wait for Response) | 见下 |
| 10 | **Data Table** (Insert Row) | `tasks`：`pending` |
| 11 | **Telegram** (Send Message) | "收到，任务 T-xxx 已登记" |
| 12 | **Execute Sub-workflow** | 调 WF-2，Mode = Run once for each item |

**节点 9（危险操作确认）**：

| 参数 | 值 |
| --- | --- |
| Operation | **Send and Wait for Response** |
| Response Type | `Approval` |
| Type of Approval | 批准 + 拒绝 |
| **Limit Wait Time** | 10 分钟 |
| **Approve Within Chat** | 开 |
| **Restrict Who Can Approve** | 你的 Telegram user id |
| **After Decision** | `Show Outcome and Remove Buttons` |
| Message | **写清楚会发生什么**，见[ChatOps](/08-fleet/chatops) |

**超时分支必须走取消，不能走执行。**

### WF-4 · 巡检

一个 Schedule Trigger 节点，**四条 Trigger Rules**（错峰）：

| 规则 | Cron | 干什么 |
| --- | --- | --- |
| 健康检查 | `* * * * *` | GET 每台的 `/readyz` |
| 超时检测 | `2-59/2 * * * *` | 扫 `deadline_at` 过期的 |
| 计数器对账 | `7-59/10 * * * *` | 用 `tasks` 真实数据覆盖 `workers.running` |
| 队列消费 | `*/30 * * * * *` | 把 `pending` 派出去（受全局并发上限） |

用一个 Switch 按触发的规则分流到四个分支。

**健康检查分支**：

```
[Data Table] workers, enabled=true
      ↓
[Loop Over Items]
      ↓
[HTTP Request] GET {endpoint}/readyz
   Timeout 5000 · On Error: Continue (using error output)
      ├─ 成功 → [Update] status=up, last_seen=now
      └─ 失败 → [Code] 连续失败计数
                    ↓
                [IF] ≥3 次？ → [Update] status=down → [Telegram] 告警
```

`mac-01` 没有健康端点，改成 SSH 探测：

```bash
ssh -o BatchMode=yes -o ConnectTimeout=5 mac-01 'claude --version'
```

**超时检测分支**要按 `side_effect` 分流：`none`/`idempotent` 可以自动重试（换一台），`unsafe` 只告警不重试。

### WF-5 · 告警

```
[Error Trigger]
      ↓
[Edit Fields (Set)] 统一提取字段，兼容两种载荷结构
      ↓
[Telegram] 发告警
```

**字段提取要两边都兜住**——触发器自身出错时载荷结构不一样（是 `trigger{}` 不是 `execution{}`）：

```javascript
{{ $json.execution?.error?.message ?? $json.trigger?.error?.message ?? '未知错误' }}
```

建完之后**去每个工作流的 Settings → Error workflow 里选它**。一个 Error Workflow 全站复用。

## 阶段 6 · 跑通第一个任务

### 6.1 绕过 Telegram 直接测 WF-2

在 n8n 里手动执行 WF-2，输入：

```json
{
  "task_id": "T-TEST-001",
  "prompt": "查看当前磁盘使用情况，用一句话总结还剩多少空间",
  "needs": "gpu",
  "side_effect": "none"
}
```

**期望**：选中 `gpu-01`、HTTP 请求返回 2xx、`tasks` 表里状态变成 `dispatched`。

### 6.2 测回调

在 `gpu-01` 上手动 POST 一次回调：

```bash
curl -fsS -X POST http://hub.tailnet-abcd.ts.net:5678/webhook/r-8f3a2c91 -H 'X-Fleet-Token: 你的token' -H 'Content-Type: application/json' -d '{"task_id":"T-TEST-001","worker_id":"gpu-01","status":"done","summary":"测试回调","detail":""}'
```

**期望**：Telegram 收到消息，`tasks` 状态变 `done`，`workers.running` 减回 0。

### 6.3 端到端

手机上给 bot 发：

```
查一下 gpu-01 的磁盘还剩多少空间
```

**期望的完整时间线**：

```
  T+0s     你发消息
  T+1s     "收到。任务 T-20260831-0001 已登记，派给 gpu-01。"
  T+2s     tasks 表：dispatched · workers.running = 1
  T+30s~   Agent 跑完，POST 回调
  T+31s    tasks 表：done · workers.running = 0
  T+31s    Telegram："✅ 任务完成 1/1
                    ✅ gpu-01  根分区剩余 240 GB（占用 31%）"
```

::: warning 第一次几乎不会一次成功，这很正常
最常见的三个失败点，按出现频率排：

**1. 回调 404。** 工作流没发布（Publish），或者用的是 Test URL。n8n 2.0 起"激活"叫 Publish。

**2. Agent 没发回调。** 看 `gpu-01` 上的 OpenClaw 日志（`/tmp/openclaw/openclaw-YYYY-MM-DD.log`），确认它有没有尝试发。常见原因是 `tools.deny` 掉了网络工具——**工具策略在模型调用之前就生效**，被 deny 的工具对模型来说根本不存在，它会"礼貌地表示做不到"。

**3. 提示词里的 URL 写错了。** 一个字符的差别，Agent 会一直重试然后放弃。

排障顺序：**先看 tasks 表停在哪个状态**，这一条能立刻定位是派发环节还是回收环节。
:::

## 阶段 7 · 加上重试与告警

跑通之后，把这些补齐——**不补的话，第一次真实故障就会让你丢任务**。

### 7.1 节点级

| 节点 | 配置 |
| --- | --- |
| 所有 HTTP Request | Retry On Fail 开，`maxTries=3`、`waitBetweenTries=2000`；Timeout `20000`；On Error = `Continue (using error output)` |
| 所有 SSH | On Error = `Continue (using error output)`；命令里套 `timeout` |
| 所有 Data Table | Retry On Fail 开 |

n8n 的节点重试有硬上限：`maxTries` 夹在 **[2,5]**，`waitBetweenTries` 夹在 **[0,5000] ms**。要指数退避得用 Wait 节点自己搭。

### 7.2 工作流级

| 工作流 | Timeout Workflow | Error Workflow |
| --- | --- | --- |
| WF-1 入口 | 5 分钟 | WF-5 |
| WF-2 派发 | 2 分钟 | WF-5 |
| WF-3 回收 | 2 分钟 | WF-5 |
| WF-4 巡检 | 5 分钟 | WF-5 |

**WF-2 只有 2 分钟是对的**——它只负责投递，不等结果。设长了反而掩盖问题。

### 7.3 业务级

在 WF-4 的超时检测分支加：

```
[超时的任务]
      ↓
[Switch] side_effect
   ├─ none / idempotent ↓
   │     [IF] attempt < 2 ?
   │        ├─ 是 → [Code] 排除原 worker → [Data Table] status=pending, attempt+1
   │        └─ 否 → [Telegram] "重试用尽"
   └─ unsafe ↓
         [Telegram] "⚠️ 任务 T-xxx 超时，状态未知，请自行确认"
```

### 7.4 补偿与清理

再加两条 Schedule 规则：

| 规则 | Cron | 干什么 |
| --- | --- | --- |
| 卡住任务补偿 | `13-59/15 * * * *` | 捞回 `pending` 超过 30 分钟没被消费的 |
| 数据清理 | `29 4 * * *` | 删 30 天前的终态任务（Data Table 有 **200 MiB** 上限） |

## 阶段 8 · 验收

**逐条跑，不要跳。** 前七条验证功能，后六条验证的是"出事的时候会怎样"——**后者才是真正决定这套系统能不能用的部分**。

| # | 检查 | 怎么做 | 期望 |
| --- | --- | --- | --- |
| 1 | 单机派发 | 发一条只需要 gpu-01 的指令 | 完成并回报 |
| 2 | 另一台派发 | 发一条只需要 mac-01 的指令 | 完成并回报 |
| 3 | 扇出 | 发一条两台都要干的指令 | 收到 `2/2` 汇总 |
| 4 | 命令式指令 | `/workers` | 返回两台的状态 |
| 5 | 幂等 | 连发两条一模一样的消息 | 第二条回"还在跑" |
| 6 | 危险操作 | 发一条会被判 `danger` 的 | 弹出确认按钮 |
| 7 | 拒绝确认 | 点"拒绝" | 任务取消，不执行 |
| 8 | **鉴权** | 用另一个 Telegram 账号发指令 | **无响应，且日志里有记录** |
| 9 | **worker 掉线** | 关掉 gpu-01 的 Gateway | 3 分钟内收到告警，`status=down` |
| 10 | **恢复** | 起回来 | 收到恢复通知，`status=up` |
| 11 | **超时** | 派一个必定超时的任务 | 到 deadline 后判 timeout 并告警 |
| 12 | **并发上限** | 连发 3 条给 gpu-01（`max_concurrent=1`） | 第 2、3 条排队，不是同时派 |
| 13 | **中枢重启** | `docker restart n8n` | 自己起来；已派出的任务回调仍被接收 |

::: danger 第 8 条不通过，这套系统不能上线
其他每一条不通过都只是"不好用"。第 8 条不通过意味着**任何知道你 bot 用户名的人都能指挥你的三台机器**——改文件、跑命令、花钱。

测法：拿另一个 Telegram 账号（或让朋友）给 bot 发一条指令。

**期望**：什么都不发生，而且 n8n 的执行历史里有一条"拒绝"记录。

如果对方收到了回复（哪怕是"无权限"），说明工作流至少执行到了那一步——检查一下 Telegram Trigger 的 **Restrict to User IDs** 是不是填的数字 ID 而不是 `@username`。
:::

## 排障手册

按症状查，从上往下。

| 症状 | 先看哪儿 | 常见原因 |
| --- | --- | --- |
| **发消息完全没反应** | n8n 执行历史有没有记录 | 工作流没发布；`Restrict to User IDs` 填了 `@username`；bot token 被别的进程占用 |
| **有记录但停在第一个 IF** | 那个 IF 的输入数据 | `from.id` 类型不对（字符串 vs 数字） |
| **任务停在 `pending`** | WF-4 的队列消费分支 | 消费规则没跑；全局并发上限设太小；`capabilities` 不匹配 |
| **任务停在 `dispatched`** | worker 侧日志 | Agent 没发回调；回调 URL 写错；工具被 deny |
| **HTTP 401** | 凭据 | Header Auth 的 Value 少了 `Bearer ` 前缀 |
| **HTTP 连不上** | tailnet | `tailscale status`；ACL 是不是把这条路堵了；Gateway 的 `bind` |
| **SSH 命令报 "command not found"** | PATH | 非交互式 shell 不读 `.zshrc`。用绝对路径，或写进 `.zshenv` |
| **Claude Code 返回 `Not logged in`** | 环境变量 | `--bare` 不读 OAuth，必须有 `ANTHROPIC_API_KEY`。**注意它打在 stdout 不是 stderr** |
| **回调 404** | 工作流状态 | 没 Publish；用了 Test URL；`WEBHOOK_URL` 配错 |
| **回调 401** | 凭据 | worker 侧的 `X-Fleet-Token` 和 n8n 里的不一致 |
| **Telegram 消息发不出** | Parse Mode | 内容里有未转义的 HTML/Markdown 字符；超过 4096 字符 |
| **`workers.running` 一直是正数** | 对账工作流 | 计数器漏减，见[队列与状态机](/08-fleet/queue) |
| **定时任务时间不对** | 时区 | 工作流 Timezone → `GENERIC_TIMEZONE` → **默认纽约** |
| **Gateway 反复重启** | 退出码 | **78 = 配置不合法**。前台跑 `openclaw gateway` 看报错 |
| **登出后 Gateway 就停** | lingering | `loginctl enable-linger $USER` |
| **说不清哪里的问题** | — | `openclaw doctor` |

### 一条通用的排障路径

```
    任务出问题
         │
         ▼
 tasks 表里它停在哪个状态？
         │
    ┌────┴─────┬──────────┬───────────┐
    ▼          ▼          ▼           ▼
 pending   dispatched   running     没有这行
    │          │          │           │
    ▼          ▼          ▼           ▼
 消费循环    派发到了     Agent 在跑   入口就没进来
 没跑/       但没开始/    但没回报     ↓
 筛掉了      派发失败      ↓          查 WF-1
    ↓          ↓         查 worker    执行历史
 查 WF-4    查 WF-2      日志
 查能力      的错误分支    查回调 URL
 匹配
```

**先定位在哪一段，再去看那一段的日志。** 直接从"Agent 日志"开始查是最低效的路径——大部分问题根本没走到 Agent。

## 常见问题

::: details 想加第三台 worker
1. 装 Tailscale，用带 `tag:worker` 的 auth key 上线，`--hostname` 定好
2. 装 Agent 运行时（见[Worker 标准化](/08-fleet/worker-image)）
3. `workers` 表加一行
4. 如果是 OpenClaw，在 n8n 建一条 Header Auth 凭据
5. 跑一遍阶段 3 和阶段 8 的验收

**工作流一行都不用改**——这就是注册表驱动的价值。第一次做大约 20 分钟，之后 10 分钟。
:::

::: details 中枢和 worker 想放在同一台机器上
可以，这是[拓扑 A](/08-fleet/topology)，完整的角色对照表见本页开头的[只有一台机器怎么办](#只有一台机器怎么办)。

**两个改动都容易写错，说清楚**：

**一、`endpoint` 不能写 `http://127.0.0.1:18789`。** n8n 跑在 Docker 里，容器里的 `127.0.0.1` 是容器自己，那个端口上什么都没有。要写 `http://host.docker.internal:18789`（Linux 上还要给服务加 `extra_hosts`，见 [Docker 速成](/00-foundations/docker-primer#结论二-要连宿主机-用-host-docker-internal)），并且 OpenClaw Gateway 不能只绑 loopback——参见 3.1 那个 `bind` 的 danger 框，**放开绑定的同时必须开 token 认证**。

**二、SSH 别换成 Execute Command 节点。** 同样是容器边界的问题：Execute Command 在 n8n 容器内执行，容器里没有 Claude Code、没有你的仓库、也没有凭据。即便同机，`ssh localhost` 打回宿主机往往更省事，而且和多机版共用同一套节点配置。

而且**把结构按多机来搭**（用 Data Table 存 endpoint，而不是硬编码），将来拆机器时只改一行数据。
:::

::: details 想让某个任务能连续对话
OpenClaw 侧传 OpenAI 的 `user` 字段（用 Telegram 的 chat id），会得到稳定的 session。Claude Code 侧存 `session_id`，用 `--resume` 续跑。

**但默认不要这么做。** 任务之间共享上下文会导致"上一个任务的错误理解影响下一个任务"，而且这种问题极难排查。只在明确需要多轮的场景开。
:::

::: details 成本怎么控制
三层：

1. **Claude Code 的 `--max-budget-usd`**，单次调用的硬闸门
2. **每台 worker 独立的模型 key**，账单能分辨是谁花的
3. **`tasks` 表里存 `metrics.cost_usd`**，加一条每日汇总的定时任务

第 3 条最有价值——**你需要知道昨天花了多少、哪个任务最贵**。见[成本、限流与缓存](/02-model-api/cost-control)和[模块 9 · 成本监控](/09-production/cost)。
:::

::: details 这套东西上线前还差什么
差[模块 9](/09-production/)整个模块：

| 项 | 为什么必须 |
| --- | --- |
| [提示注入防御](/09-production/prompt-injection) | worker 会读外部内容，这是最大的攻击面 |
| [沙箱与隔离](/09-production/sandbox) | **OpenClaw 的沙箱默认是关的** |
| [密钥与凭据](/09-production/secrets) | 现在密钥散在三台机器的 `.env` 里 |
| [可观测性](/09-production/observability) | OpenClaw 默认日志在 `/tmp`，**会被系统清理** |
| [备份与灾备](/09-production/backup) | `N8N_ENCRYPTION_KEY` 丢了所有凭据解不开 |

**这一章教你把它跑起来，模块 9 教你让它能一直跑着。**
:::

## 接下来

- [模块 9 · 生产化与运维](/09-production/) — 上线前必读
- [模块 10 · 项目五 · 分布式 Agent 舰队](/10-projects/p5-agent-fleet) — 这套架构的完整项目版
- [Worker 标准化](/08-fleet/worker-image) — 把装机脚本化
- [本模块导读](/08-fleet/) — 回头看看那三个设计决策，现在你应该有自己的答案了
