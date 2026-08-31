# OpenClaw 安装部署

> **最后实测**：2026-08-31 · **对应版本**：npm `latest` = `2026.8.1`
>
> OpenClaw 迭代很快（beta 大致周更、stable 大致月更）。命令有出入时以 [docs.openclaw.ai](https://docs.openclaw.ai) 为准。

## 装之前必须知道的三件事

### 一、它改过两次名，网上一半教程是坏的

| 时间 | 名字 |
| --- | --- |
| 2025-11-25 ~ 2026-01-27 | **Clawd / Clawdbot** |
| 2026-01-27 ~ 2026-01-30 | **Molty / Moltbot**（只存活了 3 天） |
| 2026-01-30 至今 | **OpenClaw** |

改名是因为 Anthropic 发了商标函。后果是：**搜到的教程如果出现 `clawdbot` 或 `moltbot` 命令，基本都过期了。**

::: warning 一个流传很广的错误命令
很多博客让你跑 `openclaw migrate --from-moltbot`。**官方 `openclaw migrate` 只支持 `claude`、`codex`、`hermes` 三个来源，没有 moltbot 迁移器。** 这条命令跑不通。

从旧版升级实际发生的事：官方 FAQ 确认旧的 systemd unit 名 `clawdbot-gateway` 会自动迁移；`openclaw doctor` 会迁移旧的单 agent 路径结构。跑这两个就够了。
:::

### 二、当心仿冒文档站

这个项目热度太高，长出了一批 SEO 农场站点，排名还挺靠前，内容是对官方文档的（有时是错误的）改写。

- ✅ **官方**：`docs.openclaw.ai`、`openclaw.ai`、`openclaw.org`、`clawhub.ai`、`github.com/openclaw/openclaw`
- ❌ **非官方仿冒**：`openclaw-ai.com`、`getopenclaw.ai`、`setupopenclaw.com`、`securemolt.com`、`openclawpulse.com`、`openclawexperts.io`

### 三、装完不等于安全

默认配置下 **沙箱是关闭的**，Agent 的命令直接在你的用户权限下执行。装完先去读[权限与沙箱](/05-agent/openclaw-security)，别急着接生产数据。

## 环境要求

| 项 | 要求 |
| --- | --- |
| **Node.js** | `>=22.22.3 <23` 或 `>=24.15.0 <25` 或 `>=25.9.0`（官方推荐 Node 26） |
| **操作系统** | macOS / Linux / Windows（WSL2 体验更好） |
| **内存** | 用官方二进制不高；**从源码构建需 ≥6GB** |
| **pnpm** | 仅源码构建时需要 |

检查 Node 版本：

```bash
node -v
```

版本不对的话建议用版本管理器（nvm / fnm / volta）装一个符合要求的，别去动系统自带的。

## 安装方式选择

| 方式 | 适合 | 说明 |
| --- | --- | --- |
| **官方安装脚本** | 绝大多数人 | 带引导向导，自动装守护进程 |
| **npm / pnpm / bun** | 已有 Node 环境、想自己控制 | 注意必须带允许脚本的 flag |
| **Docker** | 服务器部署、想要隔离 | 状态需要挂卷 |
| **源码构建** | 要改代码、跟 main 分支 | 需要 6GB 内存 |
| **桌面 App** | 只想图形界面用 | GitHub Releases 下载 |

### 方式一：官方安装脚本（推荐）

**macOS / Linux / WSL2**：

```bash
curl -fsSL https://openclaw.ai/install.sh | bash
```

**Windows PowerShell**：

```powershell
iwr -useb https://openclaw.ai/install.ps1 | iex
```

::: tip 管道执行脚本的安全习惯
`curl | bash` 是把远程脚本直接交给 shell 执行。虽然这是官方渠道，但养成先看一眼的习惯没坏处：

```bash
curl -fsSL https://openclaw.ai/install.sh -o /tmp/openclaw-install.sh
less /tmp/openclaw-install.sh
bash /tmp/openclaw-install.sh
```
:::

**常用变体**：

```bash
# 跳过引导向导（想自己写配置文件）
curl -fsSL https://openclaw.ai/install.sh | bash -s -- --no-onboard

# 装 git main 分支
curl -fsSL https://openclaw.ai/install.sh | bash -s -- --install-method git --version main

# 只装 CLI（装到本地前缀，不动全局）
curl -fsSL https://openclaw.ai/install-cli.sh | bash
```

### 方式二：包管理器

注意**必须带允许安装脚本的 flag**，因为这个包有 install script：

```bash
npm install -g openclaw@latest --allow-scripts=openclaw
```

```bash
pnpm add -g --allow-build=openclaw openclaw@latest
```

```bash
bun add -g --trust openclaw@latest
```

漏掉 flag 会安装成功但运行时缺东西——这是个常见坑。

### 方式三：Docker

官方镜像：`ghcr.io/openclaw/openclaw`（主）、`openclaw/openclaw`（Docker Hub 镜像）。官方明确说了**避免使用非官方镜像**。

官方推荐的流程走仓库里的脚本，而不是一条 `docker run`：

```bash
export OPENCLAW_IMAGE="ghcr.io/openclaw/openclaw:latest"
./scripts/docker/setup.sh
docker compose up -d openclaw-gateway
```

跑一次性 CLI 命令：

```bash
docker compose run --rm openclaw-cli <command>
```

**需要持久化的卷**：

| 容器内路径 | 存什么 |
| --- | --- |
| `/home/node/.openclaw` | 配置 + 状态（**最重要**） |
| `/home/node/.openclaw/workspace` | Agent 工作目录 |
| `/home/node/.config/openclaw` | 认证密钥 |

**健康检查端点**：

```bash
curl -fsS http://127.0.0.1:18789/healthz
curl -fsS http://127.0.0.1:18789/readyz
```

官方还提供 Podman、Kubernetes、Nix、Ansible、Cloudflare、Render 等部署路径，需要时查 `docs.openclaw.ai/install`。

::: warning 未核实
本节的 compose 文件具体内容我没有逐字核对。跑 `./scripts/docker/setup.sh` 之前建议先打开生成的 `docker-compose.yml` 看一眼端口和卷映射是否符合你的预期。
:::

### 方式四：源码构建

```bash
git clone https://github.com/openclaw/openclaw.git
cd openclaw
corepack enable
pnpm install && pnpm build && pnpm ui:build
pnpm add --global "openclaw@link:$PWD"
openclaw onboard --install-daemon
```

需要 ≥6GB 内存，构建比较慢。只有要改源码或追 main 分支时才走这条。

### 方式五：桌面应用

从 [GitHub Releases](https://github.com/openclaw/openclaw/releases) 下载：

- Windows：`OpenClawCompanion-Setup-x64.exe` / `-arm64.exe`
- macOS：`OpenClaw-<version>.dmg`

## 首次配置

安装脚本一般会自动跑引导，也可以手动触发：

```bash
openclaw onboard --install-daemon
```

`--install-daemon` 会把 Gateway 装成开机自启的系统服务：

| 平台 | 装成什么 |
| --- | --- |
| macOS | LaunchAgent |
| Linux（单用户） | systemd user unit + lingering |
| Linux（多用户） | systemd system unit |
| Windows | 计划任务 |

引导过程会问你选哪个模型提供方、要不要接消息渠道。**如果你想先用本地模型**，可以先跳过模型配置，装完之后按[接入模型](/05-agent/openclaw-models)手动配。

## 验证安装

```bash
openclaw --version
```

```bash
openclaw doctor
```

`doctor` 会检查环境依赖、配置合法性，并迁移旧版路径。**装完先跑这个。**

```bash
openclaw gateway status
```

期望看到 `Runtime: running` 和 `Connectivity probe: ok`。有问题时加 `--deep` 能诊断端口冲突：

```bash
openclaw gateway status --deep
```

打开控制台看看：

```bash
openclaw dashboard
```

或者直接浏览器访问 `http://127.0.0.1:18789/`。

::: tip 即使是 loopback 也要认证
官方明确说明：**直接从 127.0.0.1 连接不会绕过 token 或 password 认证**。第一次打开 Control UI 需要拿 token，位置在配置文件的 `gateway.auth.token`。
:::

## 目录结构

装完之后关键路径：

```
~/.openclaw/
├── openclaw.json          # 主配置文件（JSON5 格式）
├── .env                   # 环境变量（API Key 等）
├── workspace/             # Agent 的默认工作目录
├── skills/                # 本地/托管的 skills
└── ...                    # 会话、日志、渠道状态等

~/.config/openclaw/        # 认证密钥
```

::: danger 配置文件的两个硬性要求
**1. 格式是 JSON5，不是标准 JSON。** 可以写注释、可以留尾逗号、键名可以不加引号。很多教程按标准 JSON 写，虽然也能解析，但看到官方示例里的注释别以为是笔误。

**2. `openclaw.json` 必须是普通文件，不能是符号链接。** OpenClaw 用"写临时文件 + 原子 rename"的方式保存配置，rename 会**替换掉符号链接本身**而不是写穿到目标文件。

如果你想把配置放到 dotfiles 仓库里做版本管理，正确做法是用环境变量指定路径：

```bash
export OPENCLAW_CONFIG_PATH=/path/to/your/openclaw.json
```
:::

多实例场景（同机跑多个独立 Gateway）用 profile 隔离：

```bash
export OPENCLAW_STATE_DIR=~/.openclaw-work
```

详见[运维](/05-agent/openclaw-ops)。

## 最小可用配置

引导跑完后，`~/.openclaw/openclaw.json` 大致长这样：

```json5
// ~/.openclaw/openclaw.json
{
  // Agent 的默认工作目录
  agents: {
    defaults: {
      workspace: "~/.openclaw/workspace",
      model: {
        primary: "anthropic/claude-opus-5",
      },
    },
  },

  // Gateway：默认只绑 loopback，这是好事，先别改
  gateway: {
    mode: "local",
    port: 18789,
    bind: "loopback",
    auth: {
      mode: "token",
      token: "<你的-token>",
    },
  },
}
```

API Key 建议放在 `~/.openclaw/.env` 而不是写进 JSON：

```bash
# ~/.openclaw/.env
ANTHROPIC_API_KEY=sk-ant-xxxxx
```

环境变量的加载顺序是：当前目录的 `.env` → `~/.openclaw/.env`，**已经存在的环境变量优先级最高**（不会被 `.env` 覆盖）。

## 升级

```bash
openclaw update --channel stable
```

想尝鲜：

```bash
openclaw update --channel dev
```

升级后建议再跑一次：

```bash
openclaw doctor
```

::: tip 升级前备份配置
```bash
cp -a ~/.openclaw ~/.openclaw.bak.$(date +%Y%m%d)
```
迭代快的项目，配置 schema 偶尔会变。留个后路。
:::

## 常见问题

::: details 端口 18789 被占用
```bash
openclaw gateway status --deep
```
会告诉你冲突来源。改端口：
```bash
openclaw config set gateway.port 18790
```
:::

::: details 服务反复重启
配置文件不合法时 Gateway 会以**退出码 78** 退出，这个码是专门用来告诉 launchd / Windows 计划任务"别重试了，是配置问题"的。

先手动跑一次看报错：
```bash
openclaw gateway
```
:::

::: details npm 装完命令找不到
检查全局 bin 目录在不在 PATH 里：
```bash
npm config get prefix
```
把输出路径下的 `bin` 加到 PATH。或者直接改用官方安装脚本，它会处理这个。
:::

::: details 从 Clawdbot / Moltbot 老版本升级
1. 备份旧配置目录
2. 按上面的方式装新版
3. 跑 `openclaw doctor`（它会迁移旧的单 agent 路径）
4. systemd 用户注意：旧的 `clawdbot-gateway` unit 名会自动迁移

**不要**去找 `--from-moltbot` 之类的命令，不存在。老配置里的字段名可能已经变了，对着[配置参考](https://docs.openclaw.ai/gateway/configuration-reference)重新写一遍更快。
:::

## 接下来

- [架构解析](/05-agent/openclaw-architecture) — 理解 Gateway / Node / Channel 的关系，这决定了你怎么组网
- [接入模型](/05-agent/openclaw-models) — 接本地 Ollama 或云端 API
- [权限与沙箱](/05-agent/openclaw-security) — **接任何重要数据前必读**
