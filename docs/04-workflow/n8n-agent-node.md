# AI Agent 节点

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

n8n 的 AI Agent 节点是个**在工作流内部的小型 Agent 循环**。它能干不少事，但它不是[模块 5](/05-agent/) 里那种能自己开终端、写文件、跑一整晚的 Agent 运行时。这一章讲怎么用好它，以及**什么时候该把活交出去**。

## 现状：只剩一种 Agent

::: warning agent type 设置已经废弃
官方原话：**AI Agent 节点的 agent type 设置自 n8n 1.82.0 起废弃，所有 AI Agent 节点现在都作为 `Tools Agent` 工作。**

也就是说这些老模式已经没有选择的必要了，而且 **v1 版本的 Agent 节点（连同这些模式）将在 n8n 3.0 移除**：

| 已废弃的模式 | 现在怎么办 |
| --- | --- |
| **SQL Agent** | 用 Postgres / MySQL **工具子节点** + 新版 Agent 节点 |
| **Conversational Agent** | Tools Agent 本来就支持对话，挂个 Memory 就行 |
| **OpenAI Functions Agent** | Tools Agent 底层就是 function calling |
| **Plan and Execute Agent** | 拆成多个节点，或用 **AI Agent Tool** 做分层 |
| **ReAct Agent** | Tools Agent |

中文教程里"选 SQL Agent 模式连数据库"这类写法全部过期。3.0 之后打开这些老工作流会直接坏掉，**趁现在迁**。
:::

## 插槽

```
   main                                                    main
  ──────▶ ┌────────────────────────────────────────┐ ──────▶
          │              AI Agent                  │
          │           （Tools Agent）               │
          └─┬──────────┬──────────┬──────────┬─────┘
            │          │          │          │
      Chat Model   Memory     Tool ×N   Output Parser
       【必需】     【可选】    【必需】     【可选】
```

| 插槽 | 必需？ | 说明 |
| --- | --- | --- |
| **Chat Model** | ✅ | 必须是支持工具调用的模型 |
| **Tool** | ✅ **至少一个** | 没有工具的 Agent 是没意义的——那种情况用 Basic LLM Chain |
| **Memory** | ❌ | 需要多轮上下文才挂 |
| **Output Parser** | ❌ | 需要结构化输出时挂 Structured Output Parser |

::: danger 至少要挂一个工具子节点
这是硬性要求。只连了 Chat Model 的 Agent 节点会报错。

如果你发现自己在给 Agent 挂"零个有用的工具"，说明你要的其实是 **Basic LLM Chain**——它更快、更便宜、结果更可预测。
:::

## Agent 循环长什么样

```
用户输入
   │
   ▼
┌──────────────────────────────────────┐
│ 模型看到：系统提示 + 工具列表 + 输入      │
└──────────────┬───────────────────────┘
               ▼
        需要调工具吗？
          │        │
         是        否
          │        └────────▶ 输出最终答案 ──▶ main 输出
          ▼
   ┌─────────────────┐
   │ 执行工具子节点    │
   │ 把结果塞回上下文  │
   └────────┬────────┘
            └──────────▶ 回到"模型看到"这一步（最多 Max Iterations 次）
```

**Max Iterations** 是个要留意的参数：它决定 Agent 最多来回几轮。设太小复杂任务做不完，设太大失控的 Agent 能烧掉一大笔 token。原理见[Agent 解剖](/05-agent/agent-anatomy)。

## Call n8n Workflow Tool：最有用也最容易踩坑的工具

`n8n-nodes-langchain.toolworkflow`，把任意子工作流变成 Agent 能调的工具。

| 参数 | 说明 |
| --- | --- |
| **Description** | **告诉模型什么时候该用这个工具**。写得越具体，模型调得越准 |
| **Source** | Database（选工作流或填 ID）/ Define Below |
| **Workflow Inputs** | 点 **Refresh** 从子工作流的 Workflow Input Schema 拉字段 |

每个输入字段的值可以是：固定值、表达式、**"Let the model define this parameter"**（让模型填）、或显式写 <code v-pre>$fromAI()</code>。

::: danger 子工作流没发布 → 工具调用失败，而且错误被吞掉
官方文档点名的坑，值得一字不落地复述：

**生产环境下，被调用的子工作流必须已经发布（Published）**，否则工具调用失败并返回：

```
Workflow is not active and cannot be executed
```

要命的是——**这个错误是作为"工具执行结果"返回给模型的**，不是抛出成执行失败。模型拿到这句话，会当成一条普通的工具返回值，然后基于它继续编答案。最终你看到的是一段长长的、看起来正常的 Agent 回复，里面某处藏着"我暂时无法访问该功能"。执行记录是**绿色的成功**。

**排查清单**：Agent 答得莫名其妙时，第一件事是去执行记录里展开工具调用的原始返回，看有没有这行字；第二件事是确认每个被当工具用的子工作流都点过 **Publish**。
:::

### `$fromAI()` 怎么写

```javascript
$fromAI('city')
$fromAI('days', '要查询的天数，1 到 7', 'number', 3)
$fromAI('includeHourly', '是否需要逐小时预报', 'boolean', false)
```

四个参数：`key`、`description`、`type`（`string`/`number`/`boolean`/`json`）、`defaultValue`。

**description 就是给模型看的参数说明**，本质上是 function calling 的 schema。写"要查询的天数，1 到 7" 比写"days" 靠谱得多。

## 其他值得知道的工具

### Think Tool

`toolthink`。给模型一个"停下来整理思路"的动作——它不做任何实际操作，只是让模型把中间推理写出来。

多步任务、需要在几个工具之间做取舍时，挂上它能明显提升成功率。代价是多消耗一些 token。

### AI Agent Tool

`toolaiagent`，把**另一个 Agent 当工具**挂进来。这样能搭出分层结构：

```
[主 Agent]  ——决定派给谁
   ├── AI Agent Tool ──▶ [研究 Agent]（挂搜索工具、网页抓取）
   ├── AI Agent Tool ──▶ [写作 Agent]（挂知识库检索）
   └── Call n8n Workflow Tool ──▶ [发布子工作流]
```

**但要克制。** 每一层都是一次完整的模型调用循环，成本和延迟是乘法关系，出错时排查也更难。两层基本就是实用上限。多 Agent 的模式讨论见[模块 5 · 多 Agent 协作](/05-agent/multi-agent)。

### HITL：让人来批准

**Chat 节点** 的 **Send and Wait for Response** 操作可以卡在流程中间等人回复：

| 响应类型 | 说明 |
| --- | --- |
| **Approval** | 内联按钮，点了才继续 |
| **Free Text** | 等一段自由文本输入 |

前提是 Chat Trigger 的 **Response Mode** 设成 **Using Response Nodes**。**Embedded Chat 模式不支持**，那种情况用 Respond to Webhook。

2.6.0 起 Chat 节点还能**作为 Agent 工具调用的人工审批闸**——Agent 想调某个危险工具时，先弹给人确认。这是让 Agent 碰生产数据的最低安全线。

## Guardrails 节点

`n8n-nodes-langchain.guardrails`，独立的内容护栏节点，可以放在 Agent 前面（过滤输入）或后面（过滤输出）。

两种操作：

| 操作 | 行为 |
| --- | --- |
| **Check Text for Violations** | 检查，违规的走 **Fail** 分支 |
| **Sanitize Text** | 把匹配到的内容替换成占位符 |

支持的护栏类型：

| 类型 | 说明 |
| --- | --- |
| **Keywords** | 关键词列表 |
| **Jailbreak** | 越狱提示检测（基于 LLM，阈值 0–1） |
| **NSFW** | 不良内容（基于 LLM） |
| **PII** | 个人信息，可选实体类型如 `CREDIT_CARD`、`EMAIL_ADDRESS`、`PHONE_NUMBER`、`US_SSN` |
| **Secret Keys** | API key / token 泄漏检测，三档严格度：Strict / Balanced / Permissive |
| **Topical Alignment** | 话题是否跑偏 |
| **URLs** | 域名白名单、允许的协议、屏蔽 userinfo、是否允许子域 |
| **Custom** | 自己写一段 LLM 提示 |
| **Custom Regex** | 自定义正则 |

基于 LLM 的护栏（Jailbreak / NSFW / Topical / Custom）需要在 **Model** 插槽上挂一个 Chat Model。

**最实用的两个用法**：

1. **出站方向挂 Secret Keys + PII**——防止 Agent 把凭据或用户隐私写进日志、发到外部
2. **入站方向挂 Jailbreak**——用户输入进 Agent 之前先筛一遍

不过要清楚：护栏是**减少**风险不是消除风险。真正的防线是权限最小化，见[模块 9 · 提示注入防御](/09-production/prompt-injection)。

## 能力边界：什么该给 n8n Agent，什么该交出去

这是本章最重要的一节。n8n 的 AI Agent 节点和一个真正的 Agent 运行时（Claude Code、OpenClaw 之类）**不是一回事**：

| 维度 | n8n AI Agent 节点 | 外部 Agent 运行时 |
| --- | --- | --- |
| 生命周期 | 一次工作流执行内，秒到分钟级 | 长时会话，可以跑几小时 |
| 工具来源 | 画布上挂的子节点 | 本地文件系统、shell、任意 MCP server、浏览器 |
| 能不能写代码并运行 | 只能通过 Custom Code Tool，受沙箱限制 | ✅ 这是它的主场 |
| 能不能读写本机文件 | ❌（`N8N_RESTRICT_FILE_ACCESS_TO` 限死） | ✅ |
| 迭代深度 | Max Iterations 卡着，通常个位数 | 几十上百轮 |
| 状态与记忆 | Memory 子节点，会话级 | 项目级持久记忆、文件系统就是状态 |
| 可观测性 | ⭐ 执行记录里每一步都能看 | 取决于运行时 |
| 可靠性 | ⭐ 有重试、超时、错误分支 | 弱 |

**分工原则**：

```
┌──────────────────────────────────────────────────────────┐
│  n8n：编排层                                              │
│  定时 / 收 webhook / 路由 / 重试 / 汇总 / 告警 / 留痕        │
│         │                                                │
│         │  HTTP 调用（或 MCP）                             │
│         ▼                                                │
│  外部 Agent 运行时：执行层                                  │
│  开终端、改代码、跑测试、操作浏览器、长时间探索                 │
└──────────────────────────────────────────────────────────┘
```

**该用 n8n Agent 节点的场景**：

- 分类 / 抽取 / 改写 / 总结这类"一次调用能搞定"的活（其实用 Chain 更好）
- 需要在 3~5 个明确的工具里选一个调用，比如"查订单还是查物流"
- 客服型对话：挂 Memory + 知识库检索工具 + 少量业务工具
- 给已有工作流加一点点判断力，而不是重构整条流程

**该交给外部 Agent 运行时的场景**：

- 需要读写代码仓库、跑测试、改配置
- 需要在一台机器上长时间自主探索
- 需要用浏览器操作没有 API 的网站
- 需要几十轮以上的迭代

调用方式在[模块 8 · 远程执行](/08-fleet/remote-exec)和[任务派发模式](/08-fleet/dispatch)里讲。简单说就是：n8n 用 HTTP Request 节点把任务丢过去，拿一个 task id，然后要么等回调、要么轮询状态——**别用同步 webhook 等一个跑十分钟的 Agent**，理由见[触发器全解](/04-workflow/n8n-triggers)。

## 常见问题

::: details Agent 从来不调用某个工具
① 工具的 **Description** 写清楚了吗——模型是靠这段话决定调不调的 ② 模型本身支持工具调用吗（本地 7B 模型经常不行）③ 工具太多了吗，超过十几个之后模型的选择准确率明显下降 ④ 试试挂个 **Think Tool**。
:::

::: details Agent 的回答里说"无法访问该功能"，但执行记录是成功的
展开工具调用的原始返回，大概率是 `Workflow is not active and cannot be executed`——被当工具用的子工作流没发布。见上面那条 danger。
:::

## 接下来

- [队列模式与扩展](/04-workflow/n8n-scale) — Agent 工作流很吃资源，需要横向扩
- [模块 5 · Agent 解剖](/05-agent/agent-anatomy) — 真正的 Agent 循环是怎么跑的
- [模块 6 · MCP 与工具生态](/06-mcp/) — 把工具从画布里解放出来
