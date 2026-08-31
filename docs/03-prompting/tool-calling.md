# 工具调用原理

> **最后更新**：2026-08-31

工具调用（tool calling / function calling）是 Agent 的手脚。这一章把底层报文拆开给你看——**理解了协议，你就明白为什么工具描述比系统提示词更重要，以及为什么小模型做 Agent 会翻车。**

## 先破一个误解

**模型不执行任何东西。**

它做的事只有一件：输出一个"我想调用 `read_file`，参数是 `{"path": "src/app.ts"}`"的结构化片段。**真正去读文件的是你的代码。** 模型连你有没有真的执行都不知道，它只是在下一轮请求里看到了一段"工具结果"文本。

这个认知直接决定了三件事：

| 事实 | 推论 |
| --- | --- |
| 参数是模型**生成**的 | 参数可能是编的、可能越界，**必须校验** |
| 执行由你的代码完成 | 危险操作的闸门装在你这边，不在模型那边 |
| 结果只是塞回去的文本 | 你可以截断、摘要、改写——这是[上下文工程](/03-prompting/context-engineering)的抓手 |

## 一轮完整的报文

以 Anthropic 的 Messages API 为例（各家形状不同，字段对照见下一节）。

### 第 1 步：请求里带上工具定义

```json5
{
  "model": "claude-opus-5",
  "max_tokens": 4096,
  "tools": [
    {
      "name": "get_weather",
      "description": "查询指定城市的当前天气。当用户问到天气、气温、是否下雨时调用。",
      "input_schema": {
        "type": "object",
        "properties": {
          "location": { "type": "string", "description": "城市名，例如：杭州" },
          "unit": {
            "type": "string",
            "enum": ["celsius", "fahrenheit"],
            "description": "温度单位，默认 celsius"
          }
        },
        "required": ["location"]
      }
    }
  ],
  "messages": [{ "role": "user", "content": "杭州现在多少度？" }]
}
```

工具定义就是 **name + description + JSON Schema**。和[结构化输出](/03-prompting/structured-output)用的是同一套 schema 语言。

### 第 2 步：模型返回 tool_use

```json5
{
  "stop_reason": "tool_use",
  "content": [
    { "type": "text", "text": "我查一下杭州的天气。" },
    {
      "type": "tool_use",
      "id": "toolu_01A2b3C4",
      "name": "get_weather",
      "input": { "location": "杭州", "unit": "celsius" }
    }
  ]
}
```

注意 `stop_reason` 是 `tool_use` 而不是 `end_turn`——**Agent 循环就是靠这个字段判断要不要继续转**。

### 第 3 步：你执行，然后把结果塞回去

```json5
{
  "messages": [
    { "role": "user", "content": "杭州现在多少度？" },
    {
      "role": "assistant",
      "content": [
        { "type": "text", "text": "我查一下杭州的天气。" },
        { "type": "tool_use", "id": "toolu_01A2b3C4", "name": "get_weather",
          "input": { "location": "杭州", "unit": "celsius" } }
      ]
    },
    {
      "role": "user",
      "content": [
        { "type": "tool_result", "tool_use_id": "toolu_01A2b3C4",
          "content": "28°C，多云，湿度 65%" }
      ]
    }
  ]
}
```

三个关键点：

1. **助手那一轮要原样回填**，包括 `tool_use` 块。少了它，`tool_use_id` 对不上，API 直接报错。
2. **`tool_use_id` 是配对的钥匙**。并行调用时全靠它区分谁是谁的结果。
3. **工具结果是以 `user` 角色回去的**。在模型眼里，这就是"外部世界告诉我的话"——**它和用户说的话在同一个信道里**，这正是提示注入的根源。

### 第 4 步：模型基于结果继续

```json5
{
  "stop_reason": "end_turn",
  "content": [{ "type": "text", "text": "杭州现在 28°C，多云，湿度 65%。" }]
}
```

`stop_reason` 变回 `end_turn`，循环结束。

### 整体时序

```
你的代码                          模型 API
   │                                │
   │─── messages + tools ──────────→│
   │                                │ 决定：需要工具
   │←── stop_reason: tool_use ──────│
   │    + tool_use 块                │
   │                                │
   ├─ 校验参数                       │
   ├─ 执行（读文件/调 API/跑命令）      │
   ├─ 截断 & 结构化返回结果            │
   │                                │
   │─── + tool_result ─────────────→│
   │                                │ 决定：还需要 / 够了
   │←── tool_use 或 end_turn ───────│
   │                                │
   └──── 循环直到 end_turn 或撞上限 ──┘
```

**这个循环就是 [Agent 到底是什么](/00-foundations/concepts-agent)里画的那张图的报文级版本。**

## 各家字段对照

| 概念 | Anthropic | OpenAI Chat Completions | OpenAI Responses API |
| --- | --- | --- | --- |
| 工具定义 | `tools: [{name, description, input_schema}]` | `tools: [{type:"function", function:{name, description, parameters}}]` | `tools: [{type:"function", name, description, parameters, strict}]` |
| 模型的调用 | content 块 `{type:"tool_use", id, name, input}` | `message.tool_calls[]` → `{id, type, function:{name, arguments}}` | output 项 `{type:"function_call", call_id, name, arguments}` |
| 配对 ID | `id` ↔ `tool_use_id` | `id` ↔ `tool_call_id` | `call_id` ↔ `call_id` |
| 回填结果 | user 消息里的 `{type:"tool_result", tool_use_id, content}` | `{role:"tool", tool_call_id, content}` | `{type:"function_call_output", call_id, output}` |
| 参数类型 | `input` 是**对象** | `arguments` 是 **JSON 字符串**，要 parse | `arguments` 是 **JSON 字符串** |
| 强制用工具 | `tool_choice: {type:"any"/"tool"/"auto"/"none"}` | `tool_choice: "required"/"auto"/"none"/{...}` | 同左 |

::: warning 参数一律用 JSON 解析器解析，别做字符串匹配
OpenAI 系的 `arguments` 本来就是字符串，必须 `JSON.parse()`。

Anthropic 系虽然给的是对象，但**不同模型对 Unicode、正斜杠的转义方式不一样**。任何形式的 `input.includes("...")` 式判断都会在某个模型上突然失效。
:::

## 并行工具调用

现代模型默认**一轮可以发起多个工具调用**：

```json5
{
  "stop_reason": "tool_use",
  "content": [
    { "type": "tool_use", "id": "toolu_1", "name": "read_file", "input": {"path": "a.ts"} },
    { "type": "tool_use", "id": "toolu_2", "name": "read_file", "input": {"path": "b.ts"} },
    { "type": "tool_use", "id": "toolu_3", "name": "grep", "input": {"pattern": "TODO"} }
  ]
}
```

这能大幅减少轮次——3 个文件从 3 轮变 1 轮，省时间也省 token（每轮都要重发整个历史）。

**工程上的三条纪律**：

1. **并发执行**，别串行跑完再回。串行的话并行调用就白给了。
2. **所有结果放进同一条 user 消息**。拆成多条会**悄悄教会模型别再并行调用**——不报错，只是以后它不这么干了。
3. **失败的也要返回**，带 `is_error: true`。漏掉某个 `tool_use_id` 的结果，请求直接报错。

需要严格串行时（比如后一步依赖前一步），关掉它：`tool_choice` 里加 `disable_parallel_tool_use: true`。

**并发安全性是你的责任。** 模型不知道 `git push` 和 `grep` 能不能同时跑。区分只读工具和写工具，写工具串行化。

## 工具描述怎么写

**这是本章最实用的一节。** 模型选不选一个工具、怎么填参数，全靠读那段描述。

### 描述要写"什么时候调"，不只是"这是什么"

| 差 | 好 |
| --- | --- |
| `搜索` | `在项目代码里按正则搜索。当你需要定位某个符号、函数名或字符串出现在哪些文件时调用。不要用它读整个文件，读文件用 read_file。` |
| `获取用户信息` | `根据用户 ID 查询用户档案（姓名、邮箱、注册时间、套餐等级）。当需要用户的属性来做判断时调用。查询订单请用 list_orders。` |
| `执行 SQL` | `在只读副本上执行 SELECT 查询。仅支持 SELECT，其他语句会被拒绝。结果超过 100 行会被截断，需要更多请加 LIMIT 和 OFFSET 分页。` |

规律：

- **写触发条件**。"当用户问到 X 时调用"比"这个工具做 X"有效得多。现代模型对调工具越来越保守，触发条件能明显提高该调时的调用率。
- **写边界**。"不要用它做 Y，做 Y 请用 Z"——这是消除工具混淆最直接的办法。
- **写限制**。行数上限、支持的语句类型、需不需要分页。模型知道了才会正确应对。
- **工具名要具体**。`get_current_weather` 优于 `weather`；`search_code` 优于 `search`。

### 参数设计

| 原则 | 说明 |
| --- | --- |
| **少而明确** | 8 个参数的工具，模型基本填不对。拆成两个工具 |
| **枚举优于自由文本** | `unit: enum["celsius","fahrenheit"]` 让模型不可能填错 |
| **每个参数都要 `description`** | 尤其要给**格式示例**：`日期，格式 YYYY-MM-DD，例如 2026-08-31` |
| **`required` 只写真必需的** | 全标必需会逼模型编造 |
| **别设计需要模型计算的参数** | `offset = page * page_size` 这种让代码算，别让模型算 |
| **路径 / ID 类参数要说明来源** | "path 必须是 list_files 返回过的路径"能大幅降低幻觉路径 |

支持 `strict: true`（Anthropic 和 OpenAI 都有）的话开着——它保证 `input` 一定符合 schema，代价是 schema 必须满足 `additionalProperties: false` + 完整 `required`。

### 错误信息设计

**这一条被低估得最厉害。** 工具的错误返回是模型唯一的纠错线索。

```
❌  "Error"
❌  "Error: ENOENT"
❌  "执行失败，请重试"

✅  "文件不存在：src/util.ts
     当前目录下相似的文件有：src/utils.ts、src/util/index.ts
     提示：先用 list_files 确认路径。"

✅  "SQL 执行失败：表 `user` 不存在。
     可用的表：users、user_profiles、user_sessions。"

✅  "请求超时（30s）。这个查询可能扫描了过多数据，
     建议加上时间范围过滤后重试。"
```

**好的错误信息 = 发生了什么 + 现在有什么可选 + 下一步该怎么做。** 一个能自我纠错的 Agent，一半功劳在错误信息上。

::: tip 一个立竿见影的检查
把你的工具在失败路径上跑一遍，把返回的错误文本抄下来，问自己：

**"如果我只看到这段话，我知道下一步该干什么吗？"**

答不上来，模型也答不上来。它会重试同样的调用，然后卡在循环里烧钱。
:::

## 工具数量与上下文成本

工具定义**每一轮都要重发**，全部计入输入 token。20 个工具的 schema 轻松吃掉 5~10K token，而且是每轮都吃。

除了钱，还有效果问题：**工具太多，模型选错的概率上升**。功能相近的工具（`search` / `find` / `lookup`）尤其容易混。

| 工具数量 | 表现 |
| --- | --- |
| 3~8 个 | 基本没问题 |
| 10~20 个 | 需要认真写描述和边界，开始出现选错 |
| 20+ | 明显退化，尤其是小模型 |

应对手段：

- **合并同类项**。三个 `search_*` 合成一个带 `scope` 参数的。
- **按阶段裁剪**。规划阶段只给只读工具，执行阶段再放开写工具。
- **动态加载**。Anthropic 有 tool search：把工具标 `defer_loading: true`，只有搜索工具常驻，模型按需把 schema 加载进来。注意**至少要留一个非延迟工具**，否则报 400。
- **别在会话中途改工具列表**。工具定义在缓存前缀里，改一次[上下文缓存](/02-model-api/cost-control)全部失效。tool search 是"追加"而不是"替换"，正是为了保住缓存。

## 小模型的现实

**这是本地部署最容易踩的坑，说白了：很多本地模型的工具调用能力不够用。**

典型症状：

```
- 把工具调用写进正文文本，而不是发出结构化的调用块
- 参数名拼错，或者少填必填参数
- 该调工具的时候直接编一个答案
- 调用一次失败后，一模一样再调一次，无限循环
- 完全不会并行调用
- 工具超过 5 个就开始随机选
```

原因不难理解：工具调用需要**遵循 schema + 判断何时该调 + 理解返回结果 + 基于结果调整计划**，这是四种能力叠在一起。参数量小的模型能做到第一条已经不错了。

务实的做法：

| 策略 | 说明 |
| --- | --- |
| **选明确标注支持工具调用的模型** | 不是所有开源模型都做过这个方向的训练。选型见[开源模型选型](/01-local-llm/model-selection) |
| **工具数量砍到 3~5 个** | 本地模型对工具数量比云端敏感得多 |
| **`temperature` 设 0** | 工具调用要的是确定性 |
| **用[受约束解码](/03-prompting/structured-output)兜底** | 参数格式至少能保证合法 |
| **分层：本地跑执行，云端跑规划** | 见[模型路由与降级](/02-model-api/routing-fallback) |
| **降级成"工作流 + 单次调用"** | 承认它做不了 L3 自主 Agent，改用[确定性工作流](/00-foundations/workflow-vs-agent) |

::: warning 别用"能否跑通 demo"判断能力
拿一个 `get_weather` 玩具工具测通了，不代表它能在 30 轮的真实任务里稳定用对 8 个工具。

**测试要用真实工具集和真实任务长度。** 评估方法见[提示词评估与迭代](/03-prompting/eval)。
:::

## 和 MCP 的关系

一句话：**MCP 不改变工具调用协议，它解决的是"工具从哪来"。**

```
┌─────────────────────────────────────────────────────┐
│  模型 API 层（本章讲的）                              │
│  tools 定义 → tool_use → tool_result                 │
│  这一层是模型厂商定的，MCP 管不着                      │
└──────────────────────▲──────────────────────────────┘
                       │  Agent 运行时把 MCP 工具
                       │  翻译成模型 API 的 tools 格式
┌──────────────────────┴──────────────────────────────┐
│  MCP 层                                              │
│  统一的 Server 发现、工具列表、调用、鉴权、传输         │
│  一个 MCP Server 可以被任何支持 MCP 的客户端复用       │
└─────────────────────────────────────────────────────┘
```

没有 MCP 时，每个 Agent 都要自己写一遍"怎么连 GitHub""怎么读数据库"。有了 MCP，这些变成可复用的 Server，换个客户端就能用。

**但工具设计的功夫一点没省。** 描述怎么写、参数怎么设计、错误信息怎么返回——本章这些规矩在 MCP Server 里完全一样适用，而且更重要，因为一个 Server 会被很多人用。

完整内容见[模块 6 · MCP 与工具生态](/06-mcp/)，其中[什么该做成工具](/06-mcp/tools-vs-scripts)专门讲粒度取舍。

## 常见问题

### 模型死活不调用工具怎么办

按这个顺序排查：

1. **描述里有没有写触发条件**。"当用户问到 X 时调用"——这条最常见也最有效。
2. **工具名是不是太泛**。`search` 改成 `search_internal_docs`。
3. **是不是在系统提示词里说了"尽量自己回答"**之类的话，和工具指引打架。
4. **实在需要就强制**：`tool_choice` 设成 `any`（必须用某个工具）或指定具体工具。但强制是权宜之计，说明描述还没写好。

### 模型反复调用同一个失败的工具

先看错误信息写得够不够（见上文）。然后加两层护栏：

- **检测重复**：记录最近 N 次调用的 `(name, input)` 指纹，连续重复就中断，返回一条明确的"这个方法行不通，换一个"。
- **轮次上限**：任何自主循环都必须有。见 [Agent 到底是什么](/00-foundations/concepts-agent)里的护栏清单。

### 工具返回结果太长把上下文撑爆了

这是 Agent 最常见的死法，专门在[上下文工程](/03-prompting/context-engineering)里讲。一句话预告：**在返回给模型之前截断和摘要，而不是原样塞回去。**

## 接下来

- [上下文工程](/03-prompting/context-engineering) — 工具结果怎么处理，决定了 Agent 能跑多久
- [写给 Agent 的系统提示词](/03-prompting/agent-prompts) — 工具使用规范该怎么在提示词里表达
- [模块 6 · MCP 与工具生态](/06-mcp/) — 把工具做成可复用的 Server
- [提示注入防御](/09-production/prompt-injection) — 工具结果和用户输入在同一个信道里，这是攻击面
