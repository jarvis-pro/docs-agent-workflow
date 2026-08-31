# OpenClaw 运维：守护、日志、升级

> **最后实测**：2026-08-31 · **对应版本**：`2026.8.1`

前面几章把它跑起来了，这一章讲怎么让它**一直**跑着：装成系统服务、找日志、多实例隔离、远程访问，以及出事时按哪张表查。

## 装成系统服务

手动 `openclaw gateway` 只适合调试。长期运行要装成守护进程：

```bash
openclaw gateway install
```

它会根据平台选择合适的服务形态：

| 平台 | 装成什么 | 单元/任务名 |
| --- | --- | --- |
| **macOS** | LaunchAgent | `ai.openclaw.gateway`，plist 在 `~/Library/LaunchAgents/ai.openclaw.gateway.plist` |
| **Linux（单用户）** | systemd **user** unit + lingering | `openclaw-gateway.service` |
| **Linux（多用户 / 系统级）** | systemd **system** unit | `openclaw-gateway.service` |
| **Windows** | 计划任务 | `OpenClaw Gateway` |

**Linux 用户单元的 lingering 值得解释一下**：默认情况下 systemd 的 user unit 在你登出后就停了。`lingering` 是让 systemd 在用户没登录时也保持其 user 实例运行的开关（`loginctl enable-linger`）。装的时候会帮你打开——**如果你的 Gateway 一登出就死，先查这个**。

服务状态：

```bash
openclaw gateway status
```

期望看到 `Runtime: running` 和 `Connectivity probe: ok`。诊断更深的问题：

```bash
openclaw gateway status --deep
```

`--deep` 会做端口冲突检测，是排查"装了但连不上"的第一站。

重启：

```bash
openclaw gateway restart
```

## 退出码 78：一个你必须认识的数字

::: warning 服务反复重启 = 配置文件不合法
**配置无效时 Gateway 以退出码 78 退出。**

这个码是刻意选的（`EX_CONFIG`，来自 BSD 的 `sysexits.h`）。它的作用是**告诉 launchd 和 Windows 计划任务"别重试了，这不是崩溃，是配置问题"**——否则服务管理器会陷入"启动 → 崩溃 → 重启 → 崩溃"的无限循环，日志刷屏，问题却一直不解决。

看到服务起不来时，**先手动前台跑一次**，报错会直接打在终端上：

```bash
openclaw gateway
```

配置类问题（JSON5 语法错、字段类型不对、必填项缺失）在这里一目了然。用这个做静态检查也可以：

```bash
openclaw doctor
```

顺带记住其他常见退出码的含义类似：非 0 且非 78 通常是真的运行时故障，那种情况下服务管理器**应该**重试。
:::

## 日志在哪

### 默认位置

**默认滚动日志在 `/tmp/openclaw/` 下，每天一个文件**：

| 场景 | 文件名 |
| --- | --- |
| 默认 profile | `openclaw-YYYY-MM-DD.log` |
| 命名 profile | `openclaw-<profile>-YYYY-MM-DD.log` |

日期按 **Gateway 宿主机的本地时区**切分。

如果 `/tmp/openclaw/` 不安全或不可写（属主不对、全局可写、是个符号链接），会退回到用户作用域的 `os.tmpdir()/openclaw-<uid>`。**Windows 上始终使用这个 OS 临时目录回退路径。**

::: danger `/tmp` 会被清理，重要日志要转出去
默认路径在 `/tmp` 下。多数 Linux 发行版会定期清理 `/tmp`，macOS 也会在重启时清。

**这意味着你的日志随时可能消失。** 如果你需要保留（审计、事后复盘、合规），必须主动做两件事之一：

1. 配 `logging` 段把路径改到持久位置
2. 用日志采集器（Vector / Fluent Bit / promtail）把它转走

事故发生之后才想起来找日志，往往已经没了。这件事要在出事之前做。
:::

### 轮转

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `logging.maxFileBytes` | 100 MB | 活动日志达到这个大小就轮转 |
| 归档数量 | 5 | 保留 `.1` 到 `.5` 五个编号归档，然后继续写新的活动文件 |

也就是说磁盘上最多约 600 MB 的日志。跑得频繁的 Gateway 可能几天就填满并开始丢最老的那份。

### 平台原生日志

除了文件，各平台还有自己的通道：

**macOS**：

```bash
tail -f ~/Library/Logs/openclaw/gateway.log
```

**Linux（systemd user unit）**：

```bash
journalctl --user -u openclaw-gateway -f
```

系统级 unit 去掉 `--user`。

### 生命周期审计日志

一个容易被忽略但很有用的东西：**Gateway 的生命周期变更会以 key-value 形式追加到 `<state-dir>/logs/gateway-restart.log`**。

记录的内容包括：CLI 的 start / stop / restart、安全重启请求、supervisor 触发的重启、detached handoff。

```bash
tail -50 ~/.openclaw/logs/gateway-restart.log
```

**"它昨晚为什么重启了？"这个问题就在这个文件里回答。** 排查间歇性失联时先看它——能区分是"进程被重启了"还是"进程一直在但网络断了"，这两种问题的排查方向完全不同。

### CLI

```bash
openclaw logs
```

在 Linux 上，它会优先按 PID 选用活动的 user-systemd Gateway journal（并打印它选了哪个源）；拿不到就持续重试连接活动的 Gateway。

::: warning 未核实
`openclaw logs` 的具体参数（跟随、过滤、行数限制之类的 flag）我没有逐个核实。需要精确控制时以 `openclaw logs --help` 的实际输出为准，或者直接读上面的日志文件——那条路一定是通的。
:::

## 健康检查

Gateway 在同一个端口上暴露两个端点：

```bash
curl -fsS http://127.0.0.1:18789/healthz
```

```bash
curl -fsS http://127.0.0.1:18789/readyz
```

| 端点 | 语义 | 用在哪 |
| --- | --- | --- |
| `/healthz` | 进程活着 | 容器 liveness probe、重启判据 |
| `/readyz` | 准备好接流量了 | 负载均衡摘挂、部署验证 |

区分这两个很重要：Gateway 启动后要连接各个渠道、加载插件，这段时间它**活着但没准备好**。用 `/healthz` 做 readiness 会导致消息在渠道还没连上时就被路由过来。

Docker Compose 里的用法：

```yaml
healthcheck:
  test: ["CMD", "curl", "-fsS", "http://127.0.0.1:18789/readyz"]
  interval: 30s
  timeout: 5s
  retries: 3
  start_period: 60s
```

`start_period` 给足——渠道连接（尤其 WhatsApp）可能要几十秒。

## 升级

```bash
openclaw update --channel stable
```

```bash
openclaw update --channel dev
```

| Channel | 节奏 | 谁该用 |
| --- | --- | --- |
| `stable` | 大致月更 | **生产用这个** |
| `dev` | 大致周更（beta） | 想尝鲜、能接受配置字段变动 |

升级后必跑：

```bash
openclaw doctor
```

`doctor` 除了检查环境依赖和配置合法性，还会做旧版路径迁移。

**升级前先备份**（见下节）。这个项目迭代快，配置 schema 偶尔会变，有个能回退的快照会让你睡得踏实。

## 多实例：profile 隔离

同一台机器跑多个独立的 Gateway 是常见需求：一个跑生产、一个跑实验；或者两个 WhatsApp 账号（一个 Gateway 只能有一个 Baileys session）。

**必须按实例隔离的四样东西**：

| 项 | 怎么隔离 |
| --- | --- |
| **端口** | `gateway.port`，各用各的 |
| **配置路径** | `OPENCLAW_CONFIG_PATH` |
| **状态目录** | `OPENCLAW_STATE_DIR`，或 `~/.openclaw-<profile>/` |
| **workspace** | `agents.defaults.workspace` |

**漏掉任何一个，两个实例就会互相踩。** 最常见的是漏掉状态目录——两个 Gateway 共用会话状态和渠道 session，症状是消息乱串、渠道反复掉线。

起一个叫 `work` 的实例：

```bash
export OPENCLAW_STATE_DIR=~/.openclaw-work
```

```bash
export OPENCLAW_CONFIG_PATH=~/.openclaw-work/openclaw.json
```

对应的配置里改端口和 workspace：

```json5
// ~/.openclaw-work/openclaw.json
{
  gateway: { port: 18790, bind: "loopback" },
  agents: { defaults: { workspace: "~/.openclaw-work/workspace" } },
}
```

### profile 会给服务名加后缀

装成服务时，profile 名会体现在服务标识里：

| 平台 | 命名 |
| --- | --- |
| macOS | `ai.openclaw.<profile>`（plist 为 `ai.openclaw.<profile>.plist`） |
| Linux | `openclaw-gateway-<profile>.service` |
| Windows | `OpenClaw Gateway (<profile>)` |

日志文件名也会带上：`openclaw-<profile>-YYYY-MM-DD.log`。

**这就是为什么要用 profile 而不是自己手搓环境变量**——服务名、日志名、状态目录一整套都自动分开了，不会出现"我停了服务但进程还在"这种混乱。

::: tip 多实例是权限隔离的正确做法
回顾[权限与沙箱](/05-agent/openclaw-security)里的结论：**一个 Gateway 一个信任边界，没有 per-user 的工具权限粒度。**

所以"我想让 A 组只能读、B 组能执行"的正确实现不是配 ACL，而是**跑两个 Gateway**：

```
Gateway A (port 18789)          Gateway B (port 18790)
状态目录 ~/.openclaw-readonly    状态目录 ~/.openclaw-ops
tools.allow: ["read", ...]      tools.exec.mode: "ask"
渠道白名单：A 组                 渠道白名单：B 组
```

真要严格的话，再往前一步：**用不同的操作系统用户跑**。这样连文件系统权限都分开了。
:::

## 远程访问：三种方式

### 方式对比

| 方式 | 适合 | 安全性 |
| --- | --- | --- |
| **SSH 隧道** | 临时访问、已有 SSH 通道 | 高，但要维护隧道进程 |
| **Tailscale 直连** | 长期多机、跨网络 | 高，`.ts.net` 被明确允许用明文 ws |
| **HTTP API** | 程序化调用、n8n 编排 | 取决于你怎么暴露它 |

### 一、SSH 隧道

```bash
ssh -N -L 18789:127.0.0.1:18789 user@gateway-host
```

然后本地配置指向本地端口：

```json5
{
  gateway: {
    mode: "remote",
    remote: {
      url: "ws://127.0.0.1:18789",
      token: "your-token",
    },
  },
}
```

macOS 上想让隧道常驻，官方的做法是装一个 LaunchAgent：`~/Library/LaunchAgents/ai.openclaw.ssh-tunnel.plist`。

### 二、Tailscale 直连

```json5
{
  gateway: {
    mode: "remote",
    remote: {
      transport: "direct",
      url: "ws://gateway-host.tailnet-xxxx.ts.net:18789",
      token: "your-token",
    },
  },
}
```

**这是多机编队推荐的方式**（见[模块 8](/08-fleet/)）。Tailscale 给每台机器一个稳定的私有地址，不用管 NAT、不用开公网端口。

局域网直连同理，把 URL 换成 `ws://192.168.0.202:18789`。

### 三、HTTP API

```bash
curl http://127.0.0.1:18789/v1/chat/completions -H 'Authorization: Bearer YOUR_TOKEN' -H 'Content-Type: application/json' -d '{"model":"openclaw/default","messages":[{"role":"user","content":"检查磁盘"}]}'
```

细节见[架构解析 · OpenAI 兼容 HTTP API](/05-agent/openclaw-architecture)。

### 三条硬规则

::: danger 这三条每条都坑过人
**1. 明文 `ws://` 只允许三类目标**：loopback、RFC1918 私网地址（`10.x` / `172.16-31.x` / `192.168.x`）、`.ts.net` 主机。**公网必须 `wss://`。** 这是 OpenClaw 强制的，不是建议——配了不符合的组合会被直接拒绝连接。

**2. SSH 隧道不绕过 Gateway 认证。** 隧道只是把端口搬到本地，**token 该给还得给**。有人以为"我都走 SSH 了还要 token 干嘛"，然后配了 `auth.mode: "none"`——这等于把认证彻底关掉了，隧道之外任何能碰到那个端口的进程都能连。

**3. CLI 的 `--url` 不复用隐式凭据。** 用 `--url` 指定地址时，**不会**去读配置文件或环境变量里的 token，必须同时显式传 `--token` 或 `--password`。症状是"我明明配了 token，加上 `--url` 就认证失败"。

凭据查找优先级：

```
显式 --token / --password  →  OPENCLAW_GATEWAY_TOKEN  →  gateway.remote.token
```
:::

### 认证模式

| `gateway.auth.mode` | 说明 |
| --- | --- |
| `token` | **默认，推荐** |
| `password` | 交互式场景 |
| `trusted-proxy` | 前面有做了认证的反向代理时 |
| `none` | **仅限私有 ingress**，等于没有认证 |

**非 loopback 绑定之前必须确认认证是开的。** `bind` 改成 `0.0.0.0` 而 `auth.mode` 是 `none`，等于把一个能在你机器上执行命令的接口开到了网上。

对比之下，官方的建议是：**优先用 Tailscale Serve，而不是裸的 LAN 绑定。**

## 备份与恢复

### 要备份什么

| 路径 | 内容 | 必须吗 |
| --- | --- | --- |
| `~/.openclaw/openclaw.json` | 主配置 | ✅ |
| `~/.openclaw/.env` | API Key 等 | ✅ **含密钥，加密存放** |
| `~/.openclaw/skills/` | 本地/托管 skills | ✅ |
| `~/.config/openclaw/` | 认证密钥 | ✅ |
| `~/.openclaw/workspace/` | Agent 工作目录 | 看内容 |
| `~/.openclaw/` 其余 | 会话历史、渠道状态 | 想保留会话连续性就要 |

一条命令备份全部：

```bash
tar czf ~/openclaw-backup-$(date +%Y%m%d).tar.gz -C ~ .openclaw .config/openclaw
```

**渠道 session 状态值得单独说**：WhatsApp 的 Baileys session 就在状态目录里。备份了它，换机器时不用重新扫码；没备份就得重新走一遍扫码流程。

### 恢复

```bash
openclaw gateway stop
```

```bash
tar xzf ~/openclaw-backup-20260831.tar.gz -C ~
```

```bash
openclaw doctor
```

```bash
openclaw gateway start
```

**恢复后先跑 `doctor`**——如果备份是旧版本做的，它会处理路径迁移。

### 配置进 git，密钥不进

把 `openclaw.json` 纳入版本管理很有价值——能看到谁在什么时候改了哪条安全策略。三条规矩：

1. 配置里的密钥全部写成 `${VAR}` 插值，值放 `.env`
2. `.env` 加进 `.gitignore`
3. **不要用符号链接**把 `openclaw.json` 指到仓库里——OpenClaw 用原子 rename 写配置，rename 会把符号链接本身替换成普通文件，你的版本管理就断了

正确做法是用环境变量指过去：

```bash
export OPENCLAW_CONFIG_PATH=~/dotfiles/openclaw/openclaw.json
```

## 故障排查表

按症状查，从上往下。

| 症状 | 最可能的原因 | 先跑什么 |
| --- | --- | --- |
| 服务反复重启 | **配置不合法（退出码 78）** | `openclaw gateway`（前台跑看报错） |
| 装完服务但连不上 | 端口冲突 | `openclaw gateway status --deep` |
| 登出后 Gateway 就停 | Linux lingering 没开 | `loginctl enable-linger $USER` |
| 消息发过去没反应 | 渠道配对/策略 | `openclaw channels status` |
| 认证一直失败 | `--url` 没配套传 `--token` | 显式加 `--token` |
| 远程连接被拒 | 明文 `ws://` 目标不合规 | 换 `wss://` 或走私网/`.ts.net` |
| 模型全都报错 | Key 失效且轮换池不救 | `openclaw models status` |
| Skill 改了不生效 | 会话开始时快照 | **新开会话** |
| 工具"消失了" | tool policy 在模型调用前生效 | 查 `tools.allow` / `tools.deny` |
| 命令被静默拒绝 | `exec.mode: "allowlist"` 未命中 | 查 `tools.exec.mode` |
| 沙箱里命令找不到 | 精简镜像没装那个工具 | `sandbox.docker.setupCommand` |
| 两个实例互相干扰 | 状态目录没隔离 | 检查 `OPENCLAW_STATE_DIR` |
| 昨晚莫名重启了 | — | `~/.openclaw/logs/gateway-restart.log` |
| 说不清哪里的问题 | — | `openclaw doctor` |

## 常见问题

::: details 日志文件找不到
先确认默认路径：`/tmp/openclaw/openclaw-YYYY-MM-DD.log`。

不在的话，可能是回退到了用户作用域路径 `os.tmpdir()/openclaw-<uid>/`（Windows 永远走这条）。也可能 `/tmp` 已经被系统清理了。

平台原生通道是更稳的选择：macOS 看 `~/Library/Logs/openclaw/gateway.log`，Linux 用 `journalctl --user -u openclaw-gateway`。
:::

::: details 升级之后 Gateway 起不来
八成是配置 schema 变了。

```bash
openclaw gateway
```

前台跑看具体报错，然后对照官方[配置参考](https://docs.openclaw.ai/gateway/configuration-reference)改。实在改不动就恢复备份，先跑起来再慢慢迁。
:::

::: details 想在容器里跑并接入编排系统
用 `/readyz` 做 readiness probe、`/healthz` 做 liveness probe，`start_period` 给到 60 秒以上。

卷要挂三个：`/home/node/.openclaw`（配置+状态）、`/home/node/.openclaw/workspace`、`/home/node/.config/openclaw`（认证密钥）。见[安装部署](/05-agent/openclaw-install)。
:::

::: details 想跑第二个 WhatsApp 账号
一个 Gateway 只能有一个 Baileys session。必须起第二个 Gateway 实例，四样东西都要隔离：端口、`OPENCLAW_CONFIG_PATH`、`OPENCLAW_STATE_DIR`、workspace。
:::

## 接下来

- [模块 8 · 多机编排](/08-fleet/) — 把多台机器上的 Gateway 组成编队
- [模块 9 · 生产化](/09-production/) — 日志采集、监控告警、事故响应
- [权限与沙箱](/05-agent/openclaw-security) — 上线前的加固清单
