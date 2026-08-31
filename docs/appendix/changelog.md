# 更新日志

> **最后更新**：2026-08-31

记录本站内容的**建设与订正**。倒序排列，最新的在最上面。

这一页存在的理由：这个领域三个月换一茬，读者需要知道**某一页最后一次被验证是什么时候**、以及**哪些结论已经被推翻过**。页首的"最后实测"日期回答前一半，这一页回答后一半。

## 记录约定

::: tip 发现内容过期时，在这里记一笔
完整流程见[本站维护约定 · 更新流程](/appendix/contributing#更新流程)，第 5 步就是回来加一条。

**一条记录写四件事**：

```markdown
## 2026-XX-XX · 一句话标题

### 订正
- **[页面名](/路径)** — 原来写的是 A，实际是 B。来源：<官方地址>

### 新增
- **[页面名](/路径)** — 讲什么

### 已知缺口
- **[页面名](/路径)** — 哪一段没核实，为什么
```

三条硬规矩：

1. **订正要写清楚"原来是什么"**。只写"已修正"，读者无法判断自己之前照着做的东西错在哪
2. **订正要附来源**。核实不了的不叫订正，叫猜测
3. **同时更新那一页页首的"最后实测"日期**。这一页是索引，那个日期才是读者第一眼看到的
:::

---

## 2026-08-31 · 补上"只有一台入门机器"这个视角

原来全站隐含假设读者有像样的显卡和多台机器。这一轮按一个真实起点——**一台 Windows 机器，GTX 1650 4 GB 显存 / 16 GB 内存 / 500 GB SSD**——把受影响的地方逐个补齐。**不是重写，是在每个受影响的位置加一段"这个档位怎么办"。**

### 新增

- **[硬件规划：从一台机器开始](/00-foundations/hardware-planning)** — 新章节。三种角色各需要什么配置、单机怎么分资源、4 GB + 16 GB 这台机器的完整案例、第二台该买什么、什么时候该买卡。
- **[完整案例走通 · 只有一台机器怎么办](/08-fleet/case-study#只有一台机器怎么办)** — 三个角色合并到一台的对照表，以及单机版失去了什么（没有真正的并行、关机全停、爆炸半径合并、体会不到两条派发路径的差别）。
- **[开源模型选型 · 4 GB 显存能选什么](/01-local-llm/model-selection#4-gb-显存能选什么)** — 3B / 4B 两档的候选与体积，上下文只有 8K 的原因，以及"这个档位不要指望工具调用"。
- **[Ollama · Windows 上该装原生版还是装进 WSL2](/01-local-llm/ollama#windows-上该装原生版-还是装进-wsl2)** — 本站唯一一处建议 Windows 用户**不要**放进 WSL2 的地方，含 `host.docker.internal:11434` 的连法和 `OLLAMA_HOST` 的安全边界。
- **[项目三 · 显存不够时：嵌入留本地，生成走 API](/10-projects/p3-local-rag#显存不够时-嵌入留本地-生成走-api)** — 这个项目对硬件的要求分两段，差一个数量级。
- **[项目五 · 只有一台机器的话，这一页做不了](/10-projects/p5-agent-fleet)** — p5 教的是并行，并行在一台机器上不存在。

### 订正

- **[完整案例走通](/08-fleet/case-study)** — "中枢和 worker 想放在同一台机器上"那条原来写 `endpoint` 填 `http://127.0.0.1:18789`。**n8n 跑在 Docker 里时这是错的**——容器里的 `127.0.0.1` 是容器自己。已改成 `host.docker.internal:18789`，并补上"Gateway 相应地不能只绑 loopback"。依据：[Docker 速成 · 要连宿主机](/00-foundations/docker-primer#结论二-要连宿主机-用-host-docker-internal)（该结论本身是实测过的）。
- **[模块 10 导读](/10-projects/) vs [项目二](/10-projects/p2-monitor-alert)** — 上一轮"留给人工决策"的那条 p2 硬件要求分歧已定案：按 [n8n 官方 compose 栈的 ≥4GB / 2 vCPU](/04-workflow/n8n-install#前置要求) 取 **2 核 4 GB**，导读里"同上，加 n8n（再留 1–2 GB）"这个含糊写法一并改掉。
- **[项目一](/10-projects/p1-personal-assistant)** — 前置表原来在"账号"一栏写"模型 API Key 一把，**或**本机 Ollama"，月成本写"全本地则只有电费"，读起来像是纯本地也是等价选项。这一页的核心是多轮工具调用，**消费级入门卡跑不动可靠的 Agent 大脑**。已改成 API 为主、本地为 fallback，并注明 fallback 的 8B 模型需要 8 GB 以上显存。
- **[项目三](/10-projects/p3-local-rag)** — 前置表原来写"有 8 GB 显存的显卡更好，没有也能跑（慢一些）"，把嵌入和生成算成了一笔账。实际是两笔：嵌入 4 GB 卡就够，生成 8B 的 Q4 约 4.9 GB、4 GB 装不下。已拆开。
- **[模块 1 导读](/01-local-llm/)** — "足够的磁盘"原来一律按 30B 模型算（留 100 GB 起步）。跑得动的档位不同，这个数差十倍。已改成按实际档位算，并补上"模型是最容易吃爆磁盘的一项"。

### 已知缺口

- **`host.docker.internal` 在 Windows 版 Docker Desktop 上访问宿主机 Ollama 的完整链路**（含 Windows Defender 防火墙规则的具体写法）没有实机跑过。域名可用性来自 [Docker 速成](/00-foundations/docker-primer)那一章的实测，"Ollama 需要绑 `0.0.0.0` 才能被容器访问"是按回环语义推出来的，**没有在 Windows 上实跑验证**。
- **GTX 1650 上的 38～45 tok/s** 是按带宽公式估算的量级，不是本机实测值。

---

## 2026-08-31 · 全站一致性复核

内容由多个人分批写成，这一轮**不看单页质量，只查跨模块的自相矛盾**：导读的自我描述对不对得上实际内容、同一个技术事实在不同模块有没有给出不同说法、术语译法统不统一。

死链与锚点由 `pnpm check` 覆盖（2013 个链接全部有效），这一轮不重复。

### 订正

- **[模块 5 导读](/05-agent/)** — "编码 Agent 横评"那一格原来写的是"Aider / OpenHands / Cline / Roo 等"。但 [编码 Agent 横评](/05-agent/coding-agents) 里 **Aider 和 Roo Code 只出现在"已经不能用了"的警告框里**，正文逐个点评的是 opencode / Codex CLI / Gemini CLI / Cline / OpenHands / goose / Cursor。导读等于把两个已停更的项目当成了这一章的主角。已改成正文实际覆盖的名单。
- **[模块 5 导读](/05-agent/)** — "Agent 开发框架"那一格原来写的是"LangGraph / CrewAI / AutoGen / Agno / Pydantic AI"。但 [Agent 开发框架](/05-agent/frameworks) 里 **AutoGen 没有独立小节**（它只作为"已进入 maintenance mode、接班人是 MAF"被提到），而**有独立小节的 MAF 反倒没被列进导读**。已换成 MAF 并补上"要不要用框架"这个前置问题。
- **全站 20 处** — `Agent` 的译法。[本站维护约定 · 术语翻译对照](/appendix/contributing#术语翻译对照)和[术语表](/00-foundations/glossary)都明写 **Agent 不译成"智能体"**，但"多智能体"在 12 个文件里出现了 20 次，同时"多 Agent"出现 26 次——**同一个概念两种译法混用**。最典型的是 [多 Agent 协作模式](/05-agent/multi-agent)：正文通篇用"多 Agent"，只有 H1 标题写"多智能体"；[选型决策表](/appendix/decision-tables)第九节标题是"多 Agent 协作模式"，节末回链却写"多智能体协作模式"。已按对照表统一为"多 Agent"，含侧边栏配置。
- **[任务派发模式](/08-fleet/dispatch)** — "推（Push）"的示意图画的是 `POST ──▶ Gateway :18789`，然后 Gateway `◀── 202 + task_id` 立刻应答。但同一页的"同步还是异步"一节明确写着 **OpenClaw 的 `/v1/chat/completions` 是同步的**，只有方式 C（自己包一层异步壳）才会返回 202。图和正文互相打架。已在图下补一句说明，指向"同步还是异步"一节。
- **[MCP 客户端接入](/06-mcp/clients)** — 页首版本标注原来写的是 `Claude Code / n8n 2.36.x / OpenClaw 2026.8.1`，读起来像是"Claude Code 的版本是 2.36.x"。全站其余 9 处标注的 Claude Code 版本都是 `2.1.247`（`2.36.x` 是 n8n 的）。已拆成三段分别标注。
- **[n8n 部署](/04-workflow/n8n-install)** — danger 框里混进了一个外文词：「任何能influence工作流的 Agent」。[安全与运维](/04-workflow/n8n-security)里的同一句话写的是"任何能**影响**工作流的 Agent"，据此订正。
- **[Headless 与 SDK](/05-agent/claude-code-headless)** — "被 n8n 调用"的示意图里写的是 `claude -p ... --json`，但这个参数不存在，全站其余 20 余处用的都是 `--output-format json`。已改正并重画方框对齐。
- **[模块 2 导读](/02-model-api/)** — 模块关系表里把模块 3 称作"提示工程"，其正式名称是"提示与上下文工程"（见侧边栏与[模块 3 导读](/03-prompting/)）。已统一。
- **本页 · 初版建成条目** — 规模表里模块 10 标着 `🚧 建设中`、开头写"覆盖模块 0~9"、行数写"约 3.8 万行"。实际模块 10 的 6 个页面已全部写完（共 3278 行），全站 125 页 40056 行。已按实际数据订正。

### 复核过但没发现问题的

记在这里，是为了下次不用重查：

| 检查项 | 结果 |
| --- | --- |
| 各模块导读的"本模块地图"是否漏页或指向不存在的页 | ✅ 12 个导读全部一一对应，无遗漏、无多余 |
| OpenClaw `sandbox.mode` 默认值（模块 5 / 6 / 9 / 附录共 8 处） | ✅ 一致，均为 `off` |
| OpenClaw HTTP API 形状（端口、路径、鉴权头、`model` 路由、`user` 字段续 session） | ✅ 模块 5 与模块 8 一致 |
| Claude Code headless 参数（模块 5 / 8 / 10 / 附录速查） | ✅ 一致（除上面那个图里的 `--json`） |
| n8n 队列模式是否免费（模块 4 / 8 / 附录共 6 处） | ✅ 一致，社区版免费、多主收费 |
| 本地模型默认上下文（模块 0 / 1 共 8 处） | ✅ 一致：按显存分档、官方三处文档矛盾、以 `ollama ps` 为准 |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE` 等 9 个跨模块复用的配置默认值 | ✅ 一致（上一轮已修的那处也确认统一了） |
| 各产品版本号在不同页之间是否漂移 | ✅ 一致（除上面那处 MCP 客户端页的歧义写法） |
| [选型决策表](/appendix/decision-tables)的结论 vs 各章正文 | ✅ 抽查十三项，含向量库阈值、切分默认值、编码 Agent 与框架结论，全部对得上 |
| 页首时效标记 | ✅ 124 个内容页全部有；首页是 `layout: home`，按设计无页首 |
| 表格列数、容器闭合、代码围栏配对 | ✅ 7186 行表格、1432 行容器，无一处不齐 |
| 混入的外文词 / 非中英文字符 | ✅ 除上面那处 `influence`，全站无其他 |

### 留给人工决策的

这两处我判断不了谁对谁错，**没有擅自改**：

- **[模块 10 导读](/10-projects/) vs [项目二 · 信息监控与告警](/10-projects/p2-monitor-alert)** — p2 的硬件要求两处对不上。导读的表格写"同上，加 n8n（再留 1–2 GB）"，其中"同上"指向 p1 那一行的"2 核 4 GB"，合起来是 2 核 5–6 GB；而 p2 自己的前置表写的是"2 核 2 GB 起"。两个数都是作者的经验值，无从判断哪个是实测过的。
- **页首标记 `最后实测` 与 `最后更新` 的分工** — 现在的规律是：概念页、导读、项目页、附录用"最后更新"（44 页），版本相关的技术页用"最后实测"（81 页），这个分工本身是合理的。但有 6 页写着"最后更新"却又跟了 `**对应版本**：...`（如[可观测性](/09-production/observability)、[密钥与凭据](/09-production/secrets)）。要不要把这几页改成"最后实测"，取决于它们到底有没有实机跑过——**这我无法代为断言**，所以原样保留。

---

## 2026-08-31 · 初版建成

从零建站到覆盖模块 0~10 的完整内容。

### 规模

| 模块 | 页数 | 状态 |
| --- | --- | --- |
| 首页 | 1 | ✅ |
| [模块 0 · 起步与地基](/00-foundations/) | 10 | ✅ |
| [模块 1 · 本地大模型](/01-local-llm/) | 14 | ✅ |
| [模块 2 · 云端模型与网关](/02-model-api/) | 9 | ✅ |
| [模块 3 · 提示与上下文工程](/03-prompting/) | 7 | ✅ |
| [模块 4 · 确定性工作流](/04-workflow/) | 15 | ✅ |
| [模块 5 · AI Agent 运行时](/05-agent/) | 17 | ✅ |
| [模块 6 · MCP 与工具生态](/06-mcp/) | 8 | ✅ |
| [模块 7 · 记忆与知识库](/07-rag-memory/) | 9 | ✅ |
| [模块 8 · 多机编排](/08-fleet/) | 12 | ✅ |
| [模块 9 · 生产化与运维](/09-production/) | 11 | ✅ |
| [模块 10 · 实战项目](/10-projects/) | 6 | ✅ |
| [附录](/appendix/) | 6 | ✅ |

全站 125 页、正文约 4.0 万行。技术栈：VitePress 1.x + pnpm，本地搜索，无外部服务依赖。

### 本轮实测确认的关键事实

这些是**与主流教程说法不一致**、且经过官方源或本机实跑核实的点。它们是这一版最有价值的部分：

| 发现 | 影响 | 详见 |
| --- | --- | --- |
| **Ollama 显存 < 24 GiB 时默认上下文只给 4K** | 跑 Agent 会"失忆"，被误认为模型能力不行 | [Ollama 进阶调优](/01-local-llm/ollama-advanced) |
| **OpenClaw 默认不开沙箱**（`sandbox.mode` 默认 `off`） | 装完直接用，`exec` 直接在宿主机跑 | [OpenClaw 权限与沙箱](/05-agent/openclaw-security) |
| **OpenClaw Gateway 自带 OpenAI 兼容 API，`model` 字段路由到 agent** | "给远程机器派活"退化成"发个 HTTP 请求" | [模块 8 导读](/08-fleet/) |
| **Claude Code 文档在 `code.claude.com`，不在 `platform.claude.com`** | 后者会 404 | [资源与社区](/appendix/resources) |
| **Roo Code 已归档、Continue 官方停止维护、Aider 半年未更新** | 大量"编码 Agent 横评"文章已作废 | [编码 Agent 横评](/05-agent/coding-agents) |
| **AutoGen 进入 maintenance mode，官方指向 MAF** | "LangGraph vs CrewAI vs AutoGen"三方对比已过期 | [Agent 开发框架](/05-agent/frameworks) |
| **opencode / OpenHands / goose / Strands 四个仓库在 2026 年内改名或迁移** | 老教程里的 clone 地址全指向旧位置 | [资源与社区](/appendix/resources) |
| **pgvector 用近似索引时 `WHERE` 在索引扫描之后应用** | 静默地少返回结果，不报错 | [向量数据库选型](/07-rag-memory/vector-db) |
| **Qdrant 默认无鉴权、无加密** | 6333 端口暴露 = 全部数据可读写 | [向量数据库选型](/07-rag-memory/vector-db) |
| **`docker run -p` 默认绑所有接口** | 以为只在本机跑，实际对局域网开放 | [安全基线](/00-foundations/security-baseline) |
| **默认 `bridge` 网络里容器不能按名字互访，自定义网络可以**（本机实测） | "容器连不上另一个容器"的高频原因 | [Docker 速成](/00-foundations/docker-primer) |
| **OpenClaw 有一批 SEO 仿冒文档站，排名靠前** | 照着仿冒站跑安装脚本 = 执行陌生人的代码 | [资源与社区](/appendix/resources) |
| **`openclaw migrate --from-moltbot` 这条流传很广的命令根本不存在** | 官方只支持 `claude` / `codex` / `hermes` 三个来源 | [OpenClaw 安装部署](/05-agent/openclaw-install) |

### 已知缺口

标了 `::: warning 未核实` 或 `::: danger` 的地方，按优先级列在这里。**这些是下一轮要补的。**

| 页面 | 缺什么 |
| --- | --- |
| [国内模型厂商](/02-model-api/china-providers) | 五家（百炼 / 智谱 / Kimi / 火山方舟 / MiniMax）的模型 ID 与定价未核实，页首已挂警告 |
| [MCP 客户端接入](/06-mcp/clients) | OpenClaw 的 MCP 配置字段名、Cursor / VS Code 的配置未核实 |
| [OpenRouter](/02-model-api/openrouter) | 定价加成的具体结构未核实 |
| [本地多模态与语音](/01-local-llm/multimodal-speech) | 整个 TTS 一节是二手来源，需实测 |
| [开源模型选型](/01-local-llm/model-selection) | Phi / gpt-oss 的当前版本与尺寸档未核实 |
| [嵌入与重排模型](/01-local-llm/embeddings-rerank) | 几个嵌入模型的维度未核实（已给自测命令） |
| [其他运行时横评](/01-local-llm/other-runtimes) | Jan / LocalAI / KTransformers 的具体命令未核实 |
| [Agent 开发框架](/05-agent/frameworks) | Agno 3.x 的具体 API 未核实（刚从 2.x 跨大版本） |
| [浏览器与 GUI 自动化](/05-agent/browser-agent) | browser-use 0.x 的配置字段未核实 |
| [向量数据库选型](/07-rag-memory/vector-db) | Chroma / RAGAS "仓库活跃但发版停滞"的原因未查明 |
| [全本地 RAG 实战](/07-rag-memory/local-rag-stack) | 代码用桩嵌入跑通了链路，真实 Ollama 调用未实测 |
| [远程执行](/08-fleet/remote-exec) | 用 Agent SDK 给 Claude Code 包 HTTP 服务的现成实现未找到（已指路 SSH 方案） |
| [任务派发模式](/08-fleet/dispatch) | n8n 代理环境变量在 Telegram 节点上的行为未核实 |

### 高危过期点

这几处变化最快，回看时**优先检查**：

| 位置 | 为什么 |
| --- | --- |
| [n8n 部署](/04-workflow/n8n-install) | 每周二发版；3.0 将在 2026 年 10 月带来大变 |
| [OpenClaw 全部章节](/05-agent/) | beta 周更、stable 月更，配置字段还在动 |
| [开源模型选型](/01-local-llm/model-selection) | 模型每个月都有新的，全站过期最快的一页 |
| [Ollama 进阶调优](/01-local-llm/ollama-advanced) | 默认上下文近期从固定值改成按显存分档，且官方三处文档自相矛盾 |
| [模块 2 各家 API](/02-model-api/) | 模型 ID、定价、限流经常调整 |
| [MCP 协议原理](/06-mcp/protocol) | spec `2026-07-28` 刚做过破坏性大改，SDK API 也全变了 |

---

## 接下来

- [本站维护约定](/appendix/contributing) — 订正流程和写作规范
- [资源与社区](/appendix/resources) — 去哪核实
- [选型决策表](/appendix/decision-tables) — 结论被推翻时，那一页也要跟着改
