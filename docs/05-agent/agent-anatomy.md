# Agent 解剖：一个 Agent 循环到底怎么跑

> **最后实测**：2026-08-31 · **对应版本**：`anthropic` Python SDK `1.2.0` · Claude Messages API

一个 Agent 不是什么神秘的东西。它就是一个 `while` 循环：**问模型 → 模型说要调工具 → 你调 → 把结果塞回去 → 再问模型**，直到模型不再要求调工具为止。

这一章用六十行 Python 把这个循环写完整。读完你能自己写一个玩具 Agent——更重要的是，你以后看 LangGraph、CrewAI、OpenClaw、Claude Code 的时候，会知道它们在这个循环的哪个位置加了东西。

## 一张图

```
                    ┌──────────────────────────────┐
                    │  messages = [用户的第一条消息]  │
                    └──────────────┬───────────────┘
                                   │
        ┌──────────────────────────▼──────────────────────────┐
        │                                                     │
        │   ┌─────────────────────────────────────────────┐   │
        │   │  ① 调 API                                   │   │
        │   │     messages + tools + system → 模型         │   │
        │   └──────────────────┬──────────────────────────┘   │
        │                      │                              │
        │   ┌──────────────────▼──────────────────────────┐   │
        │   │  ② 看 stop_reason                           │   │
        │   └──┬──────────────────────────────┬───────────┘   │
        │      │ "end_turn"                   │ "tool_use"    │
        │      │                              │               │
        │      ▼                          ┌───▼────────────┐  │
        │   ┌──────┐                      │ ③ 追加 assistant│  │
        │   │ 退出 │                      │    消息（原样） │  │
        │   └──────┘                      └───┬────────────┘  │
        │                                     │               │
        │                                 ┌───▼────────────┐  │
        │                                 │ ④ 执行所有工具  │  │
        │                                 │    收集结果     │  │
        │                                 └───┬────────────┘  │
        │                                     │               │
        │                                 ┌───▼────────────┐  │
        │                                 │ ⑤ 追加 user 消息│  │
        │                                 │  （tool_result）│  │
        │                                 └───┬────────────┘  │
        │                                     │               │
        └─────────────────────────────────────┘  回到 ①       │
                                                              │
        护栏（每轮都查）：轮次上限 · 累计 token · 墙钟超时 ─────┘
```

**关键点只有一条**：`messages` 是一个**只增不减的数组**。你不"更新状态"，你只往后面追加。模型每次都看到完整的历史，所以它知道自己上一轮做了什么。

## 最小实现

下面的代码可以直接跑。装 SDK：

```bash
pip install anthropic
```

设置 key：

```bash
export ANTHROPIC_API_KEY=sk-ant-...
```

### 第一步：定义工具

工具定义是**给模型看的 JSON Schema**，不是你的函数签名。模型只能看到 `name`、`description`、`input_schema` 这三样东西——它靠这三样决定要不要调、传什么参数。

```python
TOOLS = [
    {
        "name": "read_file",
        "description": "读取一个文本文件的内容。只能读工作目录下的文件。",
        "input_schema": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "相对于工作目录的路径"},
            },
            "required": ["path"],
        },
    },
    {
        "name": "list_dir",
        "description": "列出一个目录下的文件名。",
        "input_schema": {
            "type": "object",
            "properties": {
                "path": {"type": "string", "description": "目录路径，默认当前目录"},
            },
            "required": [],
        },
    },
]
```

**description 是提示词，不是注释**

工具选错、参数传错，八成是 `description` 写得不够。把"什么时候该用它、什么时候不该用它"写进去，比调模型参数有用得多。详见[给 Agent 写提示词](/03-prompting/agent-prompts)。

### 第二步：工具执行器

模型只会告诉你"调 `read_file`，参数是 `{"path": "README.md"}`"。真正执行是你的事，安全边界也是你的事。

```python
import pathlib

WORKDIR = pathlib.Path("./workspace").resolve()


def execute_tool(name: str, args: dict) -> tuple[str, bool]:
    """返回 (结果文本, 是否出错)。"""
    try:
        if name == "read_file":
            target = (WORKDIR / args["path"]).resolve()
            # 关键：防止 ../../etc/passwd
            if not target.is_relative_to(WORKDIR):
                return "拒绝：路径超出工作目录", True
            return target.read_text(encoding="utf-8")[:20000], False

        if name == "list_dir":
            target = (WORKDIR / args.get("path", ".")).resolve()
            if not target.is_relative_to(WORKDIR):
                return "拒绝：路径超出工作目录", True
            return "\n".join(p.name for p in target.iterdir()), False

        return f"未知工具：{name}", True
    except Exception as exc:
        return f"{type(exc).__name__}: {exc}", True
```

::: danger 这个 `is_relative_to` 检查不是可选的
模型会犯错，也会被工具返回的内容注入。任何接受路径、命令、URL 的工具，**校验必须写在执行器里**，不能指望在 `description` 里叮嘱模型别越界。系统性的讨论见[沙箱与隔离](/09-production/sandbox)。
:::

### 第三步：主循环

```python
import anthropic

client = anthropic.Anthropic()

SYSTEM = """你是一个只读的代码助手。
用 list_dir 和 read_file 探索工作目录，回答用户问题。
不确定的时候先看目录，别猜文件名。"""


def run(user_input: str, max_turns: int = 12) -> str:
    messages = [{"role": "user", "content": user_input}]

    for turn in range(max_turns):
        response = client.messages.create(
            model="claude-opus-5",
            max_tokens=8000,
            system=SYSTEM,
            tools=TOOLS,
            messages=messages,
        )

        # ② 模型说完了，退出
        if response.stop_reason == "end_turn":
            return "".join(b.text for b in response.content if b.type == "text")

        # ③ 原样追加 assistant 消息（含 tool_use 块）
        messages.append({"role": "assistant", "content": response.content})

        # ④ 执行本轮所有工具调用
        results = []
        for block in response.content:
            if block.type != "tool_use":
                continue
            text, is_error = execute_tool(block.name, block.input)
            results.append({
                "type": "tool_result",
                "tool_use_id": block.id,      # 必须和 tool_use 的 id 对上
                "content": text,
                "is_error": is_error,
            })

        # ⑤ 所有结果打包成一条 user 消息
        messages.append({"role": "user", "content": results})

    raise RuntimeError(f"超过 {max_turns} 轮仍未收敛")
```

跑起来：

```python
print(run("这个项目的入口文件在哪，它做了什么？"))
```

就这些。**这已经是一个完整的 Agent 了**——它会自己决定先列目录还是先读文件，读完发现不对会再读别的，最后给你一段结论。

## 五个必须记住的细节

前面代码里有几处不是随便写的，写错了会静默出问题。

| 细节 | 写错的后果 |
| --- | --- |
| `messages.append({"role": "assistant", "content": response.content})` 传的是**原始 content 数组**，不是提取出的文本 | 模型看不到自己上一轮调了什么工具，会重复调用甚至陷入死循环 |
| `tool_use_id` 必须和 `tool_use` 块的 `id` 逐一对应 | API 直接报 400 |
| 一轮里的**所有** `tool_result` 放进**同一条** user 消息 | 拆成多条会让模型逐渐放弃并行调用，变慢变贵 |
| 工具出错时返回 `is_error: True` 而不是抛异常 | 抛异常等于整个 Agent 挂掉；返回错误文本模型能自己纠正重试 |
| 每一轮都要传完整的 `messages` | Messages API 是**无状态**的，服务端不记得你上一轮说了什么 |

::: warning 并行工具调用是默认开启的
一条 assistant 消息里可能有**多个** `tool_use` 块。上面的代码用 `for block in response.content` 遍历就是为了这个。如果你只取 `response.content[0]`，一旦模型同时调两个工具，第二个的结果永远不会回去，模型会一直等。
:::

## 终止条件

`stop_reason` 是循环的唯一出口判据。它的取值：

| `stop_reason` | 含义 | 你该做什么 |
| --- | --- | --- |
| `end_turn` | 模型说完了 | 退出循环，取文本 |
| `tool_use` | 模型要调工具 | 执行工具，继续循环 |
| `max_tokens` | 撞到 `max_tokens` 上限被截断 | 调大 `max_tokens`，或改用流式 |
| `stop_sequence` | 撞到自定义停止序列 | 按你自己的协议处理 |
| `pause_turn` | 服务端工具（如 web_search）跑到迭代上限 | 把 assistant 消息追加回去再请求一次，续跑 |
| `refusal` | 模型出于安全原因拒绝 | 读 `stop_details`，不要重试同样的请求 |

上面的最小实现只处理了 `end_turn` 和隐含的 `tool_use`。生产代码要显式分支：

```python
if response.stop_reason in ("end_turn", "stop_sequence"):
    return "".join(b.text for b in response.content if b.type == "text")
if response.stop_reason == "refusal":
    raise RuntimeError(f"模型拒绝：{response.stop_details}")
if response.stop_reason == "max_tokens":
    raise RuntimeError("输出被截断，调大 max_tokens")
```

::: warning 别把"没有 tool_use 块"当终止条件
`if not tool_use_blocks: break` 看起来等价，但它会把 `max_tokens` 截断和 `refusal` 当成"正常说完了"，然后你拿到一段半截话还以为任务成功了。**判 `stop_reason`，不判内容形状。**
:::

## 三道护栏

一个没有护栏的 Agent 循环，本质上是一个可以无限花你钱的 `while True`。三道护栏缺一不可。

### 轮次上限

最基础的一道。上面代码里的 `for turn in range(max_turns)` 就是。

`max_turns` 该设多少取决于任务：只读问答 8～12 轮够了；需要改文件跑测试的开发任务通常 30～60。**设一个上限比设对上限重要得多。**

::: danger 撞上限之后不能装作成功
撞到上限时返回"部分完成"是可以的，但**必须让调用方知道**。Claude Code 的 `--max-turns` 就是直接报错退出；它的子 Agent 撞 `maxTurns` 时会把输出标记为 partial。最糟的实现是静默返回半截结果，上游拿去做了下一步。
:::

### token / 成本上限

轮次上限防不住"每轮都塞 20 万 token 上下文"。累计统计：

```python
total_in = total_out = 0
# 循环内：
total_in += response.usage.input_tokens
total_out += response.usage.output_tokens
if total_in + total_out > TOKEN_BUDGET:
    raise RuntimeError(f"超出 token 预算：{total_in} in / {total_out} out")
```

`response.usage` 里还有 `cache_read_input_tokens` 和 `cache_creation_input_tokens`，做成本核算时要分开算——缓存读取大约是原价的十分之一。定价与省钱手段见[成本控制](/02-model-api/cost-control)。

### 墙钟超时

工具可能卡住（网络、子进程、锁）。给整个循环一个 deadline，给每个工具调用一个 `timeout`：

```python
import time

deadline = time.monotonic() + 300  # 5 分钟
# 循环内：
if time.monotonic() > deadline:
    raise TimeoutError("Agent 运行超时")
```

## 错误处理：分三层

| 层 | 例子 | 处理方式 |
| --- | --- | --- |
| **工具内部错误** | 文件不存在、命令返回非零、参数不合法 | **不要抛出**。返回 `is_error: True` + 一段说清原因的文本，让模型自己纠正 |
| **API 错误** | 429 限流、529 过载、连接超时 | SDK 默认重试 2 次（408/409/429/5xx）。真的重试完还失败就退出循环，别在循环里吞掉 |
| **协议错误** | `tool_use_id` 对不上、工具名不存在 | 这是你的 bug。工具名不存在要返回错误文本给模型（它偶尔会幻觉工具名），其余直接崩，别掩盖 |

第一层最容易做错。看这两种写法的差别：

```python
# 差：Agent 直接挂掉
return target.read_text()

# 好：模型看到 "FileNotFoundError: no such file: src/mian.py"
#     下一轮它会自己 list_dir 然后改成 src/main.py
try:
    return target.read_text(), False
except Exception as exc:
    return f"{type(exc).__name__}: {exc}", True
```

**把错误信息当成给模型的输入来写。** "读取失败" 没用；"FileNotFoundError: src/mian.py 不存在，同目录下有 main.py" 会让模型立刻改对。

## 上下文会涨，这是主要成本来源

每一轮循环，`messages` 都在变长，而且**每一轮都要把整个数组重新发一遍**。一个跑了 30 轮、读过十几个文件的 Agent，最后几轮的输入可能有二十万 token。

三种常规对策：

| 手段 | 做法 | 代价 |
| --- | --- | --- |
| **提示缓存** | 给稳定前缀（system、tools）打 `cache_control`，让重复部分走缓存价 | 几乎无代价，应该默认做 |
| **截断工具结果** | 上面代码里的 `[:20000]` 就是。大文件、长日志先截断再回传 | 模型可能丢掉关键信息，要在截断处标注"已截断" |
| **子 Agent** | 把"翻二十个文件找一个函数"丢给独立上下文的子循环，只把结论带回主循环 | 多一次模型调用；子 Agent 看不到主对话历史 |

子 Agent 是最有效的一种，也是 Claude Code 的 `Agent` 工具、OpenClaw 的 `subagents` 工具在做的事。展开见[多 Agent 协作模式](/05-agent/multi-agent)。

## 你刚才写的东西，各家框架叫什么

看懂了这个循环，市面上的框架就都是变体：

| 这一章的概念 | Claude Code | OpenClaw | LangGraph |
| --- | --- | --- | --- |
| 主循环 | 内置（agentic harness） | Gateway 里的 agent runner | 你自己连的 StateGraph |
| `messages` 数组 | session / 转录文件 | session | State 里的 `messages` 通道 |
| 工具定义 | 内置工具 + MCP + Skills | 内置工具 + Plugins | `@tool` 装饰的函数 |
| 执行前的准入判断 | 权限模式 + allow/deny 规则 | `tools.allow/deny` + exec 审批 | 你自己在节点里写 |
| 轮次上限 | `--max-turns` | 配置项 | recursion_limit |
| 上下文压缩 | 自动 compact | 自动摘要 | 你自己写节点 |

::: tip 什么时候不该自己写循环
自己写循环适合两种场景：**学习**，和**你的控制流真的特殊**（比如要在每轮之间插入人工审批队列、要把状态持久化到你自己的数据库）。

其他情况用现成的：Anthropic SDK 的 Tool Runner（`client.beta.messages.tool_runner`）帮你跑完这个循环，你只写工具函数；再往上是 Claude Code / Agent SDK，连内置工具、上下文压缩、权限系统都给你了。选型见 [Agent 开发框架](/05-agent/frameworks)。
:::

## 常见问题

::: details 模型不调工具，直接编了个答案
三个常见原因：① `description` 没说清什么时候该用；② system 提示里没有"不确定就用工具查，别猜"这类话；③ 工具太多（几十个以上），模型挑花眼。前两个改提示词，第三个考虑工具检索或拆成多个子 Agent。
:::

::: details 循环停不下来，同一个工具反复调
基本都是第 ③ 步写错了——`assistant` 消息没有原样追加回去，或者只追加了文本部分。模型看不见自己上一轮调过工具，自然会再调一次。检查 `messages[-2]["content"]` 里有没有 `tool_use` 块。
:::

::: details 报错 `tool_use ids were found without tool_result blocks`
一条 assistant 消息里有 N 个 `tool_use`，你只回了 M 个（M < N）。通常是因为遍历时 `break` 了，或者只处理了第一个块。每个 `tool_use` 都必须有对应的 `tool_result`，包括执行失败的那些。
:::

::: details 想加"执行前人工确认"，要改循环结构吗
不用。在 `execute_tool` 里加一道判断即可：需要确认的工具先返回"等待用户批准"这类文本，把决定权交回上层。真正的批准逻辑放在你的应用里，而不是循环里。Claude Code 的权限系统就是这个位置的一个完整实现，见[记忆与配置](/05-agent/claude-code-config)。
:::

## 接下来

- [Claude Code 当作 Agent 运行时](/05-agent/claude-code) — 别人已经写好的循环，功能齐全得多
- [OpenClaw 架构解析](/05-agent/openclaw-architecture) — 同一个循环，包装成常驻服务的样子
- [给 Agent 写提示词](/03-prompting/agent-prompts) — 循环写对了，效果好不好取决于提示词
- [Agent 开发框架](/05-agent/frameworks) — LangGraph / CrewAI 等在这个循环外面加了什么
