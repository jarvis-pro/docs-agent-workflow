# 数据结构与表达式

> **最后实测**：2026-08-31 · **对应版本**：n8n `2.36.8`

n8n 里 90% 的报错最终都能归结成一句话：**你以为节点之间传的是一个对象，其实传的是一个数组**。这一章把数据结构和表达式语法一次说清。

## 节点之间传的是什么

n8n 节点的输入输出永远是**一个数组**，数组里每个元素叫一个 **item**。每个 item 是一个对象，必须有 `json` 键，可以有 `binary` 键。

```json
[
  {
    "json": {
      "apple": "beets",
      "carrot": { "dill": 1 }
    }
  }
]
```

带二进制数据的 item：

```json
[
  {
    "binary": {
      "apple-picture": {
        "data": "....",
        "mimeType": "image/png",
        "fileExtension": "png",
        "fileName": "example.png"
      }
    }
  }
]
```

| 键 | 说明 |
| --- | --- |
| `json` | 结构化数据，最常用。表达式里用 <code v-pre>$json</code> 访问 |
| `binary` | 文件/图片/音频。`data` 是 base64，其余是元信息。可以有多个"二进制属性"，`apple-picture` 就是属性名 |

**"一个 item" 和 "一条数据" 不是一回事。** HTTP Request 拉回一个 `{"results": [...100 条...]}`，n8n 收到的是**一个** item，里面的 `json.results` 是个 100 元素的数组。想把它变成 100 个 item（这样后续节点才会逐条处理），用 **Split Out** 节点，指定字段 `results`；反过来把多个 item 收成一个用 **Aggregate**。这一步不做，你会遇到"为什么循环只跑了一次"。

## 逐项处理：n8n 的核心机制

节点默认对**每个输入 item 各执行一次**：

```
输入 3 个 item                    Slack 节点              发出 3 条消息
┌──────────────┐              ┌───────────┐
│ {json:{...}} │─────────────▶│           │────▶ 消息 1
│ {json:{...}} │              │  Slack    │────▶ 消息 2
│ {json:{...}} │              │           │────▶ 消息 3
└──────────────┘              └───────────┘
```

这意味着：

- **不需要写循环**。想对 100 条数据各发一次请求？给 HTTP Request 节点喂 100 个 item 就行
- 表达式里的 <code v-pre>$json</code> 指的是**当前正在处理的那个 item**
- 想只跑一次，在节点 Settings 里开 **Execute Once**

需要显式控制批次（并发限流、分页）时才用 **Loop Over Items（Split in Batches）** 节点，见[实用配方集](/04-workflow/n8n-recipes)。

## 表达式：<code v-pre>{{ }}</code>

任何参数框都可以从固定值切成表达式模式，语法是双大括号包 JavaScript：

```javascript
{{ $json.email }}
{{ $json.firstName + ' ' + $json.lastName }}
{{ $json.items.length > 0 ? '有货' : '缺货' }}
{{ $now.minus(7, 'days').toISO() }}
```

<code v-pre>{{ }}</code> 里面是**表达式**不是语句：能写三元运算符，不能写 `if` 块和 `return`。逻辑复杂就上 [Code 节点](/04-workflow/n8n-code)。

查嵌套很深的 JSON 时别硬写一串 `?.`，用 JMESPath 可读得多：

```javascript
{{ $jmespath($json, "results[?score > `0.8`].id") }}
```

## 根级内置变量全表

这些是表达式里能直接用的顶层变量和函数：

| 变量 / 函数 | 说明 |
| --- | --- |
| <code v-pre>$json</code> | 当前 item 的 json，等价于 <code v-pre>$input.item.json</code> |
| <code v-pre>$binary</code> | 当前 item 的二进制数据 |
| <code v-pre>$('节点名')</code> | **按名字取另一个节点的数据**（见下） |
| <code v-pre>$input</code> | 本节点的输入。`.item` / `.all()` / `.first()` / `.last()` |
| <code v-pre>$itemIndex</code> | 当前 item 在输入数组里的下标 |
| <code v-pre>$runIndex</code> | 本节点第几次运行（循环里会递增，从 0 开始） |
| <code v-pre>$prevNode</code> | 上一个节点的信息（`.name` / `.outputIndex` / `.runIndex`） |
| <code v-pre>$parameter</code> | 当前节点自己的参数值 |
| <code v-pre>$nodeVersion</code> | 当前节点的 typeVersion |
| <code v-pre>$execution</code> | 本次执行信息（`.id` / `.mode` / `.resumeUrl` 等） |
| <code v-pre>$workflow</code> | 工作流信息（`.id` / `.name` / `.active`） |
| <code v-pre>$now</code> | 当前时间（Luxon DateTime） |
| <code v-pre>$today</code> | 今天零点（Luxon DateTime） |
| <code v-pre>$if(cond, a, b)</code> | 条件取值 |
| <code v-pre>$ifEmpty(v, fallback)</code> | 空值兜底 |
| <code v-pre>$min(...)</code> / <code v-pre>$max(...)</code> | 最小 / 最大 |
| <code v-pre>$jmespath(obj, expr)</code> | 用 JMESPath 查 JSON |
| <code v-pre>$fromAI(...)</code> | **让 AI 填这个参数**（见下） |
| <code v-pre>$vars</code> | 自定义变量。**Enterprise / Business 功能，社区版没有** |
| <code v-pre>$secrets</code> | 外部密钥，**仅凭据字段可用**，Enterprise 功能 |

仅在 HTTP Request 节点里可用：<code v-pre>$request</code>、<code v-pre>$response</code>、<code v-pre>$pageCount</code>（做分页时用，见[实用配方集](/04-workflow/n8n-recipes)）。

## 引用别的节点：`$('Node Name')`

::: danger `$node["名字"]` 是过期写法
老教程里满地都是 <code v-pre>$node["Webhook"].json["body"]</code> 这种写法。**当前官方表达式参考页里已经没有 `$node` 了**，取而代之的是函数式的 <code v-pre>$('Node Name')</code>。

对应关系：

```javascript
// 旧（老教程里的写法）
$node["Webhook"].json["body"]["email"]

// 新
$('Webhook').item.json.body.email
```

`$node` 目前多半还能跑，但它不在文档里意味着它不受保证。新写的工作流一律用 <code v-pre>$('Node Name')</code>。
:::

四种取法：

| 写法 | 拿到什么 |
| --- | --- |
| <code v-pre>$('节点名').item</code> | **与当前 item 关联的**那个 item（靠 item linking，见下） |
| <code v-pre>$('节点名').all()</code> | 该节点输出的全部 item（数组） |
| <code v-pre>$('节点名').first()</code> | 第一个 item |
| <code v-pre>$('节点名').last()</code> | 最后一个 item |

```javascript
{{ $('Webhook').item.json.body.userId }}
{{ $('HTTP Request').all().length }}
{{ $('Get Config').first().json.apiBase }}
```

**节点名字改了，表达式就断了。** <code v-pre>$('Fetch Orders')</code> 是**按显示名匹配**的。在画布上把节点重命名，所有引用它的表达式都会报错，而且 n8n 不会自动跟着改。改名之前先全局搜一遍——或者干脆定个规矩：**节点建好就不改名**。

## Item linking 与 `pairedItem`

<code v-pre>$('节点名').item</code> 之所以能知道"跟当前 item 对应的是哪一个"，靠的是每个 item 上的 **`pairedItem`** 属性——它记录了这个 item 是从上游哪个 item 变来的。

```
Webhook          HTTP Request        Set
item[0] ────────▶ item[0] ──────────▶ item[0]     pairedItem 一路指回去
item[1] ────────▶ item[1] ──────────▶ item[1]
```

大部分内置节点会自动维护它。断链发生在：

- **Code 节点**里你自己构造了新数组，没设 `pairedItem`
- 节点输入输出数量不一致（比如聚合、去重）

断链之后 <code v-pre>$('节点名').item</code> 会报 `Can't determine which item to use`。解法：

```javascript
// Code 节点里手动维护配对关系
return $input.all().map((item, i) => ({
  json: { ...item.json, tag: 'processed' },
  pairedItem: { item: i },
}));
```

实在配不上就改用 <code v-pre>$('节点名').all()[$itemIndex]</code> 或者 `.first()`，自己承担对应关系。

顺带一提：表达式助手 <code v-pre>$getPairedItem</code> 已废弃，**n8n 3.0 会删掉它**。老工作流里出现它就该换成 `pairedItem` 属性本身或 <code v-pre>$('节点名').item</code>。

## `$fromAI()`：让模型填参数

这是 AI Agent 场景专用的。把工具节点的某个参数写成 <code v-pre>$fromAI()</code>，参数值就由大模型在调用时决定：

```javascript
$fromAI('name')
$fromAI('age', 'The age of the person', 'number', 18)
$fromAI('isStudent', 'Is the person a student', 'boolean', false)
```

四个参数：`key`（模型看到的字段名）、`description`（可选，告诉模型这个字段是什么）、`type`（可选：`string` / `number` / `boolean` / `json`）、`defaultValue`（可选）。

**第二个参数的描述写得越具体，模型填得越准**——它本质上就是 function calling 的参数 schema。详见 [AI Agent 节点](/04-workflow/n8n-agent-node)。

## ⚠️ 子节点里的表达式陷阱

::: danger 子节点中，表达式总是解析为第一个 item
这是官方文档的原话，也是 AI 工作流里最阴的一个坑。

根节点（普通节点、AI Agent 等）里的 <code v-pre>{{ $json.x }}</code> 会**逐 item 迭代**；但**子节点**（Chat Model、Memory、Tool、Embeddings 这些挂在插槽上的）里的表达式**永远只取第一个 item**，不迭代。

后果：你给 Agent 喂 10 个 item，指望 Memory 子节点的 sessionId 表达式跟着变成 10 个不同的会话——**不会**，10 次全用第一个 item 的值，聊天记录全混在一个会话里。

**解法**：把工作流拆成子工作流，用 **Loop Over Items** 或 Execute Sub-workflow 的 "Run once for each item" 模式，让每个 item 走一次独立的 Agent 执行。见[子工作流与模块化](/04-workflow/n8n-subworkflow)。
:::

## 表达式引擎：legacy 还是 vm

自建实例可以换表达式的执行引擎：

| `N8N_EXPRESSION_ENGINE` | 说明 |
| --- | --- |
| `legacy` | **默认**。无隔离，直接在主进程里求值 |
| `vm` | 实验性。在沙箱化的 V8 isolate 里求值，安全性更好 |

用 `vm` 时可调的参数：

| 变量 | 默认 |
| --- | --- |
| `N8N_EXPRESSION_ENGINE_POOL_SIZE` | `1` |
| `N8N_EXPRESSION_ENGINE_MAX_CODE_CACHE_SIZE` | `1024` |
| `N8N_EXPRESSION_ENGINE_TIMEOUT` | `5000`（ms） |
| `N8N_EXPRESSION_ENGINE_MEMORY_LIMIT` | `128`（MiB） |
| `N8N_EXPRESSION_ENGINE_IDLE_TIMEOUT` | – |

多人共用的实例、或者会跑不受信任工作流的实例，值得试 `vm`。个人自建保持默认即可。

## 常见问题

::: details `Can't determine which item to use`
item linking 断了。用 <code v-pre>$('节点名').first()</code>、`.all()[$itemIndex]`，或在 Code 节点里补上 `pairedItem`。
:::

::: details 循环只跑了一次 / 只处理了第一条
上游给的是**一个** item，里面套着数组。加一个 **Split Out** 节点把数组摊开成多个 item。
:::

::: details 表达式里 `process.env` 拿不到值
`N8N_BLOCK_ENV_ACCESS_IN_NODE` 控制表达式和 Code 节点能不能读环境变量。**它的默认值官方文档自相矛盾**（破坏性变更页说 `true`，环境变量参考页说 `false`），详见 [n8n 部署](/04-workflow/n8n-install#节点)里的说明。

**显式设成 `true`，别依赖默认值。** 配置该放进凭据或 Data table，不要走环境变量。
:::

## 接下来

- [触发器全解](/04-workflow/n8n-triggers) — 数据从哪儿进来
- [Code 节点](/04-workflow/n8n-code) — 表达式不够用的时候
- [错误处理与重试](/04-workflow/n8n-error) — 数据结构不符预期时怎么优雅失败
