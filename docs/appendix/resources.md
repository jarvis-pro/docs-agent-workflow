# 资源与社区

> **最后实测**：2026-08-31 · 本页所有链接当日实际请求过，返回 200

这一页解决两个问题：**去哪查一手信息**，以及**怎么分辨哪个是一手的**。

::: danger 这个领域的二手信息半衰期极短
写这份手册的过程中反复撞到同一件事：搜索排在前面的中文教程，很多是**半年前**的内容——那时候项目还没改名、配置字段还没变、某些被推荐的工具还没归档。

所以本站的纪律是：**涉及命令、字段名、版本号的内容，一律回官方源核实。** 这一页就是那些官方源的清单。
:::

## 先学三个取一手内容的技巧

这三招比"搜索 + 读二手文章"可靠得多，而且都不需要浏览器。

### 一、很多文档站 URL 加 `.md` 直接给原文

```bash
curl -s https://docs.n8n.io/hosting/installation/docker.md
```

拿到的是渲染前的 Markdown 原文——**表格和代码块完整保留**，不会被摘要工具吃掉细节。

已确认支持这个写法的站点：

| 站点 | 用法 |
| --- | --- |
| `docs.n8n.io` | 任意页面 URL 后加 `.md` |
| `docs.ollama.com` | 同上 |
| `code.claude.com/docs/en/*` | 同上 |
| `platform.claude.com/docs/en/*` | 同上 |

### 二、`llms.txt` 是给机器读的全站索引

```bash
curl -s https://docs.n8n.io/llms.txt
```

一次拿到全站页面清单，比在搜索框里猜关键词快得多。

### 三、GitHub API 查一个项目还活着没

```bash
curl -s https://api.github.com/repos/openclaw/openclaw | jq '{archived, pushed_at, stargazers_count}'
```

看 `archived`（是否归档）和 `pushed_at`（最近提交）。

**star 数是历史存量，提交时间才是流量。** 本手册在写横评时靠这一招发现：Roo Code 已归档、Continue 官方停止维护、AutoGen 进入维护模式、TGI 仓库已归档——而它们仍在被大量教程推荐。

## 官方文档

### 本手册的主线工具

| 项目 | 官方文档 | 官方？ | 备注 |
| --- | --- | --- | --- |
| n8n | [docs.n8n.io](https://docs.n8n.io) | ✅ 官方 | URL 加 `.md` 得原文；`llms.txt` 是全站索引 |
| OpenClaw | [docs.openclaw.ai](https://docs.openclaw.ai) | ✅ 官方 | **仿冒站极多，见下一节** |
| Ollama | [docs.ollama.com](https://docs.ollama.com) | ✅ 官方 | URL 加 `.md` 得原文 |
| **Claude Code** | [code.claude.com/docs/en](https://code.claude.com/docs/en/overview.md) | ✅ 官方 | ⚠️ **不在** `platform.claude.com`，去那里会 404 |
| Claude API | [platform.claude.com/docs/en](https://platform.claude.com/docs/en/about-claude/models/overview.md) | ✅ 官方 | `docs.anthropic.com` 会跳转过来 |
| MCP | [modelcontextprotocol.io](https://modelcontextprotocol.io) | ✅ 官方 | 规范修订版本号就是日期，如 `2026-07-28` |
| Docker | [docs.docker.com](https://docs.docker.com) | ✅ 官方 | |
| Tailscale | [tailscale.com/kb](https://tailscale.com/kb) | ✅ 官方 | |

### 模型与推理

| 项目 | 地址 | 官方？ |
| --- | --- | --- |
| Ollama 模型库 | [ollama.com/search](https://ollama.com/search) | ✅ 官方 |
| vLLM | [docs.vllm.ai](https://docs.vllm.ai) | ✅ 官方 |
| OpenRouter | [openrouter.ai/docs](https://openrouter.ai/docs) | ✅ 官方 |
| LiteLLM | [docs.litellm.ai](https://docs.litellm.ai) | ✅ 官方 |

### 检索与存储

| 项目 | 地址 | 官方？ |
| --- | --- | --- |
| pgvector | [github.com/pgvector/pgvector](https://github.com/pgvector/pgvector) | ✅ 官方仓库（README 就是文档） |
| Qdrant | [qdrant.tech/documentation](https://qdrant.tech/documentation/) | ✅ 官方 |

### 框架与工具链

| 项目 | 地址 | 官方？ |
| --- | --- | --- |
| LangGraph | [langchain-ai.github.io/langgraph](https://langchain-ai.github.io/langgraph/) | ✅ 官方 |
| CrewAI | [docs.crewai.com](https://docs.crewai.com) | ✅ 官方 |
| uv | [docs.astral.sh/uv](https://docs.astral.sh/uv/) | ✅ 官方 |
| Homebrew | [brew.sh](https://brew.sh) | ✅ 官方 |
| winget | [learn.microsoft.com/…/winget](https://learn.microsoft.com/en-us/windows/package-manager/winget/) | ✅ 官方 |
| WSL2 | [learn.microsoft.com/…/wsl/install](https://learn.microsoft.com/en-us/windows/wsl/install) | ✅ 官方 |
| jq | [jqlang.org/manual](https://jqlang.org/manual/) | ✅ 官方 |

## ⚠️ 仿冒站识别：以 OpenClaw 为例

OpenClaw 热度太高，长出了一批 SEO 农场站点。它们**排名还挺靠前**，内容是对官方文档的改写——有时候是错的改写。

| 类别 | 域名 |
| --- | --- |
| ✅ **官方** | `openclaw.ai`、`docs.openclaw.ai`、`openclaw.org`、`clawhub.ai`、`github.com/openclaw/openclaw` |
| ❌ **非官方仿冒** | `openclaw-ai.com`、`getopenclaw.ai`、`setupopenclaw.com`、`securemolt.com`、`openclawpulse.com`、`openclawexperts.io` |

### 怎么自己判断一个站是不是官方

不要靠"看起来专业"——仿冒站都做得挺像。用这四条：

| 检查 | 说明 |
| --- | --- |
| **1. 从 GitHub 仓库反查** | 官方仓库的 README / `package.json` 里写的那个域名才是官方的。**从仓库找文档，不要从搜索结果找仓库** |
| **2. 看域名形态** | 官方通常是 `<项目名>.<tld>` 或 `docs.<项目名>.<tld>`。带 `get`、`setup`、`pulse`、`experts`、`-ai` 后缀的组合，大概率是农场站 |
| **3. 看内容有没有"售后"** | 仿冒站只有教程，没有 changelog、没有 issue 链接、没有版本号 |
| **4. 交叉核对一个具体字段** | 挑一个配置字段名，去仓库里 `grep`。对不上就是改写出来的 |

::: danger 仿冒站的危险不止是"内容过时"
安装类页面尤其危险。**照着一个仿冒站的指令跑 `curl ... | bash`，你在把一个陌生人写的脚本以你的用户权限执行。**

规则：**安装命令只从官方仓库或官方文档站复制。** 不确定的时候，先把脚本下下来读一遍再跑：

```bash
curl -fsSL https://openclaw.ai/install.sh -o /tmp/openclaw-install.sh
```
:::

## GitHub 仓库

本手册提到过的项目，按模块归类。**这一列的"最近提交"随时会变，用上面第三招自己查当前状态。**

| 模块 | 项目 | 仓库 |
| --- | --- | --- |
| 1 | llama.cpp | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) |
| 1 | vLLM | [vllm-project/vllm](https://github.com/vllm-project/vllm) |
| 1 | SGLang | [sgl-project/sglang](https://github.com/sgl-project/sglang) |
| 1 | MLX LM | [ml-explore/mlx-lm](https://github.com/ml-explore/mlx-lm) |
| 1 | Jan | [janhq/jan](https://github.com/janhq/jan) |
| 1 | LocalAI | [mudler/LocalAI](https://github.com/mudler/LocalAI) |
| 4 | n8n | [n8n-io/n8n](https://github.com/n8n-io/n8n) |
| 5 | OpenClaw | [openclaw/openclaw](https://github.com/openclaw/openclaw) |
| 5 | opencode | [anomalyco/opencode](https://github.com/anomalyco/opencode) ⚠️ **已从 `sst/` 迁移** |
| 5 | Codex CLI | [openai/codex](https://github.com/openai/codex) |
| 5 | Gemini CLI | [google-gemini/gemini-cli](https://github.com/google-gemini/gemini-cli) |
| 5 | Cline | [cline/cline](https://github.com/cline/cline) |
| 5 | OpenHands | [OpenHands/OpenHands](https://github.com/OpenHands/OpenHands) ⚠️ **组织已从 `All-Hands-AI/` 改名** |
| 5 | goose | [aaif-goose/goose](https://github.com/aaif-goose/goose) ⚠️ **已从 `block/` 迁移** |
| 5 | LangGraph | [langchain-ai/langgraph](https://github.com/langchain-ai/langgraph) |
| 5 | CrewAI | [crewAIInc/crewAI](https://github.com/crewAIInc/crewAI) |
| 5 | Pydantic AI | [pydantic/pydantic-ai](https://github.com/pydantic/pydantic-ai) |
| 5 | MAF | [microsoft/agent-framework](https://github.com/microsoft/agent-framework) |
| 5 | Strands | [strands-agents/harness-sdk](https://github.com/strands-agents/harness-sdk) ⚠️ **已从 `sdk-python` 改名** |
| 6 | MCP 官方 Server | [modelcontextprotocol/servers](https://github.com/modelcontextprotocol/servers) |
| 6 | MCP Registry | [registry.modelcontextprotocol.io](https://registry.modelcontextprotocol.io) |
| 7 | pgvector | [pgvector/pgvector](https://github.com/pgvector/pgvector) |
| 8 | Tailscale | [tailscale/tailscale](https://github.com/tailscale/tailscale) |
| 0 | fnm | [Schniz/fnm](https://github.com/Schniz/fnm) |
| 0 | nvm | [nvm-sh/nvm](https://github.com/nvm-sh/nvm) |
| 0 | uv | [astral-sh/uv](https://github.com/astral-sh/uv) |
| 0 | ripgrep | [BurntSushi/ripgrep](https://github.com/BurntSushi/ripgrep) |
| 0 | jq | [jqlang/jq](https://github.com/jqlang/jq) |

::: warning 仓库改名和迁移比你想的频繁
上表里带 ⚠️ 的五个，**都是在 2026 年内改过名或换过组织的**。

后果是：老教程里的 `git clone` 地址、`go install` 路径、README badge 全部指向旧地址。GitHub 的重定向大多还在，但**搜索结果里的第三方文章不会跟着更新**。

看到一个仓库地址时，点进去确认一下有没有 "moved to" 提示。
:::

## 社区

| 社区 | 性质 | 值得看什么 |
| --- | --- | --- |
| [r/LocalLLaMA](https://www.reddit.com/r/LocalLLaMA/) | 第三方社区 | 本地模型的第一手实测——新模型出来几小时内就有人贴显存占用和速度 |
| [community.n8n.io](https://community.n8n.io) | ✅ n8n 官方论坛 | 官方员工会回帖；找具体节点的用法比翻文档快 |
| [n8n.io/workflows](https://n8n.io/workflows) | ✅ n8n 官方模板库 | 现成工作流，**当参考读，别直接导入生产** |
| [ClawHub](https://clawhub.ai) | ✅ OpenClaw 官方 | Skills 和插件的分发市场 |
| [MCP Registry](https://registry.modelcontextprotocol.io) | ✅ MCP 官方 | Server 的官方注册表，比搜"MCP server 推荐"可靠 |

::: warning 社区模板和第三方 MCP Server 都是"别人的代码"
n8n 模板库里的工作流、社区发布的 MCP Server、GitHub 上的 Skill——**它们会以你的权限运行**。

导入前至少看三件事：有没有往外发数据的节点 / 请求了哪些凭据 / 有没有 `Execute Command` 之类的执行节点。[MCP 安全](/06-mcp/security)里讲了"工具投毒"这种更隐蔽的形态。
:::

## 本站自己的核实纪律

如果你要修改这个站的内容，[本站维护约定](/appendix/contributing)里有完整规范。核心是四条，按可信度排序：

| 手段 | 说明 |
| --- | --- |
| **1. 跑本机真实二进制** | `claude --help`、`ollama --help`、`docker run --help`——拿到的是**当前这个版本**的真实参数，比任何文档都准 |
| **2. 实跑验证行为** | 退出码、错误走 stdout 还是 stderr、超限返回什么——这类细节文档往往不写，但会坑人 |
| **3. `curl` 直取官方原文** | 比经过摘要的抓取保真度高，能拿到完整表格和代码块 |
| **4. GitHub API 查存活** | 写横评前必做，不是可选项 |

## 接下来

- [本站维护约定](/appendix/contributing) — 想订正内容时的完整流程
- [更新日志](/appendix/changelog) — 发现内容过期时在那里记一笔
- [命令速查](/appendix/cheatsheet) — 上面三个技巧的命令都在那儿
