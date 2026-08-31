# 命令速查

> **最后实测**：2026-08-31 · **对应版本**：Docker `29.7.2` · Compose `v5.4.0` · n8n `2.36.8` · OpenClaw `2026.8.1` · Ollama `0.33.2`

**这一页的价值在于密度。** 每条一行说明，不展开——展开的内容在各自章节，每组末尾都有回链。

用 `Ctrl/⌘ + F` 直接搜你要的命令。

## 环境自检

| 命令 | 干什么 |
| --- | --- |
| `node --version` | 看 Node 版本（OpenClaw 要求 `>=22.22.3`） |
| `which node` | 确认用的是版本管理器装的，不是 `/usr/bin/node` |
| `fnm install 24` / `fnm default 24` | 装 Node 并设为默认 |
| `eval "$(fnm env --use-on-cd --shell zsh)"` | fnm 的 shell 初始化（写进 `~/.zshrc`） |
| `uv python install 3.13` | 装一个 Python 解释器，不碰系统 Python |
| `uv add <pkg>` | 在当前项目装依赖 |
| `uvx <pkg>` | 临时下载并运行一个 Python 命令行工具（MCP Server 常用） |
| `uv tool install <pkg>` | 装全局命令行工具（替代 pipx） |
| `brew install <pkg>` / `sudo apt install <pkg>` / `winget install <Id>` | 三平台装包 |

→ [环境准备](/00-foundations/env-setup)

## Ollama

| 命令 | 干什么 |
| --- | --- |
| `curl -fsSL https://ollama.com/install.sh \| sh` | Linux 安装 |
| `ollama run <model>` | 拉取（如果没有）并进入交互对话 |
| `ollama run <model> "问题"` | 单次提问，可被脚本调用 |
| `ollama ps` | 看当前加载在显存里的模型 |
| `ollama stop <model>` | 把模型从显存里卸载 |
| `ollama show --modelfile <model>` | 导出 Modelfile，改参数的起点 |
| `ollama create <name> -f ./Modelfile` | 用 Modelfile 造一个带自定义参数的模型 |
| `ollama cp <src> <dst>` | 复制一个模型别名（给死板的客户端用） |
| `OLLAMA_CONTEXT_LENGTH=65536 ollama serve` | **起服务时把上下文调够**，跑 Agent 的头号必设项 |
| `OLLAMA_FLASH_ATTENTION=1 ollama serve` | 开 flash attention |
| `OLLAMA_KV_CACHE_TYPE=q8_0 ollama serve` | KV cache 量化，省显存 |
| `launchctl setenv OLLAMA_CONTEXT_LENGTH "65536"` | macOS 上给 Ollama.app 设环境变量 |
| `sudo systemctl edit ollama.service` | Linux 上给 systemd 服务加环境变量 |
| `curl http://localhost:11434/api/generate -d '{"model":"...","prompt":"..."}'` | 原生生成接口 |
| `curl http://localhost:11434/v1/chat/completions -d '...'` | OpenAI 兼容端点 |
| `curl http://localhost:11434/api/embed -d '{"model":"...","input":"..."}'` | 嵌入接口（返回 L2 归一化向量） |

→ [Ollama 完全指南](/01-local-llm/ollama) · [Ollama 进阶调优](/01-local-llm/ollama-advanced)

## OpenClaw

| 命令 | 干什么 |
| --- | --- |
| `curl -fsSL https://openclaw.ai/install.sh \| bash` | 官方安装脚本（带引导向导） |
| `npm install -g openclaw@latest --allow-scripts=openclaw` | npm 装法，**必须带 allow-scripts** |
| `openclaw --version` | 看版本 |
| `openclaw onboard` | 走一遍引导配置 |
| `openclaw doctor` | 体检 + 迁移旧路径结构，**装完先跑这个** |
| `openclaw gateway start` / `stop` / `restart` | 起停常驻服务 |
| `openclaw gateway install` | 装成系统守护进程（开机自启） |
| `openclaw gateway status --deep` | 深度健康检查 |
| `openclaw logs` | 看日志 |
| `openclaw dashboard` | 打开 Web 控制台 |
| `openclaw config set <path> <value>` | 改一项配置 |
| `openclaw models scan` / `status` / `set <id>` | 扫描可用模型 / 看当前 / 切换 |
| `openclaw models fallbacks add <id>` | 往降级链里加一个备用模型 |
| `openclaw channels login --channel <name>` | 接入消息渠道 |
| `openclaw channels status` | 看渠道连接状态 |
| `openclaw pairing list <channel>` / `approve <channel> <CODE>` | 看待配对请求 / 批准 |
| `openclaw skills search "<kw>"` / `install <ref>` / `list` | Skills 的搜、装、列 |
| `openclaw sandbox explain --agent <id>` | **看这个 Agent 实际的沙箱配置**（默认是 `off`） |
| `openclaw security audit` | 安全自查 |
| `openclaw update --channel stable` | 升级 |
| `curl -fsS http://127.0.0.1:18789/healthz` | 健康检查端点 |
| `curl -fsS http://127.0.0.1:18789/readyz` | 就绪检查端点 |
| `curl http://127.0.0.1:18789/v1/chat/completions -H 'Authorization: Bearer <TOKEN>' -d '...'` | **OpenAI 兼容 API，`model` 字段路由到 agent**——派活就靠它 |

→ [OpenClaw 安装部署](/05-agent/openclaw-install) · [运维](/05-agent/openclaw-ops) · [权限与沙箱](/05-agent/openclaw-security)

## Claude Code

| 命令 | 干什么 |
| --- | --- |
| `curl -fsSL https://claude.ai/install.sh \| bash` | 官方安装脚本 |
| `brew install --cask claude-code` | macOS Homebrew 装法 |
| `claude` | 进交互模式 |
| `claude "任务描述"` | 带初始任务进交互模式 |
| `claude -p "任务"` | **非交互执行**，编队 worker 的基础 |
| `claude -p "任务" --output-format json` | 结构化输出，配 `jq` 解析 |
| `... \| jq -r '.result'` | 从 JSON 输出里取结果文本 |
| `... \| jq -e '.is_error \| not'` | 判成败（**别只看退出码**） |
| `claude -p "任务" --max-turns 20` | 轮次上限 |
| `claude -p "任务" --max-budget-usd 1.00` | 预算上限 |
| `claude -p "任务" --permission-mode dontAsk` | 无人值守时不弹确认 |
| `claude -p "任务" --allowedTools "Read,Grep,Bash(npm test)"` | 白名单工具，**最小权限的落点** |
| `claude --permission-mode plan` | 先出计划不动手 |
| `claude -p "..." --continue` | 接着上一次会话 |
| `claude --resume <session-id>` | 恢复指定会话 |
| `claude --add-dir <path>` | 临时把另一个目录纳入工作范围 |
| `claude --worktree` | 在独立 git worktree 里干活 |
| `claude mcp add <name> -- <cmd>` | 加一个 stdio MCP Server |
| `claude mcp add --transport http <name> <url>` | 加一个 HTTP MCP Server |
| `claude auth login` / `auth status` | 登录 / 看登录状态 |
| `claude setup-token` | 生成给 CI 用的长期 token |
| `timeout 900 claude -p "..."` | **外层超时兜底**，防止挂死 |

→ [当作 Agent 运行时](/05-agent/claude-code) · [Headless 与 SDK](/05-agent/claude-code-headless)

## n8n

| 命令 | 干什么 |
| --- | --- |
| `curl -fsSL https://get.n8n.io \| sh` | 官方一键安装脚本 |
| `curl -fsSL https://get.n8n.io \| sh -s -- --upgrade` | 用同一个脚本升级 |
| `docker compose up -d` | 起 n8n（改了 compose 也用它） |
| `docker compose logs -f n8n` | 跟踪日志 |
| `docker compose exec n8n n8n audit` | **安全审计**，接真实数据前跑一次 |
| `openssl rand -hex 32` | 生成 `N8N_ENCRYPTION_KEY` |
| `curl http://localhost:5678/healthz` | 健康检查 |
| `docker compose exec -T postgres pg_dump -U n8n n8n \| gzip > n8n-$(date +%F).sql.gz` | 数据库备份 |
| `docker run --rm -v n8n_data:/data -v $(pwd):/backup alpine tar czf /backup/n8n-$(date +%F).tar.gz -C /data .` | 卷备份 |
| `docker run --name n8n-worker -e EXECUTIONS_MODE=queue n8nio/n8n:2.36.8 worker --concurrency=5` | 起一个队列模式 worker |
| `export N8N_LOG_LEVEL=debug` | 调试时开详细日志 |
| `cloudflared tunnel --url http://localhost:5678` | 临时给本地 n8n 一个公网 webhook 地址 |

::: warning 三个 n8n 环境变量，配错就白装
`N8N_ENCRYPTION_KEY` 丢了所有凭据作废；`N8N_SECURE_COOKIE` 在 HTTP 访问时必须设 `false`，否则"登录了但一直跳回登录页"；`GENERIC_TIMEZONE` 不设的话定时任务按纽约时间跑。

三个都在 [n8n 部署](/04-workflow/n8n-install)里有完整说明。
:::

→ [n8n 部署](/04-workflow/n8n-install) · [队列模式与扩展](/04-workflow/n8n-scale) · [安全与运维](/04-workflow/n8n-security)

## Docker

### 容器

| 命令 | 干什么 |
| --- | --- |
| `docker ps` / `docker ps -a` | 看运行中 / 全部容器 |
| `docker run -d --name X -p 127.0.0.1:8080:80 <image>` | **端口只绑本机**（默认会绑所有接口） |
| `docker run --rm -it --entrypoint sh <image>` | 用镜像起个临时 shell，排查启动失败时用 |
| `docker exec -it <name> sh` | 进运行中的容器 |
| `docker logs -f --tail 100 <name>` | 跟踪最后 100 行日志 |
| `docker logs --since 10m <name>` | 看最近 10 分钟的日志 |
| `docker stats --no-stream` | 看各容器的 CPU / 内存占用 |
| `docker inspect <name>` | 看完整配置（挂载、网络、环境变量） |
| `docker rm -f <name>` | 强制删除容器 |

### Compose

| 命令 | 干什么 |
| --- | --- |
| `docker compose up -d` | 起全部服务；配置改了会自动重建 |
| `docker compose ps` | 看本项目容器状态 |
| `docker compose logs -f <svc>` | 跟踪某个服务的日志 |
| `docker compose pull && docker compose up -d` | 标准升级两步 |
| `docker compose exec <svc> sh` | 进某个服务的容器 |
| `docker compose run --rm <svc> <cmd>` | 起一次性容器跑命令 |
| `docker compose config` | 渲染最终配置，排查变量替换 |
| `docker compose restart <svc>` | 重启（**不会**应用配置改动） |
| `docker compose down` | 停止并删容器和网络，**保留卷** |
| `docker compose down -v` | ⚠️ **连命名卷一起删——会丢数据** |

### 卷、网络、磁盘

| 命令 | 干什么 |
| --- | --- |
| `docker volume ls` | 列出所有卷 |
| `docker volume ls -f dangling=true` | 列出**没在用**的卷（prune 之前先看这个） |
| `docker volume inspect <vol>` | 看卷在宿主机上的实际路径 |
| `docker network ls` | 列出网络 |
| `docker network create <name>` | 建自定义网络（**同网络内可按容器名互访**） |
| `docker system df` | 看 Docker 占了多少磁盘 |
| `docker container prune` | 删已停止的容器（安全） |
| `docker image prune -a` | 删未被使用的镜像（安全，但下次要重新拉） |
| `docker builder prune` | 清构建缓存（常常是最大头） |
| `docker volume prune` | ⚠️ 删所有未被使用的卷——**确认过再跑** |

→ [Docker 速成](/00-foundations/docker-primer)

## Tailscale

| 命令 | 干什么 |
| --- | --- |
| `curl -fsSL https://tailscale.com/install.sh \| sh` | Linux 安装 |
| `tailscale up` | 上线（会给一个登录链接） |
| `sudo tailscale up --auth-key=tskey-auth-xxx --hostname=gpu-01` | 用预授权 key 无人值守上线并指定机器名 |
| `sudo tailscale login --advertise-tags=tag:worker` | 带 tag 上线（ACL 按 tag 授权） |
| `tailscale status` | 看 tailnet 里所有设备 |
| `tailscale netcheck` | 网络诊断（打洞情况、延迟） |
| `tailscale serve <port>` | 给本机服务一个 `.ts.net` 的 HTTPS 地址 |
| `tailscale up --shields-up` | 拒绝所有入站连接 |
| `alias tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"` | macOS 上 App 版的 CLI 路径 |

→ [组网：让机器互相看见](/08-fleet/networking)

## SSH 与远程执行

| 命令 | 干什么 |
| --- | --- |
| `ssh-keygen -t ed25519 -C "hub@fleet" -f ~/.ssh/id_fleet` | 生成编队专用密钥 |
| `ssh-copy-id -i ~/.ssh/id_fleet.pub user@host` | 把公钥装到 worker 上 |
| `ssh -o BatchMode=yes -o ConnectTimeout=10 <host> 'uptime'` | **非交互探活**（BatchMode 保证不会卡在密码提示上） |
| `ssh -o ControlMaster=yes -o ControlPersist=10m -fN <host>` | 建复用连接，后续命令免握手 |
| `ssh -O exit <host>` | 关掉复用连接 |
| `printf '%s\n' h1 h2 h3 \| xargs -P 8 -I{} ssh -o BatchMode=yes {} 'uptime'` | 并行在多台机器上跑同一条命令 |
| `ssh -N -L 18789:127.0.0.1:18789 user@host` | 本地端口转发（把远端服务映射到本机） |
| `ansible workers -i inventory.ini -m ansible.builtin.ping` | Ansible 批量探活 |
| `ansible-playbook -i inventory.ini fleet.yml --check --diff` | **先演练**再真跑 |

→ [远程执行](/08-fleet/remote-exec) · [Worker 标准化](/08-fleet/worker-image)

## Git

| 命令 | 干什么 |
| --- | --- |
| `git status` | **放 Agent 干活前先跑这个**，确认工作区干净 |
| `git diff` | **Agent 干完跑这个**，看它到底改了什么 |
| `git checkout -- <file>` | 还原单个文件（Agent 改坏了的后悔药） |
| `git stash` | 临时收起改动 |
| `git ls-files --error-unmatch .env` | 检查密钥文件有没有被跟踪（**报错才是对的**） |
| `git log --all --full-history -- .env` | 检查历史里有没有出现过它（**无输出才是对的**） |
| `git log -p -S "sk-" --all` | 按内容在全历史里搜密钥 |
| `git rm --cached .env` | 停止跟踪但保留本地文件 |
| `git check-ignore -v <path>` | 确认某个路径是被哪条 `.gitignore` 规则忽略的 |

→ [安全基线](/00-foundations/security-baseline)

## 排障通用

| 命令 | 干什么 |
| --- | --- |
| `lsof -iTCP -sTCP:LISTEN -P -n` | macOS：看所有监听端口（**查有没有裸奔在 `*:` 上**） |
| `ss -tlnp` | Linux：同上 |
| `lsof -i :5678` | 看谁占着某个端口 |
| `curl -fsS -o /dev/null -w "%{http_code}\n" <url>` | 只看 HTTP 状态码 |
| `curl -sIL -o /dev/null -w "%{http_code}\n" <url>` | 跟随跳转后看最终状态码 |
| `curl -s <url> \| jq .` | 拉 JSON 并格式化 |
| `curl -s <url>.md` | **很多文档站 URL 加 `.md` 直接给原文**，比读渲染页可靠 |
| `curl -s https://api.github.com/repos/<owner>/<repo> \| jq '{archived, pushed_at}'` | **查一个项目还活着没**（star 数不代表活着） |
| `rg -n "<pattern>" <dir>` | 全库搜索，默认跳过 `.gitignore` 里的东西 |
| `jq -r '.field'` | 取字段的原始文本（不带引号） |
| `jq -e '<expr>'` | 按结果设退出码，可直接用在 `if` / `&&` 里 |
| `df -h` / `du -sh *` | 看磁盘 / 看当前目录各项占用 |

→ [本站维护约定 · 高效核实的四个手段](/appendix/contributing#高效核实的四个手段)

## 接下来

- [选型决策表](/appendix/decision-tables) — 命令之外，结论在这里
- [资源与社区](/appendix/resources) — 命令记不住时去哪查一手文档
