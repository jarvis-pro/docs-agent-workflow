# 环境准备

> **最后实测**：2026-08-31 · 版本号取自本机实跑（macOS · Apple Silicon）与各项目当日 release

本章是**速查**，不是入门教程。[模块 0 导读](/00-foundations/)已经说明：本手册假设你能打开终端、能敲命令。这里只回答一个问题——**后面所有章节要用的东西，怎么在你这台机器上一次装齐。**

已经有开发环境的，直接跳到[验证清单](#验证清单)跑一遍，缺什么补什么。

## 要装什么，为什么

| 工具 | 干什么用 | 哪些模块要用 | 必需性 |
| --- | --- | --- | --- |
| **包管理器** | 后面所有安装都靠它 | 全部 | 必需 |
| **Git** | 拉仓库；也是 Agent 改代码时唯一的后悔药 | 全部 | 必需 |
| **Node.js** | n8n、OpenClaw、Claude Code、大量 MCP Server 都是 Node 写的 | 4 / 5 / 6 / 8 | 必需 |
| **Python** | RAG、嵌入、评估脚本、一半的 MCP Server | 3 / 6 / 7 | 强烈建议 |
| **Docker** | n8n、向量库、沙箱 | 4 / 7 / 9 | 必需（见[下一章](/00-foundations/docker-primer)） |
| **curl** | 调 API、健康检查、核实官方文档原文 | 全部 | 必需 |
| **jq** | 解析 JSON 响应——Claude Code 的 `--output-format json` 全靠它 | 2 / 5 / 8 | 必需 |
| **ripgrep** | 全库搜索；也是很多 Agent 内置的搜索工具 | 全部 | 建议 |

::: danger 一条能省你几小时的规则
**别用系统自带的 Node 和 Python。**

macOS 自带的 `python3` 当前是 **3.9.6**，而 [MCP 的 Python SDK 要求 3.10+](/06-mcp/build-server)——你会在装依赖的最后一步才撞上这堵墙。Linux 发行版仓库里的 Node 通常落后好几个大版本，而 [OpenClaw 明确要求 `>=22.22.3`](/05-agent/openclaw-install)。

更糟的是**用 `sudo` 往系统 Python / Node 里装包**：包管理器和系统包管理器会互相覆盖，出问题时你分不清是谁装的。

正确做法：**Node 用 fnm 或 nvm，Python 用 uv。** 两者都把运行时装在你的 home 目录下，随时能删干净重来。
:::

## 按操作系统起步

### macOS

先装 Xcode 命令行工具——它带来编译器和一个可用的 `git`：

```bash
xcode-select --install
```

再装 [Homebrew](https://brew.sh)（本机实测版本 `6.0.19`）：

```bash
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
```

装完按提示把 `brew` 加进 PATH。Apple Silicon 上 Homebrew 装在 `/opt/homebrew`，Intel 上是 `/usr/local`——**教程里的路径对不上时先看这个**。

终端用自带的 Terminal 就够。想更顺手可以换 iTerm2 或 Ghostty，但这不影响任何后续章节。

### Linux（Debian / Ubuntu）

```bash
sudo apt update && sudo apt install -y build-essential curl git unzip
```

`build-essential` 是必需的——Node 的原生模块（比如 `better-sqlite3`）和不少 Python 包要现场编译。

其他发行版把 `apt` 换成 `dnf` / `pacman` / `zypper`，包名大同小异。

### Windows

::: warning Windows 的结论先给出来：装 WSL2，在 Ubuntu 里干活
不是"建议"，是"照做能省你一周"。原生 Windows 上，本手册涉及的每一层都会给你找麻烦：

| 问题 | 具体表现 |
| --- | --- |
| 路径分隔符与大小写 | 大量脚本假设 `/` 和大小写敏感的文件系统 |
| 符号链接权限 | `npm` / `pnpm` 的链接机制默认需要开发者模式 |
| 原生模块编译 | 要装 Visual Studio Build Tools，几个 GB |
| Shell 脚本 | 官方安装脚本几乎全是 `.sh` |
| Docker | Docker Desktop 本来就跑在 WSL2 后端上 |

WSL2 里是一个真正的 Linux 内核，上面所有问题一次消失。
:::

用管理员权限的 PowerShell 装：

```powershell
wsl --install
```

重启后会引导你创建 Ubuntu 用户名和密码。**之后 99% 的操作都在 WSL 的 Ubuntu 终端里做**，按上面的 Linux 那一节继续。

Windows 侧只留三样东西：Docker Desktop（勾选 WSL2 集成）、Windows Terminal，以及——如果你要跑本地模型——**Ollama 的 Windows 原生版**。用 winget 装前两个：

```powershell
winget install Docker.DockerDesktop
```

**Ollama 是唯一一个建议留在 Windows 侧的东西**，因为装进 WSL2 要额外配 CUDA passthrough，还会和 Docker 抢 WSL2 的内存配额。理由和连法（Docker 里的服务走 `host.docker.internal:11434`）见 [Ollama · Windows 上该装原生版还是装进 WSL2](/01-local-llm/ollama#windows-上该装原生版-还是装进-wsl2)。

还有一条 **16 GB 内存的机器必做**：WSL2 默认最多吃掉物理内存的 50%，而且用完不主动还给 Windows。用 `.wslconfig` 给它设上限，配法见[硬件规划 · Windows 上的三个具体配置](/00-foundations/hardware-planning#windows-上的三个具体配置)。

::: danger WSL 里最常见的性能坑
**项目文件要放在 Linux 文件系统里（`~/projects/...`），不要放在 `/mnt/c/...`。**

跨文件系统访问要走 9P 协议，`npm install`、`git status` 这类高频小文件操作会慢一个数量级——慢到你以为机器坏了。

反过来，在 Windows 侧访问 WSL 的文件是快的：资源管理器地址栏输 `\\wsl$\Ubuntu\home\你的用户名`。
:::

## 包管理器速查

| 平台 | 包管理器 | 装东西 | 搜索 | 更新全部 |
| --- | --- | --- | --- | --- |
| macOS | Homebrew | `brew install <pkg>` | `brew search <kw>` | `brew update && brew upgrade` |
| Debian/Ubuntu | apt | `sudo apt install <pkg>` | `apt search <kw>` | `sudo apt update && sudo apt upgrade` |
| Windows | winget | `winget install <Id>` | `winget search <kw>` | `winget upgrade --all` |

winget 的包 ID 要写全（已核实存在于 `microsoft/winget-pkgs` 清单库）：

| 工具 | winget ID |
| --- | --- |
| Git | `Git.Git` |
| fnm | `Schniz.fnm` |
| uv | `astral-sh.uv` |
| jq | `jqlang.jq` |
| ripgrep | `BurntSushi.ripgrep.MSVC` |
| curl | `cURL.cURL` |
| Docker Desktop | `Docker.DockerDesktop` |

## Git

三个平台都一行：

```bash
brew install git
```

Debian/Ubuntu 上面 `apt install` 已经带了。Windows 走 WSL 的话也是 apt。

装完设身份，不然第一次提交会被拦下：

```bash
git config --global user.name "你的名字"
```

```bash
git config --global user.email "you@example.com"
```

再设两个能少踩坑的默认值：

```bash
git config --global init.defaultBranch main
```

```bash
git config --global pull.rebase false
```

::: tip Git 在本手册里不只是版本控制
你要放一个能改文件的 Agent 进你的项目。**Git 是"它改坏了怎么办"的唯一答案。**

习惯：让 Agent 干活前先 `git status` 确认工作区干净，干完 `git diff` 看它改了什么。这条习惯在[安全基线](/00-foundations/security-baseline)里会再强调一次。
:::

## Node.js：用版本管理器

### fnm 还是 nvm

| | fnm | nvm |
| --- | --- | --- |
| 实现 | Rust 单文件 | Bash 脚本 |
| 启动开销 | 几乎为零 | 每开一个终端要跑一段 shell，明显变慢 |
| Windows 原生支持 | ✅ | ❌（只在 WSL/Git Bash 里） |
| 自动切版本 | `--use-on-cd`，读 `.node-version` / `.nvmrc` | `.nvmrc`，要自己配 hook |
| 当前版本 | `v1.39.0`（2026-03-06） | `v0.40.7`（2026-08-18） |
| 生态与教程 | 少一些 | 多得多 |

**推荐 fnm**，理由只有一个但很实在：nvm 是一段 bash 脚本，它会让**每一个新终端**都慢下来几百毫秒，而你一天要开几十个终端。

已经在用 nvm 且没觉得慢，就别折腾了——两者能装的 Node 完全一样。

### 装 fnm

macOS / Linux 上官方推荐 Homebrew（README 明确写着 macOS 的脚本安装方式已废弃）：

```bash
brew install fnm
```

没有 Homebrew 的 Linux 用安装脚本：

```bash
curl -fsSL https://fnm.vercel.app/install | bash
```

然后**必须**往 shell 配置里加一行，否则 `fnm` 装的 Node 不会出现在 PATH 里。zsh 用户加到 `~/.zshrc`：

```bash
eval "$(fnm env --use-on-cd --shell zsh)"
```

bash 用户把 `--shell zsh` 换成 `--shell bash`，加到 `~/.bashrc`。

装一个 Node 并设为默认：

```bash
fnm install 24
```

```bash
fnm default 24
```

### 装 nvm（备选）

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.7/install.sh | bash
```

```bash
nvm install 24
```

```bash
nvm alias default 24
```

### 装哪个大版本

本手册涉及的工具对 Node 版本要求不一致，[OpenClaw 的要求最严](/05-agent/openclaw-install)（`>=22.22.3 <23` 或 `>=24.15.0 <25` 或 `>=25.9.0`）。

**装 24 或更新的 LTS 是安全选择。** 本机实测跑的是 `v22.23.1`，写这份手册的所有构建都没问题。

`--use-on-cd` 的好处在这里体现：某个项目要求别的版本时，在项目根目录放一个 `.node-version`，`cd` 进去自动切。

顺带一条判断标准：**用版本管理器装的 Node，`npm i -g` 永远不需要 `sudo`**——全局包会装进你的 home。如果某次 `npm i -g` 提示权限不足，说明你正在用系统 Node，回到上面重装。

## Python：用 uv

Python 的环境管理历史上非常混乱（`pyenv` + `virtualenv` + `pip` + `poetry` + `conda`）。**现在有了统一答案：[uv](https://docs.astral.sh/uv/)。**

它一个二进制同时干了：装 Python 解释器、建虚拟环境、装包、锁依赖、跑脚本、装命令行工具。而且比 pip 快一到两个数量级。

```bash
brew install uv
```

或者官方脚本（Linux / 没有 Homebrew 时）：

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

本机实测 `uv 0.11.32`，当日最新 release 是 `0.12.7`。

### 常用四条

装一个 Python 解释器（不碰系统 Python）：

```bash
uv python install 3.13
```

在项目里建环境并装依赖：

```bash
uv add requests
```

不建项目、直接跑一个带依赖的脚本：

```bash
uv run --with httpx script.py
```

装全局命令行工具（替代 `pipx`）：

```bash
uv tool install ruff
```

::: tip `uvx` 是本手册里出现频率最高的 Python 命令
很多 [MCP Server](/06-mcp/servers) 的官方推荐启动方式就是 `uvx <包名>`——**下载、建临时环境、执行，一步完成，不污染任何东西**。

`uvx` 等价于 `uv tool run`。看到 MCP 配置里写 `"command": "uvx"`，指的就是它。
:::

## 常用 CLI 三件套

```bash
brew install jq ripgrep
```

Debian/Ubuntu：

```bash
sudo apt install -y jq ripgrep
```

| 工具 | 本手册里用来干什么 | 当日最新版 |
| --- | --- | --- |
| `curl` | 调 API；**用 `curl` 直取官方文档原文**是本站的核实手段之一 | 系统自带即可 |
| `jq` | 解析 Claude Code / OpenClaw / n8n 返回的 JSON | `jq-1.8.2` |
| `rg`（ripgrep） | 全库搜索，比 `grep -r` 快得多且默认跳过 `.gitignore` | `15.2.0` |

一条马上能用的例子——从 Claude Code 的 JSON 输出里取出结果文本（[模块 5 详解](/05-agent/claude-code-headless)）：

```bash
claude -p "总结这个项目" --output-format json | jq -r '.result'
```

## 验证清单

把下面这段存成 `check-env.sh` 跑一遍。它逐个报告版本，缺哪个补哪个：

```bash
for c in git node npm python3 uv docker curl jq rg; do printf "%-8s: " "$c"; command -v "$c" >/dev/null 2>&1 && $c --version 2>&1 | head -1 || echo "缺失"; done
```

期望的最低标准：

| 检查项 | 期望 | 不满足时看 |
| --- | --- | --- |
| `git --version` | 有输出即可 | [Git](#git) |
| `node --version` | `v22.22.3` 以上 | [Node.js](#node-js-用版本管理器) |
| `which node` | 路径在你 home 下（fnm/nvm 管理），**不是** `/usr/bin/node` | 同上 |
| `python3 --version` | `3.10` 以上 | [Python](#python-用-uv) |
| `uv --version` | 有输出即可 | 同上 |
| `docker info` | 不报 `Cannot connect to the Docker daemon` | [Docker 速成](/00-foundations/docker-primer) |
| `jq --version` | 有输出即可 | [CLI 三件套](#常用-cli-三件套) |

再跑一条端到端的：能不能从公网拉到 JSON 并解析。这一条同时验证了 `curl`、`jq` 和你的网络：

```bash
curl -s https://api.github.com/repos/openclaw/openclaw | jq -r '.pushed_at'
```

有日期输出就说明工具链通了。**顺带一提，这条命令本身就是本站的[核实手段之一](/appendix/contributing)**——查一个项目最近还有没有人提交。

## 常见问题

::: details 装完 fnm，新开终端 `node` 还是找不到
`fnm env` 那一行没生效。检查两点：一是有没有加到**当前 shell 对应**的配置文件（zsh 是 `~/.zshrc`，bash 是 `~/.bashrc`），二是加完有没有重开终端或 `source` 一次。

`echo $SHELL` 可以确认你当前用的是哪个 shell。
:::

::: details 我已经装了 conda / pyenv，还要换 uv 吗
不用马上换。能跑就继续跑。

但本手册后面涉及 Python 的地方（MCP Server、RAG 脚本）都会用 `uv` / `uvx` 写命令。你照着改成自己的等价命令即可——`uvx X` 约等于 `pipx run X`，`uv add X` 约等于在激活的环境里 `pip install X`。
:::

::: details 公司网络需要代理，很多安装脚本卡住
给 shell 设代理环境变量（`http_proxy` / `https_proxy` / `all_proxy`），大多数工具会读它们。

**但要注意两个不读环境变量的地方**：Docker daemon 拉镜像走它自己的配置；`sudo` 默认会清掉环境变量。前者见 [Docker 速成](/00-foundations/docker-primer)，后者用 `sudo -E` 保留环境。
:::

::: details 一台机器要装几套环境（工作/个人）怎么办
Node 用 `.node-version` 按项目切；Python 用 uv 的项目级虚拟环境天然隔离。

真正需要隔离的是**凭据**——不同环境的 API key 别混在同一个 shell profile 里。做法见[模块 2 · 密钥管理](/02-model-api/key-management)。
:::

## 接下来

- [Docker 速成](/00-foundations/docker-primer) — 唯一还没装的大件，n8n 和沙箱都要它
- [安全基线](/00-foundations/security-baseline) — 装完就该建立的习惯，别等出事再补
- 环境齐了想直接动手 → [模块 1 · 本地大模型](/01-local-llm/) 或 [模块 2 · 云端 API](/02-model-api/)
