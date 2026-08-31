# ChatOps：用消息软件当遥控器

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8` · OpenClaw `2026.8.1`

**这一章决定了整套系统好不好用。**

前面几章讲的是机器怎么协作。这一章讲的是你怎么指挥它们——如果每次派活都要打开电脑、登录 n8n、手动触发工作流，那"董事长模式"就名不副实。

目标形态：**手机上打一句话，几分钟后收到结果。**

```
   你（在地铁上）                       编队
   ─────────────                      ────
   "查一下三台机器的磁盘还剩多少"
          │
          ▼
   ┌─────────────┐
   │  Telegram   │
   └──────┬──────┘
          │  Bot API
          ▼
   ┌─────────────────────────────┐
   │  n8n Telegram Trigger        │
   │    ↓ 鉴权（是你吗）           │
   │    ↓ 解析（要干什么）          │
   │    ↓ 派发（给谁）             │
   └──────┬──────────────────────┘
          │
     ┌────┴────┬─────────┐
     ▼         ▼         ▼
  gpu-01    gpu-02    mac-01
     │         │         │
     └────┬────┴─────────┘
          ▼
   ┌─────────────┐
   │  汇总 → 你   │   "✅ 3/3 · gpu-01 剩 240G / gpu-02 剩 12G ⚠️ / mac-01 剩 890G"
   └─────────────┘
```

## 为什么是 Telegram

| 渠道 | n8n 支持 | OpenClaw 支持 | 上手成本 | 结论 |
| --- | --- | --- | --- | --- |
| **Telegram** | ✅ 官方节点 | ✅ **内置**（不用装插件） | **最低**（一个 bot token） | **首选** |
| Slack | ✅ 官方节点 | ✅ 官方插件 | 中（要建 App、配 scope） | 团队已在用就用它 |
| Discord | ✅ 官方节点 | ✅ 官方插件 | 中 | 可以 |
| 飞书 | ✅ 官方节点 | ✅ **官方插件** | 中高 | **国内团队的最佳选择** |
| 微信 / 企业微信 | ❌ | ⚠️ **社区插件** | 高 | 稳定性和维护力度不在一个量级 |

**从 Telegram 开始，别一上来就啃微信。** 官方自己也是这么建议的：一个 bot token 就能跑通，不用装插件、不用审核、不用企业资质。等整套流程跑顺了，再考虑换渠道——**换渠道只影响入口那一个节点，后面的派发、队列、回收全都不用动**。

::: warning 国内网络访问 Telegram 需要额外处理
Telegram 的 Bot API 在国内直连不通。三条路：

1. **中枢放在能直连的位置**（海外 VPS，或者能出去的网络）
2. **给 n8n 配代理**——这条我没有从官方文档确认 n8n 的代理环境变量在 Telegram 节点上的具体行为，用之前自己验证
3. **换飞书**——官方插件，国内直连，`n8n` 也有官方节点

如果你在国内且中枢在国内，**直接从飞书开始**可能比先搭 Telegram 再迁移更省时间。本章的所有设计（鉴权、指令格式、确认流程）在飞书上完全适用，只是入口节点不同。
:::

## 走通 Telegram

### 一、建 bot

在 Telegram 里找 `@BotFather`，发 `/newbot`，按提示起名，拿到一个 token。**这个 token 就是完整的 bot 控制权**，存进 n8n 的 Telegram 凭据，别贴在任何别的地方。

拿到自己的 user id 和 chat id：先给 bot 发一条消息，然后在 n8n 里建一个 Telegram Trigger，点 "Listen for test event"，再发一条消息——收到的 JSON 里 `message.from.id` 是你的 user id，`message.chat.id` 是 chat id。

### 二、入口工作流

```
[Telegram Trigger]
   Trigger On: Message
   Options → Restrict to User IDs: 你的 user id      ← 第一层鉴权
      ↓
[IF] 二次校验：from.id 在白名单里吗                   ← 第二层鉴权
   ├─ 否 → [Telegram] "无权限" → [结束]（并记一条日志）
   └─ 是 ↓
[Switch] 指令路由
   ├─ /status  → [查询任务表] → [回复]
   ├─ /task    → [查详情]    → [回复]
   ├─ /stop    → [取消任务]  → [回复]
   ├─ /workers → [查注册表]  → [回复]
   └─ 其他文本 → [解析成任务] → [派发]
```

### 三、Telegram Trigger 的关键配置

| 参数 | 值 | 说明 |
| --- | --- | --- |
| **Trigger On** | `Message` | 默认的 `*` 会收到除 Chat Member、Message Reaction 之外的所有更新，噪音大 |
| **Options → Restrict to Chat IDs** | 你的 chat id | 逗号分隔多个 |
| **Options → Restrict to User IDs** | 你的 user id | 逗号分隔多个 |
| **Options → Download Images/Files** | 按需 | 要处理图片才开 |

另外几个可能用得上的触发事件：**Callback Query**（内联键盘按钮被点）、**Edited Message**（消息被编辑）、**Channel Post**（频道消息）。

## 权限控制：谁能发指令

::: danger 这是整套系统最脆弱的一环
你的 bot token 一旦泄露，或者你的 bot 被拉进一个群，**任何能给它发消息的人都能指挥你的编队**——改文件、跑命令、花钱。

**三层防线，一层都不能少：**

**第一层 · 触发器过滤。** Telegram Trigger 的 **Restrict to User IDs** / **Restrict to Chat IDs**。这一层在 n8n 内部就把不该来的事件丢掉了。

**第二层 · 工作流内二次校验。** 不要只依赖第一层：
- 配置可能被误改（UI 上一个逗号写错就放开了）
- 群里的其他人可能在允许的 chat id 里
- 转发的消息、机器人代发的消息，`from` 字段的语义不一定符合直觉

在工作流第一个 IF 节点里显式判断 `from.id`，**不匹配就拒绝并记日志**。这条日志很重要——它是你发现"有人在试探"的唯一途径。

**第三层 · 按指令分级。** 不是所有人（或所有场景）都该能做所有事：

| 级别 | 谁能用 | 例子 |
| --- | --- | --- |
| **只读** | 白名单内所有人 | `/status`、`/workers`、查日志 |
| **可执行** | 只有你 | 派发任务、重启服务 |
| **危险** | 只有你 **且要二次确认** | 删数据、部署、花钱、发对外消息 |

**别把"是白名单成员"当成"可以做任何事"。**
:::

补充三条实操建议：

| 建议 | 理由 |
| --- | --- |
| **私聊，不进群** | 群成员会变，管理员能加人。一对一私聊的攻击面最小 |
| **bot 关掉加群能力** | BotFather 里设 `/setjoingroups` 为 Disable |
| **定期看拒绝日志** | 有人试探是重要信号 |

## 指令格式设计

### 两种风格，都要有

| | 命令式 | 自然语言 |
| --- | --- | --- |
| **样子** | `/status`、`/task B-42`、`/run gpu-01 检查磁盘` | "看看三台机器磁盘还剩多少" |
| **解析** | 字符串分割，零成本 | 要过一次 LLM |
| **确定性** | 完全确定 | 有歧义风险 |
| **适合** | **高频、危险、要精确的操作** | **描述任务** |

**推荐的分工非常明确：**

- **以 `/` 开头 → 命令式**，直接字符串解析，不过 LLM。`/status`、`/workers`、`/stop T-xxx` 这类操作必须是确定的，让模型去理解"停止任务"纯属引入风险
- **不以 `/` 开头 → 当成任务描述**，过一次解析

::: tip 解析自然语言用 Information Extractor，不要用 Agent 节点
这一步要干的事是"把一句话变成几个结构化字段"，**不是"想办法完成它"**。

用 **Information Extractor** 根节点（见[实用配方集](/04-workflow/n8n-recipes)）：给它一个字段 schema，它按 schema 输出。比让 Agent 自由发挥**快、便宜、稳定得多**，而且不会在中枢上跑出一个能调工具的循环——这正是[指挥中枢设计](/08-fleet/command-center)里"中枢不跑 Agent"那条的具体落实。

要抽的字段：

| 字段 | 例子 |
| --- | --- |
| `intent` | `dispatch` / `query` / `cancel` |
| `targets` | `["gpu-01","gpu-02"]` 或 `["all"]` |
| `needs` | `["gpu"]` |
| `danger` | `true` / `false` — **是否涉及写操作、删除、外发、花钱** |
| `task_prompt` | 给 worker 的完整指令 |
:::

### 一份可用的命令表

| 命令 | 作用 | 级别 |
| --- | --- | --- |
| `/status` | 当前在跑的任务概览 | 只读 |
| `/workers` | 各机器状态与负载 | 只读 |
| `/task <id>` | 某个任务的详情 | 只读 |
| `/log <id>` | 某个任务的完整输出 | 只读 |
| `/run <worker> <指令>` | 指定机器执行 | 可执行 |
| `/stop <id>` | 取消一个任务 | 可执行 |
| `/off <worker>` | 把某台机器摘出去（改 `enabled`） | 可执行 |
| `/on <worker>` | 加回来 | 可执行 |
| `/help` | 命令列表 | 只读 |

`/off` 和 `/on` 是运维时用得最多的——某台机器要重启、要装驱动、行为异常时，一条消息就能把它摘出调度。

## 交互式确认

危险操作必须有一道人工闸门。n8n 的 Telegram 节点自带这个能力。

### Send and Wait for Response

**Message** 资源下的 **Send and Wait for Response** 操作：发一条消息，然后**暂停工作流执行，直到用户确认**。

| 参数 | 说明 |
| --- | --- |
| **Message** | 要发的确认文案 |
| **Response Type** | `Approval`（批准/拒绝按钮）/ `Free Text`（表单填文本）/ `Custom Form`（自定义表单） |

选 `Approval` 之后的附加字段：

| 字段 | 说明 |
| --- | --- |
| **Type of Approval** | 只给"批准"一个按钮，还是"批准 + 拒绝"两个 |
| **Button Label** | 按钮文案，默认 `✅ Approve` / `❌ Decline` |
| **Limit Wait Time** | **超时自动继续**，可以是间隔也可以是绝对时间。**必设** |
| **Approve Within Chat** | 在聊天里直接点按钮（而不是跳浏览器） |

### Approve Within Chat 的要求和好处

开了 **Approve Within Chat**，用户在消息上一点就完成审批，不用跳浏览器。

::: warning 它要求 n8n 能从公网 HTTPS 访问，且端口是 443 / 80 / 88 / 8443
这是 Telegram webhook 支持的端口范围。不满足的话，节点会**回退到发链接按钮**——功能还在，只是体验差一点。

这也是[组网](/08-fleet/networking)那一章推荐用 Cloudflare Tunnel 给中枢一个公网 HTTPS 入口的实际用途之一。

另一个约束：**Telegram 一个 bot 只允许一个 webhook**。如果你同时用了 Telegram Trigger 和 Approve Within Chat（同一个 bot），n8n 会自动共享这个 webhook，不需要第二个 bot。但**如果 Trigger 的工作流是在这个特性可用之前激活的，需要重新激活一次**，否则按钮点击到不了 n8n。
:::

开了之后多出来的字段，每一个都值得用：

| 字段 | 为什么重要 |
| --- | --- |
| **Restrict Who Can Approve** | **允许审批的 Telegram user ID 列表，逗号分隔。留空 = 任何看得到这条消息的人都能批准** |
| **Unauthorized Reply** | 未授权者点击时看到的弹窗文案 |
| **After Decision** | 决策之后消息怎么变：`Show Outcome and Remove Buttons`（显示结果并移除按钮，**推荐**）/ `Remove Buttons Only` / `Keep Message Unchanged` |

节点的输出里包含**响应者的 Telegram user ID、用户名和姓名**——这是审计日志里最该记的一条。

### 确认流程长什么样

```
[解析结果]  danger = true
      ↓
[Telegram: Send and Wait for Response]
   Response Type: Approval
   Type of Approval: 批准 + 拒绝
   Limit Wait Time: 10 分钟
   Approve Within Chat: 开
   Restrict Who Can Approve: 你的 user id
   After Decision: Show Outcome and Remove Buttons
   Message:
      ⚠️ 危险操作确认
      任务：清理 gpu-02 上 /data/tmp 下 7 天前的文件
      目标：gpu-02
      预计影响：约 340 个文件，12 GB
      确认执行？
      ↓
[IF] 批准了吗
   ├─ 是 → [派发] → [记审计日志：谁在什么时候批准了什么]
   └─ 否 → [Telegram] "已取消" → [记日志]
```

::: danger 确认文案必须说清楚"会发生什么"，不能只说"要执行 X 吗"
用户在地铁上瞥一眼就点批准——这是常态，不是例外。所以**文案要把后果写在最显眼的地方**：

❌ `确认执行清理任务？` — 清理什么？删多少？能不能恢复？
✅ `将删除 gpu-02 上 /data/tmp 下 7 天前的 340 个文件（12 GB），不可恢复。确认？`

三条硬规则：
1. **具体到数量和路径**，不用"一些""相关的"这类词
2. **不可逆的操作必须写"不可恢复"**
3. **超时默认是"拒绝"，不是"批准"**。`Limit Wait Time` 到点之后的分支要走取消，别走执行

第三条最容易配错。想想凌晨三点你在睡觉，一个自动触发的危险操作发来确认，十分钟没人点——它应该什么都不做。
:::

## 富文本回报

### 三个硬限制

| 限制 | 值 | 后果 |
| --- | --- | --- |
| **单条消息长度** | **4096 字符**（entities 解析后） | 超了直接报错，不是截断 |
| **发送速率** | **30 条/秒** | 超了被限流 |
| **Append n8n Attribution** | **默认开着** | 每条消息尾巴上挂一句 `This message was sent automatically with n8n` |

三条都要在部署时处理掉：

**1. 长内容分片或存起来。** 结果超过 4096 就别硬发——发摘要 + 一条 `/log <id>` 提示，让用户按需取。真要发全文，按 3500 字符切片循环发（留余量给格式字符）。

**2. 关掉 attribution。** Send Message 的 **Additional Fields** 里把 **Append n8n Attribution** 关掉。它默认开着，会在你每一条汇报后面加一行英文噪音。

**3. 30 条/秒是编队的现实约束。** 扇出到 20 台机器、每台回报时发一条消息，就会撞上。**正确做法是汇总后发一条**，这也正是[结果回收与汇总](/08-fleet/report-back)里"最后一条回调负责汇总"那个模式的价值。

### 格式化

**Parse Mode** 在 Additional Fields 里，三个选项：**HTML**（默认）、**Markdown (Legacy)**、**MarkdownV2**。

**建议用 HTML。** 理由：MarkdownV2 要求转义一大堆字符（`_ * [ ] ( ) ~ \` > # + - = | { } . !`），Agent 生成的结果里几乎必然带其中之一，一个没转义整条消息就发不出去。HTML 只需要处理 `<`、`>`、`&` 三个。

转义函数：

```javascript
const esc = s => String(s || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');
```

**Agent 返回的文本一律要过这个函数。** 不然一段包含 `<script>` 或者 `a < b` 的结果就会让消息发送失败——而且失败的表现是"消息没到"，你会以为是网络问题。

### 其他有用的 Additional Fields

| 字段 | 用途 |
| --- | --- |
| **Disable Notification** | 静默发送。**夜间的例行汇报开这个** |
| **Disable WebPage Preview** | 关掉链接预览。结果里带 URL 时必开，否则每条消息后面挂一大块预览卡片 |
| **Reply To Message ID** | 回复到原消息。**多任务并行时特别有用**——用户能看出这条汇报对应哪条指令 |

### 让"在跑"这件事可见

**Send Chat Action** 操作能显示"正在输入…"状态，但**这个状态只维持 5 秒或更短**。所以它不适合表示"任务在跑"，只适合"我收到了，马上回你"。

长任务的进度表达用消息本身：先发"已接单"，中途发心跳，最后发结果。见[结果回收与汇总 · 长任务的进度回报](/08-fleet/report-back)。

## 另一条路：OpenClaw 直接接渠道

n8n 不是唯一的入口。**OpenClaw 的 Gateway 自己就持有消息渠道连接**——Telegram 是内置的，配个 bot token 就能直接对话。

```
   方案 A：n8n 当入口（本章主线）        方案 B：OpenClaw 直接接
   ────────────────────────           ──────────────────────
   你 ──▶ Telegram                    你 ──▶ Telegram
            ↓                                  ↓
        [n8n 工作流]                     [OpenClaw Gateway]
         鉴权/解析/路由                        ↓
            ↓                             Agent 循环
     ┌──────┼──────┐                          ↓
     ▼      ▼      ▼                        回复你
   worker worker worker
            ↓
        汇总回报
```

| | 方案 A（n8n 入口） | 方案 B（OpenClaw 直接接） |
| --- | --- | --- |
| **搭建速度** | 慢（要搭工作流） | **快（配个 token 就能聊）** |
| **多机编排** | ✅ 天然支持 | ❌ 单个 Gateway 只指挥自己 |
| **鉴权粒度** | 细（可按指令分级） | 粗（渠道白名单，**没有 per-user 的工具权限**） |
| **危险操作确认** | ✅ Send and Wait for Response | 靠 `exec.mode: "ask"` 的审批 |
| **任务状态可查** | ✅ 有任务表 | ❌ 只有会话历史 |
| **中间可插逻辑** | ✅ 定时、去重、限流、审计 | ❌ |
| **对话体验** | 一问一答，上下文靠你自己管 | **✅ Gateway 管 session，天然连贯** |

**结论：两个都要，但用在不同地方。**

- **单机、探索性、对话式的使用 → 方案 B。** 直接跟你那台主力机器上的 OpenClaw 聊天，问东问西、让它顺手改点东西。体验比走 n8n 好得多
- **多机编排、要追踪状态、要审计、要定时 → 方案 A。** 这是本模块的主线

::: details 能不能同时用
能，而且推荐。

一个 Telegram bot 给 n8n（编队指挥），**另一个** bot 直连你主力机器的 OpenClaw（日常对话）。两个 bot 各自独立，互不干扰。

**注意别让同一个 bot token 同时被 n8n 和 OpenClaw 使用**——Telegram 的 long polling 和 webhook 是互斥的，两个进程抢同一个 bot 会出现消息随机丢失、时有时无，而且非常难查。这是这个组合里最容易踩的坑。
:::

## 常见问题

::: details Telegram Trigger 收不到消息
按顺序查：

1. **工作流激活了吗**。Telegram Trigger 的 Test URL 只在监听测试时有效
2. **`Restrict to User IDs` 填对了吗**。填的应该是**数字 ID**，不是 `@username`
3. **bot 有没有被别的进程占用**。同一个 token 被 OpenClaw 或另一个 n8n 实例同时用，消息会被抢走
4. **bot 的隐私模式**。bot 在群里默认只能看到 `/command` 形式的消息和 @它的消息。BotFather 里 `/setprivacy` 可以改——**但更好的做法是私聊**
:::

::: details 消息发不出去，报 "can't parse entities"
Parse Mode 的转义问题。Agent 返回的文本里有 Markdown/HTML 特殊字符。

修法：改用 HTML parse mode + 上面那个 `esc()` 函数。或者干脆**不设 Parse Mode**（纯文本），代价是没有格式。

**排查技巧**：把出错那条消息的原文打出来看，问题字符通常一眼可见。
:::

::: details 想在群里用，但担心其他人乱发指令
三层都要配：

1. Telegram Trigger 的 **Restrict to User IDs**（不只是 Chat IDs）
2. 工作流内二次校验 `from.id`
3. 危险操作的 **Restrict Who Can Approve**

即便如此，**群成员能看到所有汇报内容**——如果结果里可能包含敏感信息（日志、路径、内部数据），别在群里用。

正确的做法是：**指令和汇报走私聊，只把"某某任务完成了"这种无内容的通知发到群里。**
:::

::: details 想加一个"审批人不在时的兜底"
`Limit Wait Time` 到点之后走取消分支，然后发一条"任务因超时未获批准已取消"的通知。

**不要设计成"超时自动批准"。** 任何"没人反对就等于同意"的机制，在一个能删数据、能花钱的系统里都是灾难的开始。
:::

## 接下来

- [定时与事件驱动](/08-fleet/scheduling) — 不用你发消息也能触发的那些场景
- [Worker 标准化](/08-fleet/worker-image) — 让加机器变成十分钟的事
- [完整案例走通](/08-fleet/case-study) — 本章的配置在一个完整工作流里
- [模块 9 · 提示注入防御](/09-production/prompt-injection) — 你发的指令会变成 Agent 的 prompt
