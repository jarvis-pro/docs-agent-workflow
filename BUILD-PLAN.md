# 内容建设进度表

> 不在 `docs/` 下，不会被发布到站点。纯粹是施工计划。
>
> 最后更新：2026-08-31

## 规则

- **每次最多 3 个任务并行**，跑完一组跟用户确认再跑下一组
- **禁止子 Agent 再派生子 Agent**（上次 4 个任务派生出 17 个，token 消耗失控）
- 每个任务限制检索次数，写不准的内容标 `::: warning 未核实` 而不是编造

## 已完成

| 文件 | 状态 |
| --- | --- |
| `docs/.vitepress/config.mts` | ✅ 完整导航+侧边栏（=课程大纲） |
| `docs/.vitepress/theme/` | ✅ 中文排版优化 |
| `docs/index.md` | ✅ 首页 |
| `docs/00-foundations/index.md` | ✅ |
| `docs/00-foundations/landscape.md` | ✅ 三层心智模型 |
| `docs/00-foundations/concepts-llm.md` | ✅ |
| `docs/00-foundations/concepts-agent.md` | ✅ |
| `docs/00-foundations/workflow-vs-agent.md` | ✅ 最重要的选型章 |
| `docs/00-foundations/local-vs-cloud.md` | ✅ |
| `docs/04-workflow/index.md` | ✅ 含 n8n 2.x 破坏性变更警告 |
| `docs/04-workflow/n8n-install.md` | ✅ 基于 2.36.8 实测 |
| `docs/05-agent/index.md` | ✅ |
| `docs/05-agent/openclaw-install.md` | ✅ 基于 2026.8.1 |
| `docs/05-agent/openclaw-architecture.md` | ✅ 含 OpenAI 兼容 API 关键发现 |
| `docs/08-fleet/index.md` | ✅ |
| `docs/08-fleet/topology.md` | ✅ |
| `docs/appendix/contributing.md` | ✅ 风格规范（子 Agent 必读） |

## 已核实的研究资料（供后续章节引用）

存在 scratchpad，**写相关章节前先读**：

| 文件 | 覆盖 |
| --- | --- |
| `scratchpad/research/openclaw.md` | OpenClaw 2026.8.1 全面核实：安装/架构/配置/模型/渠道/Skills/安全三层/HTTP API/远程 |
| `scratchpad/research/n8n.md` | n8n 2.36.8 全面核实：2.0 破坏性变更/部署/队列/表达式/AI 节点全清单/MCP 三件套/Code 节点 |

## 待办队列

### ~~第 1 组~~ ✅ 已完成（2026-08-31）

| # | 任务 | 输出 | 页数 | 行数 |
| --- | --- | --- | --- | --- |
| 1-A | 模块 2 · 云端模型与网关 | `docs/02-model-api/` | 9 | 2234 |
| 1-B | 模块 3 · 提示与上下文工程 | `docs/03-prompting/` | 7 | 2081 |
| 1-C | 模块 6 · MCP 与工具生态 | `docs/06-mcp/` | 8 | 2350 |

**第 1 组遗留待补**：
- 国内厂商五家（阿里百炼/智谱/Kimi/火山方舟/MiniMax）的模型 ID 与定价未核实，`china-providers.md` 页首已挂 danger
- `clients.md` 里 OpenClaw MCP 具体字段名、Cursor/VS Code 配置未核实
- OpenRouter 定价加成结构未核实

### ~~第 2 组~~ ✅ 已完成（2026-08-31）

| # | 任务 | 输出 | 页数 | 行数 |
| --- | --- | --- | --- | --- |
| 2-A | 模块 1 · 本地大模型 | `docs/01-local-llm/` | 14 | 4463 |
| 2-B | 模块 4 剩余（n8n 深入） | `docs/04-workflow/` | 13 | 3201 |
| 2-C | 模块 5 剩余（OpenClaw 深入） | `docs/05-agent/` | 5 | 2486 |

**第 2 组遗留待补**：
- `multimodal-speech.md` 整个 TTS 一节是二手来源，需实测
- `model-selection.md` 里 Phi / gpt-oss 的当前版本与尺寸档未核实
- `embeddings-rerank.md` 几个嵌入模型的维度未核实（已给自测命令）
- SGLang 完整参数、Jan/LocalAI/KTransformers 的具体命令未核实

### ~~第 3 组~~ ✅ 已完成（2026-08-31）

| # | 任务 | 输出 | 页数 | 行数 |
| --- | --- | --- | --- | --- |
| 3-A | 模块 5 Claude Code + Agent 解剖 | `docs/05-agent/` | 5 | 1902 |
| 3-B | 模块 5 其他方案横评 | `docs/05-agent/` | 4 | 1087 |
| 3-C | 模块 7 · 记忆与知识库 | `docs/07-rag-memory/` | 9 | 2519 |

**第 3 组遗留待补**：
- Agno 3.x 具体 API、browser-use 0.x 配置字段未核实
- Chroma / RAGAS 的"仓库活跃但发版停滞"现象未查明原因
- `local-rag-stack.md` 的代码用桩嵌入跑通了链路，但真实 Ollama 调用未实测

### 第 4 组（额度吃紧，改为逐个跑）

| # | 任务 | 输出 | 页数 | 状态 |
| --- | --- | --- | --- | --- |
| 4-A | 模块 8 剩余 **用户核心目标** | `docs/08-fleet/` | 10 | ✅ 4588 行 |
| 4-B | 模块 9 · 生产化与运维 | `docs/09-production/` | 11 | 待跑 |
| 4-C | 模块 0 剩余 + 附录剩余 | `docs/00-foundations/`, `docs/appendix/` | 8 | 待跑 |

**4-A 遗留待补**：用 Agent SDK 给 Claude Code 包 HTTP 服务的现成实现未找到（已指路 SSH 方案）；
n8n 代理环境变量在 Telegram 节点上的行为未核实

### ~~第 5 组~~ ✅ 已完成（2026-08-31）

| # | 任务 | 结果 |
| --- | --- | --- |
| 5-A | 模块 10 · 实战项目 | ✅ 6 页 / 3278 行 |
| 5-B | 链接与锚点校验 | ✅ 写成脚本 `scripts/check-links.py`，2034 个链接全部有效，`ignoreDeadLinks` 已关 |
| 5-C | 全站一致性复核 | ✅ 修 9 类问题 / 19 个文件 |

## 🎉 全部完成

**125 页 / 40113 行**，`pnpm verify` 三项全绿（插值检查 + 链接锚点检查 + 严格模式构建）。

## 写作时的已知陷阱

| 陷阱 | 处理 |
| --- | --- |
| n8n 的 `{{ $json.xxx }}` 会被 Vue 模板编译器当插值求值，SSR 报错 | 用 `<code v-pre>` 包裹，或整段放进代码块 |
| Anthropic 文档已迁到 `platform.claude.com`，URL 加 `.md` 得原文 | 核实 Claude 相关内容走这个 |
| OpenAI 文档已迁到 `developers.openai.com/api/docs` | |
| n8n 文档 URL 加 `.md` 得原文，`llms.txt` 是全站索引 | |

## 备注

- 模块 8（多机编排）是用户的核心目标，`index.md` 和 `topology.md` 已由主会话亲自写完，
  剩余章节在第 4 组。若 token 吃紧，可优先提到第 2 组。
- 第 5 组的 B/C 是收尾质检，必须在所有内容写完后跑。
