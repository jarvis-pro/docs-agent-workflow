# 子工作流与模块化

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

一个画布上塞 60 个节点，改哪里都心惊胆战。子工作流是 n8n 唯一的模块化手段——它同时也是给 AI Agent 造工具的方式，所以这一章比看起来重要。

## 两个节点

| 节点 | 角色 | 内部类型 |
| --- | --- | --- |
| **Execute Sub-workflow** | 父工作流里的"调用"这一步 | `n8n-nodes-base.executeworkflow` |
| **When Executed by Another Workflow** | 子工作流的入口触发器 | `n8n-nodes-base.executeworkflowtrigger` |

```
父工作流                                    子工作流
┌──────────────────────────┐              ┌────────────────────────────┐
│ [Trigger]                │              │ [When Executed by          │
│    ↓                     │              │  Another Workflow]         │
│ [Execute Sub-workflow]───┼─────────────▶│    ↓                       │
│    ↓                     │              │ [干活...]                   │
│ 拿到子级最后一个节点的输出  │◀─────────────┼─── [最后一个节点]            │
│    ↓                     │              └────────────────────────────┘
│ [继续]                    │
└──────────────────────────┘
```

数据流很直白：父级把 item 传进子级的触发器，子级**最后一个节点的输出**原样回到父级的 Execute Sub-workflow 节点。

## 父节点：Execute Sub-workflow

### Source（从哪儿找子工作流）

| Source | 说明 |
| --- | --- |
| **Database** | 从下拉列表选，或直接填 Workflow ID。**推荐，基本只用这个** |
| **Define Below** / **Parameter** | 直接把工作流 JSON 写在参数里 |
| **Local File** | 从磁盘路径读 JSON。⚠️ **2.34 起废弃** |
| **URL** | 从 URL 拉 JSON。⚠️ **2.34 起废弃** |

::: warning Local File 和 URL 两种 Source 正在被移除
这两个来源在 **2.34 起标记为废弃**，n8n **3.0 会移除 Execute Workflow 节点的旧行为**。

老教程里"把工作流 JSON 放到 URL 上动态加载"的玩法要趁早改成 Database 源。真需要动态选择，用 Workflow ID 加表达式：Source 选 Database，ID 字段写表达式即可。
:::

### Mode（怎么喂 item）

| Mode | 行为 | 用在哪 |
| --- | --- | --- |
| **Run once with all items** | 把所有 item 一次性传给子工作流，**子工作流只执行一次** | 批量处理，子工作流内部自己循环 |
| **Run once for each item** | 每个 item 触发一次子工作流执行，**串行** | 需要每条数据独立成一次执行时（失败隔离、独立的 AI 会话） |

**"Run once for each item" 是绕开[子节点表达式陷阱](/04-workflow/n8n-data)的标准解法**：AI 子节点里的表达式只认第一个 item，那就让每个 item 都成为独立的一次执行。

代价是慢——它是串行的，100 个 item 就是 100 次顺序执行。量大的时候改成用 **Loop Over Items** 控制批次，或者上[队列模式](/04-workflow/n8n-scale)。

### Options

| 选项 | 说明 |
| --- | --- |
| **Wait for Sub-Workflow Completion** | 默认开。关掉 = **发射后不管**，父级立刻继续往下走 |

关掉它的典型场景：触发一堆互不相关的后台任务（比如给 50 个用户各跑一次同步），父级不需要结果。注意关掉之后**子工作流失败父级不知道**——子工作流自己要配 Error Workflow。

## 子触发器：When Executed by Another Workflow

### 三种输入模式

| 模式 | 行为 | 推荐度 |
| --- | --- | --- |
| **Define using fields below** | 显式声明字段名和类型。**这份 schema 会反过来填充父级 Execute Sub-workflow 的 "Workflow Inputs" 表单，也是 Call n8n Workflow Tool 给 AI 看的参数定义** | ⭐ 首选 |
| **Define using JSON example** | 贴一段示例 JSON，n8n 推断结构 | 结构复杂时凑合用 |
| **Accept all data** | 来什么收什么，不做校验 | 只在临时脚本里用 |

**强烈建议用 "Define using fields below"**，理由有三个：

1. 父级调用时有表单可填，不用记字段名
2. 类型不对会当场报错，而不是在子工作流第三个节点才炸
3. **AI Agent 把它当工具调用时，这份 schema 就是 function calling 的参数定义**——没有它，模型只能瞎猜

改了子工作流的输入字段之后，回到父级点 **Refresh** 重新拉 schema。

### 访问控制

在**子工作流**的设置里：**Settings → This workflow can be called by**。

这决定了谁能把它当子工作流调用。做工具库时把不该被外部随意调用的子工作流锁紧一点，尤其是那些会写数据、花钱的。

## 2.0 的一个行为修正

::: tip 等待型子工作流现在返回正确的数据了
子工作流中途进入**等待状态**（webhook 等待、n8n Form 等待提交、人工审批 HITL）时，1.x 里父级拿到的是**子级的输入数据**——这是个 bug，会让父级基于错误的数据继续。

**2.0 起父级会收到子级真正的结束输出。** 如果你有基于旧行为写的 workaround（比如父级重新查一遍状态），升级后要检查。
:::

## 什么时候该拆

| 信号 | 该不该拆 |
| --- | --- |
| 同一段逻辑在 3 个以上工作流里复制粘贴 | ✅ 拆成子工作流 |
| 想让 AI Agent 调用某个能力 | ✅ 必须拆——Call n8n Workflow Tool 只能挂子工作流 |
| 某一段特别容易失败，想单独重试/告警 | ✅ 拆，失败隔离 |
| 画布超过 30 个节点，滚动才能看全 | ✅ 拆 |
| 需要每条数据独立成一次执行 | ✅ 拆 + Run once for each item |
| 只是嫌画布乱 | ❌ 用 **Canvas Groups** 分组 + Sticky Note 注释就够了 |
| 这段逻辑只有一个调用方，而且很短 | ❌ 拆了反而更难读，还多一层执行记录 |

::: danger 拆子工作流不是免费的
每次子工作流调用都是**一次独立的执行记录**。一个父工作流跑 100 次 "Run once for each item"，执行历史里就多 100 条。

代价：
- 数据库涨得快（记得配 `EXECUTIONS_DATA_PRUNE`）
- 队列模式下每次调用都要走一遍调度
- 排查问题要在两个工作流之间来回跳

所以拆的粒度要**按职责**，不要按行数。一个子工作流 = 一件完整的事。
:::

## 一个实际的拆法示例

把"从 RSS 抓文章 → 用 LLM 总结 → 推到 Telegram"拆开：

```
主工作流：调度与分发
┌─────────────────────────────────────────────────┐
│ [Schedule Trigger 每小时]                        │
│   ↓                                             │
│ [RSS Read]  →  [Remove Duplicates]              │
│   ↓                                             │
│ [Execute Sub-workflow: 总结单篇]                 │
│   Mode = Run once for each item                 │
│   ↓                                             │
│ [Aggregate] → [Telegram 发送汇总]                │
└─────────────────────────────────────────────────┘

子工作流：总结单篇
┌─────────────────────────────────────────────────┐
│ [When Executed by Another Workflow]             │
│   输入字段：url (string), title (string)         │
│   ↓                                             │
│ [HTTP Request 抓正文]  ← Retry On Fail           │
│   ↓                                             │
│ [Basic LLM Chain 总结]                           │
│   ↓                                             │
│ [Edit Fields: 只输出 {title, summary, url}]      │
└─────────────────────────────────────────────────┘
```

拆开的好处在这个例子里很具体：

- 单篇抓取失败不会拖垮整批（子工作流独立执行）
- LLM 子节点的表达式陷阱被"每 item 一次执行"绕开了
- 这个子工作流**同时可以直接挂给 AI Agent 当工具**，一份逻辑两用

## 子工作流作为 AI 工具

这是子工作流最有价值的用法：**Call n8n Workflow Tool** 子节点可以把任意子工作流变成 Agent 能调的工具。

```
[AI Agent]
    ├── Chat Model
    ├── Memory
    └── Call n8n Workflow Tool ──▶ [你的子工作流]
                                    输入 schema 来自
                                    When Executed by Another Workflow
```

有个必须知道的坑（子工作流没发布会静默失败），在 [AI Agent 节点](/04-workflow/n8n-agent-node)那章详细讲。

## 常见问题

::: details 父级的 Workflow Inputs 是空的 / 字段对不上
子工作流的触发器要用 **Define using fields below** 模式。改完之后回父级点 **Refresh** 重新拉取 schema。
:::

::: details 子工作流跑了但父级拿到的数据不对
父级拿的是子工作流**最后一个执行到的节点**的输出。如果子工作流有分支，不同分支的最后节点输出结构不一样，父级就会拿到不一致的数据。

解法：在子工作流末尾统一加一个 **Edit Fields (Set)** 节点，把输出结构固定下来。这也让子工作流的"返回值契约"变得显式。
:::

## 接下来

- [Code 节点](/04-workflow/n8n-code) — 子工作流也搞不定的逻辑
- [AI Agent 节点](/04-workflow/n8n-agent-node) — 把子工作流变成 Agent 的工具
- [模块 8 · 任务派发模式](/08-fleet/dispatch) — 把子工作流的思路放大到多机
