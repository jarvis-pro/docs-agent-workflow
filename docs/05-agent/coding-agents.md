# 编码 Agent 横评

> **最后实测**：2026-08-31 · 活跃度与版本号取自各项目 GitHub 仓库与 npm/PyPI 当日快照

这一章回答一个具体问题：**除了 Claude Code，什么时候该用别的？**

先说结论：**大多数时候不用换。** 但有四种情况值得换——模型被锁死、要在 IDE 里做人机配合、需要沙箱化的 Web 界面、或者你根本不用 Claude 系模型。下面把每种情况对应到具体项目。

## 活跃度快照

这个领域死得比长得快。**先看谁还活着，再看谁好用。**

| 项目 | 最近提交 | Star | 当前版本 | 状态 |
| --- | --- | --- | --- | --- |
| [opencode](https://github.com/anomalyco/opencode) | 当天 | 203k | `1.18.25` | 🟢 活跃（**仓库已从 `sst/` 迁到 `anomalyco/`**） |
| [Codex CLI](https://github.com/openai/codex) | 当天 | 120k | `0.151.0` | 🟢 活跃 |
| [Gemini CLI](https://github.com/google-gemini/gemini-cli) | 3 天前 | 107k | `0.57.0` | 🟢 活跃 |
| [OpenHands](https://github.com/OpenHands/OpenHands) | 1 天前 | 86k | `1.16.0` | 🟢 活跃（**组织已从 `All-Hands-AI/` 改名**） |
| [Cline](https://github.com/cline/cline) | 2 天前 | 67k | CLI `3.0.60` | 🟢 活跃 |
| [goose](https://github.com/aaif-goose/goose) | 当天 | 54k | `1.48.0` | 🟢 活跃（**仓库已从 `block/` 迁走**） |
| [Qwen Code](https://github.com/QwenLM/qwen-code) | 当天 | 28k | `0.22.3` | 🟢 活跃 |
| [ZooCode](https://github.com/Zoo-Code-Org/Zoo-Code) | 当天 | 1.8k | `3.80.1` | 🟢 活跃（Roo Code 的社区续命分支） |
| [Aider](https://github.com/Aider-AI/aider) | 2026-05-22 | 49k | `0.86.2`（2026-02 发布） | 🟡 **停滞约半年** |
| [Continue](https://github.com/continuedev/continue) | 2026-07-21 | 36k | `2.0.0`（终版） | 🔴 **官方宣告停止维护、仓库只读** |
| [Roo Code](https://github.com/RooCodeInc/Roo-Code) | 2026-05-15 | 24k | `3.54.0` | 🔴 **已归档，扩展 5 月 15 日关停** |

::: danger 三个还在被大量教程推荐、但其实已经不能用了
- **Roo Code**：仓库 **archived**，README 里写着「The Roo Code Extension was shut down on May 15th」，官方给的去处是社区分支 **ZooCode** 和它的上游 **Cline**。中文圈"Cline vs Roo Code"的对比文章现在有一半是废的。
- **Continue**：README 首段就是「本仓库不再积极维护，对所有用户只读」，并做了一个「Final 2.0.0 Release」——移掉匿名遥测、拔掉鉴权，然后收摊。35.7k star 不代表它还活着。
- **Aider**：没归档，但最后一次提交停在 2026-05-22，PyPI 上 `aider-chat` 最新版 `0.86.2` 是 **2026 年 2 月**发的。一个曾经每周发好几个版本的项目，半年没动，按这个领域的节奏等同于停更。老项目继续用没问题，新项目别押它。

star 数是历史存量。**看最近提交时间和最近一次发版。**
:::

## 主对比表

| 项目 | 定位 | 运行形态 | 支持模型 | Headless 可调用 | 最适合 |
| --- | --- | --- | --- | --- | --- |
| **Claude Code** | 工程 Agent 运行时 | CLI + SDK | Claude 系 | ✅ 一等公民 | 编队 worker、复杂代码任务 |
| **Codex CLI** | 终端编码 Agent | CLI + IDE 插件 + 桌面端 | OpenAI 系 | ✅ `codex exec` | 已在 OpenAI 生态、CI 流水线 |
| **Gemini CLI** | 终端编码 Agent | CLI | Gemini 系 | ✅ `-p` + JSON 输出 | 超长上下文、免费额度 |
| **opencode** | 模型无关的终端 Agent | CLI + TUI | 任意（多家 provider） | ✅ | 想换模型不想换工具 |
| **Cline** | IDE 内人机配合 | VS Code / JetBrains / CLI / SDK | 任意 | ✅ CLI 支持 | 边看边改、逐步审批 |
| **OpenHands** | 沙箱里的自主开发者 | Web UI + Docker + CLI | 任意 | ✅ | 隔离环境跑长任务 |
| **goose** | 通用本地 Agent | CLI + 桌面 GUI | 任意 | ✅ | 不限于写代码的本地自动化 |
| **Qwen Code** | 终端编码 Agent | CLI | Qwen 系为主 | ✅ | 国内模型、中文语料 |
| **Cursor** | AI 原生 IDE | 编辑器 + CLI + 云 Agent | 多家（含自研 Composer） | ✅ Headless/CI 模式 | 重度 IDE 用户、团队协作 |
| **Windsurf** | 见下方说明 | — | — | — | — |
| ~~Roo Code~~ | — | — | — | — | **已关停** |
| ~~Continue~~ | — | — | — | — | **已停止维护** |
| ~~Aider~~ | — | — | — | — | 半年未更新，不建议新用 |

::: warning Windsurf 现在叫别的名字了
`windsurf.com/changelog` 现在直接返回 **Devin 文档站**的页面，标题是「Devin Desktop changelog」，侧栏里是 Devin Desktop / Devin Local Agent / Cascade / Windsurf Plugins。也就是说 Windsurf 已经并入 Cognition 的 Devin 产品线，独立品牌只剩插件那一块还在用旧名。

**看到 2025 年的"Cursor vs Windsurf"对比文章，直接当历史资料读。** 具体的产品边界与定价我没有逐条核实，以 `docs.devin.ai` 为准。
:::

## Headless 能力：编队场景真正的分水岭

本手册的[董事长模式](/08-fleet/)要求 Agent **能被脚本和 n8n 调用**。这一栏比任何功能列表都重要，所以单独展开。

| 项目 | 非交互调用方式 | 结构化输出 |
| --- | --- | --- |
| **Claude Code** | 见[Headless 与 SDK](/05-agent/claude-code-headless) | ✅ |
| **Codex CLI** | `codex exec "任务"` | 进度走 stderr，最终结果走 stdout |
| **Gemini CLI** | `gemini -p "任务"` | `--output-format json` / `stream-json` |
| **Cline** | `cline "任务"`，也可管道输入 | 官方描述为「fully headless for CI/CD」 |
| **Cursor** | CLI 有独立的 Headless / CI 文档章节 | 有 TypeScript / Python SDK |
| **OpenHands** | 有 CLI 与 headless 运行方式 | ⚠️ 未逐条核实 |

Codex 的非交互模式最干净：

```bash
codex exec "总结这个仓库的结构，列出风险最高的 5 个地方"
```

它把进度输出到 stderr、只把最终回答写到 stdout，所以可以直接管道：

```bash
codex exec "为最近 10 个提交生成 release notes" | tee release-notes.md
```

不想在磁盘上留会话记录，加 `--ephemeral`：

```bash
codex exec --ephemeral "排查这个仓库并给出下一步建议"
```

Gemini CLI 的等价写法，配合 `--output-format json` 就能被 n8n 的 Code 节点直接解析：

```bash
gemini -p "解释这个代码库的架构" --output-format json
```

Cline 的 CLI 是新增能力，装法是标准 npm 全局包：

```bash
npm install -g cline
```

## 逐个点评

### opencode —— 模型无关派的头号选择

203k star，是这一批里 star 最高的开源项目，且**当天还在提交**。它的核心主张是：Agent 的能力不该被绑在某一家模型上。

**什么时候选它**：你在 OpenRouter 或自建 LiteLLM 网关后面接了一堆模型（见[模块 2](/02-model-api/)），想在同一个终端工具里随时切换，甚至用本地 Ollama 跑。

**什么时候不选**：你已经买了 Claude 或 ChatGPT 的订阅，只用那一家。第一方工具对自家模型的调优永远更深。

### Codex CLI —— OpenAI 生态里的最优解

工程质量很高（Rust 实现），装法多，非交互模式的输出契约设计得干净。除了 CLI 本体，它还有 SDK、App Server、MCP Server、GitHub Action、Hooks、Skills、Plugins 一整套扩展面，功能地图和 Claude Code 高度重合。

**什么时候选它**：团队已经在用 OpenAI 的模型和账单；或者你要在 GitHub Actions 里跑，它有现成的 Action。

### Gemini CLI —— 长上下文与额度

Gemini 系模型的上下文窗口是它最实在的优势：**整个中型仓库一次塞进去**，不用做检索。对"读懂一个陌生代码库"这类任务收益很直接。

**什么时候选它**：一次性要喂进去的材料超过其他模型的窗口；或者你在预算敏感的场景下需要免费/低价额度。

**什么时候不选**：需要密集的多轮工具调用。窗口大不等于长程任务不迷路。

### Cline —— 唯一还在活跃的 IDE 内配合派

Roo Code 关停、Continue 停更之后，**开源 IDE 插件这条路基本只剩 Cline 一家**。它现在的形态是五合一：VS Code 扩展、JetBrains 插件、CLI、SDK，外加一个叫 Kanban 的并行任务看板（每张卡片一个 git worktree）。

**什么时候选它**：任务需要你**边看边批**——每一步改动都想过目，不接受 Agent 闷头跑二十分钟再给你一个大 diff。IDE 里的逐步审批体验，终端工具做不到同样的顺手。

**什么时候不选**：任务要在无人值守下跑。人机配合的强项在这里变成负担。

### OpenHands —— 要沙箱就选它

86k star，定位是"沙箱里的自主开发者"：默认在 Docker 容器里干活，配 Web 界面。它是这批工具里**隔离做得最认真**的。

**什么时候选它**：你要让 Agent 跑一个你不完全信任的任务，又不想它碰宿主机；或者你要给非工程同事一个能点的界面。

**什么时候不选**：只是想在自己项目里快速改几个文件。为此起一套 Docker 环境不划算。

### goose —— 不止写代码

它的自述是"an open source, extensible AI agent that goes beyond code suggestions"。有 CLI 也有桌面 GUI，扩展机制围绕 MCP 建。功能定位上更接近本手册模块 5 里的 [OpenClaw](/05-agent/openclaw-install)，而不是纯编码工具。

**什么时候选它**：你要的是一个本地通用 Agent，写代码只是它任务的一部分。

### Cursor —— 商业 IDE 的现状

闭源，但**能力边界已经远超"带 AI 的编辑器"**。当前文档里能看到的东西包括：Plan Mode、Subagents、Hooks、Skills、Plugins、Rules、MCP、Cloud Agents、代码审查（Bugbot）、CLI（含 Shell Mode、ACP、Headless/CI）、TypeScript 与 Python SDK，甚至自带的 Git 托管（Origin）。

模型侧它同时接了 Claude（Opus 5 / Sonnet 5 / Fable 5）、Gemini、GPT、Grok，以及自研的 Composer。

**什么时候选它**：团队要统一工具链、要审计和权限、要人能接手 Agent 干到一半的活。付费买的是这些，不是补全。

**什么时候不选**：你的工作流已经是终端 + git，编辑器只是文本框。那 Cursor 的大部分价值你用不上。

## 怎么选：一张决策图

```
                  你的任务是什么形状？
                          │
        ┌─────────────────┼─────────────────┐
        │                 │                 │
   无人值守跑完        边跑边审批        不信任这个任务
        │                 │                 │
        ▼                 ▼                 ▼
   终端 Agent         IDE 插件          沙箱方案
        │                 │                 │
        │                 ▼                 ▼
        │             Cline            OpenHands
        │          （唯一活跃的         （Docker 隔离）
        │            开源选项）
        │
        ▼
   模型锁定在哪一家？
        │
   ┌────┼────┬─────────┬──────────┐
   │    │    │         │          │
 Claude OpenAI Gemini  Qwen    都不锁
   │    │    │         │          │
   ▼    ▼    ▼         ▼          ▼
Claude Codex Gemini  Qwen     opencode
 Code   CLI   CLI    Code
```

## 那到底什么时候该离开 Claude Code

四种情况，其余时候别折腾：

| 情况 | 换成 | 为什么 |
| --- | --- | --- |
| **合规或成本要求不能用 Claude** | opencode / goose | 它们对 provider 中立，能接自建网关和本地模型 |
| **要在编辑器里逐步审批每个改动** | Cline | 终端工具的审批粒度做不到同样自然 |
| **任务不可信，必须隔离** | OpenHands | 默认容器化，不用自己搭沙箱 |
| **一次要喂进超大上下文** | Gemini CLI | 窗口是硬指标，换提示词技巧补不回来 |

反过来，**这些理由不足以让你换**：

- "听说 X 更新" —— 上面刚证明了三个"很火"的项目已经死了
- "X 支持更多模型" —— 你实际会用几个？
- "X 的 star 更多" —— star 是存量，提交时间才是流量

::: tip 一个务实的组合
终端主力用 **Claude Code**（编队 worker 也是它），编辑器里配一个 **Cline** 做人机配合，不信任的任务丢给 **OpenHands** 的容器。三个工具覆盖三种任务形状，互不重叠。

模型全部走[统一网关](/02-model-api/litellm)，这样换模型不需要动工具配置。
:::

## 常见问题

::: details 我的项目里还在用 Aider / Continue / Roo Code，要马上迁吗？
不用马上。**能跑就继续跑**——它们不会突然停止工作。

但要做两件事：一是别在新项目里引入；二是把它们从团队推荐清单里去掉，避免新人踩进去。Roo Code 的用户优先看 ZooCode（社区分支，还在活跃）或回到 Cline（Roo Code 的上游）。
:::

::: details 为什么表里没有 GitHub Copilot / 通义灵码这类补全工具？
因为它们主要解决的是**补全**，不是 Agent。按[模块 0 的自主性分级](/00-foundations/concepts-agent)，补全工具停在 L0~L1：它不自己决定调哪些工具、跑几轮、什么时候算完。

这些工具现在也都加了 Agent 模式，但它们的核心竞争力和评价维度跟本章讨论的不是一回事，混在一张表里比不出有用的结论。
:::

## 接下来

- [Agent 开发框架](/05-agent/frameworks) — 上面这些是成品工具，这一章讲怎么自己搭
- [Headless 与 SDK](/05-agent/claude-code-headless) — 把编码 Agent 变成能被调用的 worker
- [任务派发模式](/08-fleet/dispatch) — 有了 worker 之后怎么给它们派活
