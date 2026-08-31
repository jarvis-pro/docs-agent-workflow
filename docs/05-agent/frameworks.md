# Agent 开发框架

> **最后实测**：2026-08-31 · 版本号取自 PyPI 与各项目 GitHub 仓库当日快照

上一章讲的是**成品工具**，这一章讲**自己搭**：当现成的 Agent 运行时不合适，你要写代码时，用哪个框架。

先把最重要的话放前面：**大多数人不需要框架。** 下面先讲这个判断，再讲真要上的时候选哪个。

## 先问：你真的需要框架吗

一个 Agent 循环的骨架就是这么点东西（完整实现见 [Agent 解剖](/05-agent/agent-anatomy)）：

```
messages = [系统提示, 用户目标]
循环 (最多 N 轮):
    响应 = 模型.调用(messages, tools=工具表)
    如果 响应.没有工具调用:
        返回 响应.文本
    对每个 工具调用:
        结果 = 执行(工具调用)
        messages.追加(工具调用, 结果)
```

**这段逻辑大约 50 行代码。** 各家 SDK 现在都提供了现成的循环helper，连这 50 行都可以省掉。所以问题不是"框架能不能帮我写循环"——而是"框架能不能帮我处理循环之外的东西"。

| 你的需求 | 手写循环够吗 |
| --- | --- |
| 单个 Agent、十来个工具、跑完就结束 | ✅ 够，上框架是负债 |
| 要在任务中间停下来等人批准，几小时后接着跑 | ❌ 需要持久化与中断恢复 |
| 有分支、回退、循环，路径是图不是链 | ❌ 需要显式的状态机 |
| 多个 Agent 要协作、要隔离上下文 | ⚠️ 看规模，见[多 Agent 协作](/05-agent/multi-agent) |
| 要做可视化调试、要看每一步的 trace | ⚠️ 框架自带的可观测性确实省事 |
| 要跨 provider、跨模型统一接口 | ⚠️ 用[网关](/02-model-api/litellm)也能解决 |

::: tip 一条能用的判断标准
**框架的价值不在"帮你调模型"，在"帮你管状态"。**

如果你的 Agent 跑完一次就结束、失败了整个重跑也无所谓——那你不需要框架，你需要的是 50 行代码加一个轮次上限。

如果你的 Agent 要跑几小时、中途要暂停等人、崩了要从断点续、还要能回放调试——那状态管理是真问题，框架是在替你解决它。
:::

## 活跃度与版本快照

| 框架 | 当前版本 | 最近提交 | Star | 状态 |
| --- | --- | --- | --- | --- |
| [Pydantic AI](https://github.com/pydantic/pydantic-ai) | `2.36.0` | 当天 | 20k | 🟢 活跃 |
| [Agno](https://github.com/agno-agi/agno) | `3.0.4` | 当天 | 42k | 🟢 活跃 |
| [Microsoft Agent Framework](https://github.com/microsoft/agent-framework) | `1.16.0` | 当天 | 13k | 🟢 活跃（AutoGen 的官方接班人） |
| [CrewAI](https://github.com/crewAIInc/crewAI) | `1.15.18` | 3 天前 | 58k | 🟢 活跃 |
| [LangGraph](https://github.com/langchain-ai/langgraph) | `1.2.11` | 3 天前 | 41k | 🟢 活跃 |
| [OpenAI Agents SDK](https://github.com/openai/openai-agents-python) | `0.22.0` | 3 天前 | 29k | 🟢 活跃 |
| [LlamaIndex](https://github.com/run-llama/llama_index) | `0.14.24` | 2 天前 | 52k | 🟢 活跃（**定位已转向文档解析/OCR**） |
| [Strands Agents](https://github.com/strands-agents/harness-sdk) | `1.54.0` | 2 天前 | 7k | 🟢 活跃（**仓库已从 `sdk-python` 改名 `harness-sdk`**） |
| [AG2](https://github.com/ag2ai/ag2) | `1.0.3` | 1 天前 | 4.9k | 🟡 活跃但社区小 |
| [AutoGen](https://github.com/microsoft/autogen) | `0.7.5`（2025-09 发布） | 2026-04-06 | 61k | 🔴 **官方 maintenance mode** |

::: danger AutoGen 已经进入维护模式
`microsoft/autogen` 的 README 顶部现在挂着 **Maintenance Mode** 徽章，正文写着「AutoGen is now in maintenance mode. It will not receive new features or enhancements and is community managed going forward.」，并指引新用户去 **Microsoft Agent Framework（MAF）**，同时提供了从 AutoGen 迁移的官方指南。

PyPI 上的证据更直白：`autogen-agentchat` 的最新版本 `0.7.5` 发布于 **2025 年 9 月 30 日**，快一年没发新版了。

这件事影响很大——AutoGen 是过去两年中文技术文章里被引用最多的多 Agent 框架。**看到 2025 年的"LangGraph vs CrewAI vs AutoGen"三方对比，AutoGen 那一列已经过期。**

两条去处：官方路线是 **MAF**（`agent-framework`，微软自己维护，同时覆盖 Python 和 .NET）；社区路线是 **AG2**（AutoGen 的分叉，`ag2` 已发 1.0，但社区规模只有原项目的零头）。
:::

## 选型表

| 框架 | 抽象层次 | 状态管理 | 持久化 / 中断恢复 | 学习曲线 | 适合规模 |
| --- | --- | --- | --- | --- | --- |
| **手写循环** | 无 | 你自己的变量 | 你自己实现 | 最低 | 单 Agent、短任务 |
| **Pydantic AI** | 薄 | 依赖注入 + 类型 | 支持（见下） | 低 | 单 Agent、要类型安全 |
| **OpenAI Agents SDK** | 薄 | 会话 + 交接 | 有会话概念 | 低 | 单/少量 Agent |
| **Agno** | 中 | Agent 对象自带 | 支持存储后端 | 低 | 单 Agent 到小团队 |
| **Strands** | 中 | harness 级 | ⚠️ 未逐条核实 | 中 | 生产 Agent、多云 |
| **CrewAI** | 高（角色/任务） | Crew 编排 | ⚠️ 未逐条核实 | 低（概念直观） | 角色分工型多 Agent |
| **LangGraph** | 中（显式图） | **图状态 + checkpointer** | ✅ 这是它的核心卖点 | 高 | 复杂流程、生产系统 |
| **MAF** | 中高 | 工作流 + Agent | 面向企业，支持长期运行 | 中 | 企业级、.NET 生态 |
| **LlamaIndex** | 中 | Workflow 事件驱动 | 支持 | 中 | 文档密集型 |

### 抽象层次意味着什么

```
高 ┌──────────────────────────────────────────┐
   │ CrewAI：你声明「角色」和「任务」          │  写得快，
   │         框架决定怎么协作                  │  但框架的
   ├──────────────────────────────────────────┤  假设不合适时
   │ LangGraph / MAF：你画节点和边             │  很难掰回来
   │         框架管状态流转和持久化            │
   ├──────────────────────────────────────────┤
   │ Pydantic AI / OpenAI SDK：你写函数        │  控制力强，
   │         框架管类型校验和循环              │  样板代码多
   ├──────────────────────────────────────────┤
   │ 手写循环：全是你的                        │
低 └──────────────────────────────────────────┘
```

**抽象越高，跑通 demo 越快，改行为越难。** 这是这一栏唯一需要记住的事。CrewAI 的 demo 二十行就跑起来，但当你要的协作模式跟"角色扮演"这个隐喻对不上时，你会和框架对抗。

## 逐个点评

### LangGraph —— 状态管理是它的存在理由

它把 Agent 建模成一张**显式的图**：节点是步骤，边是转移条件，中间有一个共享的状态对象。核心能力是 **checkpointer**——每一步之后把状态存下来，于是你天然获得：

- **中断恢复**：进程崩了，从最后一个检查点接着跑
- **人在回路**：在某个节点停下来等人批准，几小时后再继续
- **时间旅行**：回到任意一个历史状态重跑，这是调试长任务的杀手锏

代价是**学习曲线陡**。你得先接受"把流程画成图"这套心智模型，而这跟大多数人写 Python 的习惯不一样。

**什么时候选它**：任务要跑很久、要能中断、要有人工审批环节。这三条占两条就值。

**什么时候不选**：任务十分钟内跑完、失败重跑无所谓。那你在为用不到的能力付学习成本。

### CrewAI —— 上手最快，天花板也最明显

心智模型是"组一个团队"：定义几个有角色和目标的 Agent，给它们分任务，框架安排协作。这个隐喻**对非工程背景的人极其友好**，也是它 58k star 的原因。

已经发到 `1.15.18`，1.x 意味着 API 相对稳定了。

**什么时候选它**：任务天然就是"几个专家分工"的形状——比如"研究员找资料、分析师出结论、编辑写成稿"。用它二十行代码就能跑通。

**什么时候不选**：你的流程有复杂的条件分支和回退。角色扮演隐喻表达不了"如果 A 失败就回到 B 重试三次然后走 C"。

### Pydantic AI —— 类型安全派

Pydantic 团队做的，自述是「How Python does AI」，现在已经到 `2.36.0`，功能面扩到了 Agent、实时语音、图像生成、嵌入。

它的差异化很清楚：**结构化输出和依赖注入是一等公民**。工具的入参出参都是 Pydantic 模型，IDE 有补全，运行时有校验，出错时错误信息可读。

**什么时候选它**：你的团队本来就重度用 Pydantic 和类型标注；或者你被非结构化输出坑过（模型返回的 JSON 少一个字段导致下游崩了）。

**什么时候不选**：你要的是开箱即用的多 Agent 编排。它的抽象刻意保持得薄。

### Agno —— 性能与轻量

自述是「The programming language for agentic software」，`3.0.4`，42k star，当天还在提交。主打轻量和实例化开销小。

**什么时候选它**：要在一个进程里跑大量 Agent 实例；或者你觉得 LangGraph 太重、CrewAI 太抽象，想要中间档。

::: warning Agno 的具体 API 我没有逐条核实
本页只核实了它的版本、活跃度和自我定位。`Agent` 类的参数、存储后端配置、团队编排的具体写法请以 [github.com/agno-agi/agno](https://github.com/agno-agi/agno) 的文档为准——它刚从 2.x 跨到 3.x，**大版本跨越通常意味着 API 有破坏性变更**。
:::

### OpenAI Agents SDK —— 薄且够用

`0.22.0`，还在 0.x，但迭代快、29k star。核心概念少：Agent、工具、交接（handoff）、护栏（guardrail）、会话。

**什么时候选它**：你已经在用 OpenAI 的模型，想要比手写循环多一点、比 LangGraph 少很多的东西。

**注意版本号**：0.x 意味着 API 还可能变。生产项目要把版本锁死。

### Microsoft Agent Framework —— AutoGen 的接班人

`agent-framework` `1.16.0`，同时支持 **Python 和 .NET**，这在这一批里是独一份。官方定位是企业级：稳定 API、长期支持承诺、多 provider、通过 A2A 和 MCP 做跨运行时互操作。

**什么时候选它**：你在微软生态里（Azure、.NET）；或者你是 AutoGen 老用户，需要一条有官方迁移指南的路。

**什么时候不选**：你只写 Python 且不在微软生态里。同样的事 LangGraph 生态更大、社区答案更多。

### Strands Agents —— 注意它改名了

仓库从 `strands-agents/sdk-python` 改名成了 **`strands-agents/harness-sdk`**，自述也变成了「Build an agent harness and control it end-to-end」，现在同时覆盖 Python 和 TypeScript。PyPI 包名仍是 `strands-agents`，版本 `1.54.0`。

改名本身是个信号：它的定位从"一个 SDK"收窄到了"agent harness"——即你自己掌控整个执行外壳。

### LlamaIndex —— 它已经不主要是 Agent 框架了

仓库描述现在是「LlamaIndex is the leading document agent and OCR platform」。它的 Workflows 仍然是个不错的事件驱动编排原语，但**项目重心明显转向了文档处理**。

**什么时候用它**：你的 Agent 任务是文档密集型的——解析 PDF、抽结构、做 OCR。这块见[模块 7](/07-rag-memory/)。

**什么时候不用**：纯粹为了 Agent 编排。这不再是它的主战场。

## 推荐结论

| 你的情况 | 选 |
| --- | --- |
| **不确定要不要框架** | 先手写循环，撞到状态管理的墙再说 |
| 任务简单、要类型安全 | **Pydantic AI** |
| 任务是"几个专家分工"的形状 | **CrewAI** |
| 长任务、要中断恢复、要人工审批 | **LangGraph** |
| 在微软 / .NET 生态 | **MAF** |
| 已在 OpenAI 生态、要轻量 | **OpenAI Agents SDK** |
| 从 AutoGen 迁出 | **MAF**（官方路线）或 **AG2**（社区分叉） |
| 文档解析是主要任务 | **LlamaIndex** |

::: details 那 LangChain 本体呢？
本章刻意只讨论 **LangGraph**，因为 LangChain 团队自己已经把 Agent 相关的能力收拢到 LangGraph 上了——LangGraph 仓库的自述就是「Build resilient agents」。

如果你在维护老的 LangChain Agent 代码，迁移方向是 LangGraph。如果你是新项目，直接从 LangGraph 开始，不用先学 LangChain。
:::

::: details 框架都解决不了的三件事
换哪个框架都躲不掉，必须你自己做：

1. **终止条件**。轮次上限、token 预算、超时。框架给你的默认值通常不是你想要的，没设就是账单事故。见[Agent 到底是什么](/00-foundations/concepts-agent)结尾。
2. **工具设计**。工具描述写得烂，换什么框架都救不回来。见[什么该做成工具](/06-mcp/tools-vs-scripts)。
3. **提示注入防御**。框架不会替你判断读进来的内容里有没有藏指令。见[提示注入防御](/09-production/prompt-injection)。
:::

## 接下来

- [Agent 解剖](/05-agent/agent-anatomy) — 手写循环到底长什么样，看完再决定要不要框架
- [多 Agent 协作模式](/05-agent/multi-agent) — 多个 Agent 怎么配合，以及什么时候不该配合
- [上下文工程](/03-prompting/context-engineering) — 框架管不了的那部分，全在这里
