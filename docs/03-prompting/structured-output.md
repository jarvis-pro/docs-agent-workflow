# 结构化输出

> **最后更新**：2026-08-31

聊天时模型输出什么都行，人能看懂就行。**自动化流程不行**——下一个节点要的是能 `JSON.parse()` 的东西。这一章讲怎么从"祈祷它输出合法 JSON"升级到"它不可能输出非法 JSON"。

## 为什么这是地基

一条典型的 n8n 工作流：

```
邮件触发 → [LLM 抽取字段] → [判断 priority] → [写数据库] → [发通知]
                  ▲
            这里吐出一个被代码围栏包住的 JSON，
            或者在 JSON 前面加了一句"好的，以下是结果："
            → 后面全线崩溃
```

失败率不高，可能 2%。但**一天跑 500 次就是 10 次失败**，而且失败时间随机、报错信息看不出根因（后面节点报的是"undefined 不是对象"）。

结构化输出把这个问题从"概率问题"变成"不可能发生"。

## 三个层次

| 层次 | 做法 | 可靠性 | 适用 |
| --- | --- | --- | --- |
| **L0 祈祷** | 提示词里写"请输出 JSON" | 90%~99%，且随输入变化 | 玩具 |
| **L1 约束提示 + 校验重试** | 给 schema 描述 + 程序侧校验 + 失败重试 | 99%+ | 模型不支持受约束解码时 |
| **L2 受约束解码** | API 层强制，解码时就不允许生成非法 token | **格式上 100%** | **默认选这个** |

L2 的原理值得理解一下：模型每一步输出的是**下一个 token 的概率分布**（[LLM 必备概念](/00-foundations/concepts-llm)讲过）。受约束解码在采样前把"会导致结构非法"的 token 的概率直接**置零**。

```
正常解码：  分布 ──────────────→ 采样 → token
受约束解码：分布 → 按语法屏蔽非法 token → 重新归一化 → 采样 → token
                        ▲
              这一步保证了结构永远合法
```

::: warning 受约束解码保证结构，不保证内容
它能保证 `{"age": <数字>}`，保证不了那个数字是对的。**幻觉不会因为加了 schema 就消失**，只是变成了格式正确的幻觉。

内容正确性靠给真实资料（[RAG](/07-rag-memory/rag-basics)）和业务侧校验，不靠 schema。
:::

## JSON Schema：通用语言

各家 API 的字段名不同，但**约束都用 JSON Schema 表达**。学一次到处用。

```json
{
  "type": "object",
  "properties": {
    "sentiment": {
      "type": "string",
      "enum": ["positive", "neutral", "negative"],
      "description": "整体情绪倾向"
    },
    "issues": {
      "type": "array",
      "items": { "type": "string" },
      "description": "用户提到的具体问题，逐条列出；没有则为空数组"
    },
    "needs_human": {
      "type": "boolean",
      "description": "是否需要人工介入"
    }
  },
  "required": ["sentiment", "issues", "needs_human"],
  "additionalProperties": false
}
```

`description` 不是注释——**模型会读它**。它同时是约束和提示词，写清楚很值。

## 各家的做法

下面的字段名基于 2026-08 的官方文档。**这块的 API 形状历史上改过好几次**（比如 Anthropic 的 `output_format` 已被 `output_config.format` 取代；OpenAI 的 Responses API 和 Chat Completions API 字段名互不相同）。**写代码前去官方文档确认当前版本。**

| 厂商 | 字段 | 关键点 |
| --- | --- | --- |
| **Anthropic** | `output_config.format` | 旧的 `output_format` 已废弃。SDK 有 `messages.parse()` 自动校验 |
| **OpenAI Chat Completions** | `response_format.json_schema` | 内含 `{name, schema, strict}` |
| **OpenAI Responses API** | `text.format` | 扁平：`{type, name, schema, strict}` |
| **Gemini** | `generationConfig.responseSchema` + `responseMimeType` | schema 是 OpenAPI 3.0 子集，不是标准 JSON Schema |
| **Ollama** | `format` | 直接放 JSON Schema 对象，或字符串 `"json"` |
| **llama.cpp server** | `json_schema` 或 `grammar` | 底层是 GBNF |

### Anthropic

```json5
{
  "model": "claude-opus-5",
  "max_tokens": 4096,
  "output_config": {
    "format": { /* 这里放 JSON Schema */ }
  },
  "messages": [{ "role": "user", "content": "..." }]
}
```

Schema 限制（最容易踩的一条）：

- **必须** `additionalProperties: false`
- **不支持**递归 schema
- **不支持**数值约束（`minimum` / `maximum` / `multipleOf`）
- **不支持**字符串长度约束（`minLength` / `maxLength`）
- 支持 `enum`、`const`、`anyOf`、`allOf`、`$ref`

Python / TypeScript SDK 会自动把不支持的约束从发出去的 schema 里剥掉，然后在客户端补校验。**手写 HTTP 请求没有这层兜底，得自己处理。**

另外两件事：新 schema 第一次使用有一次性编译开销（之后走 24 小时缓存）；和 citations 功能不兼容，同时用会返回 400。

### OpenAI

Chat Completions：

```json5
{
  "response_format": {
    "type": "json_schema",
    "json_schema": {
      "name": "feedback_analysis",
      "schema": { /* JSON Schema */ },
      "strict": true
    }
  }
}
```

Responses API 换了个形状：外层键是 `text.format`，里面的 `{type, name, schema, strict}` 直接扁平展开，**没有内层的 `json_schema` 包裹**。同一家两套 API 字段名不同，迁移时最容易在这里翻车。

`strict: true` 下的硬性要求：`additionalProperties: false`，且**所有字段都必须列进 `required`**。想表达"可选字段"，用类型联合把 `null` 加进去：

```json
{ "note": { "type": ["string", "null"] } }
```

安全拒答时不走 schema，而是返回一个 `refusal` 字段——**程序里要单独判断这个分支**，否则会被当成解析失败然后无谓重试。

**JSON mode 不等于结构化输出。** OpenAI 的老参数 `response_format: {"type": "json_object"}`（俗称 JSON mode）只保证**是合法 JSON**，不保证符合你的 schema：字段可能缺、可能多、类型可能不对。有 `json_schema` 就别用它。

### Gemini

在 `generationConfig` 里设两个字段：`responseMimeType: "application/json"` 和 `responseSchema`。

注意它的 schema 方言是 **OpenAPI 3.0 的子集**，不是标准 JSON Schema——常见 schema 一般能直接用，复杂的要改。新版本另外提供了 `responseJsonSchema` 参数走标准 JSON Schema。

::: warning 未核实
`responseJsonSchema` 与 `responseSchema` 的具体差异、以及哪些模型版本支持前者，我没有逐条从官方文档确认。用之前请查 Gemini API 官方文档。
:::

## 本地模型怎么办

好消息：**本地模型的结构化输出反而是最彻底的**，因为你控制解码器本身。

### Ollama

`format` 字段直接吃 JSON Schema：

```json5
{
  "model": "gpt-oss",
  "stream": false,
  "messages": [{ "role": "user", "content": "介绍一下加拿大" }],
  "format": {
    "type": "object",
    "properties": {
      "name": { "type": "string" },
      "capital": { "type": "string" },
      "languages": { "type": "array", "items": { "type": "string" } }
    },
    "required": ["name", "capital", "languages"]
  }
}
```

Python 侧别手写这段 schema，用 Pydantic 生成：`format=Country.model_json_schema()`；JS 侧用 zod 加 `z.toJSONSchema(Country)`。同一份定义既约束模型又做本地校验。

`format` 传字符串 `"json"` 也行，但那只是"合法 JSON"，等价于 JSON mode，别用。

### llama.cpp：GBNF

llama.cpp 用 **GBNF**（GGML BNF）表达约束——比 JSON Schema 更底层也更强，能约束任意文法，不限于 JSON。把输出约束成一个固定形状：

```text
root  ::= "{" ws "\"level\":" ws level "," ws "\"count\":" ws int ws "}"
level ::= "\"low\"" | "\"medium\"" | "\"high\""
int   ::= [0-9]+
ws    ::= [ \t\n]*
```

语法要点：`root` 是入口规则，它定义整个输出必须匹配什么；`|` 是选择；`*` `+` `?` 和 `{m}` `{m,}` `{m,n}` 是重复；`[a-z]` 是字符范围；规则名用小写加连字符。

命令行用法：

```bash
llama-cli -m model.gguf --grammar-file schema.gbnf -p "分类这条日志"
```

`llama-server` 的请求体里可以直接带 `grammar` 字段，也可以带 `json_schema` 字段让服务端自己转换。仓库里的 `examples/json_schema_to_grammar.py` 能离线把 JSON Schema 转成 GBNF。

**JSON 够用就别碰 GBNF。** 它真正的价值在**非 JSON 的结构**：强制输出一段合法 SQL、一条符合特定格式的命令行、一个受控词表里的词。这些 JSON Schema 表达不了。

### outlines

`outlines` 是跨后端的受约束生成库，把 Pydantic 模型 / JSON Schema / 正则 / 上下文无关文法统一成"输出类型"。

```bash
pip install outlines
```

```python
import outlines
from pydantic import BaseModel

class Review(BaseModel):
    rating: int
    pros: list[str]
    summary: str

model = outlines.from_transformers(hf_model, hf_tokenizer)
raw = model(prompt, Review, max_new_tokens=200)
review = Review.model_validate_json(raw)
```

支持的后端覆盖 transformers、llama.cpp、vLLM、Ollama，以及 OpenAI / Gemini 这类 API。除了 JSON，还能约束成 `int`、`Literal["Yes", "No"]`、正则、CFG——**分类任务用 `Literal` 是很爽的写法**，模型不可能输出词表外的东西。

::: warning 未核实
vLLM / SGLang 自身也内建受约束解码（历史上出现过 `guided_json`、OpenAI 兼容的 `response_format`、以及新版的结构化输出配置块，底层引擎可选 XGrammar / llguidance 等）。**具体参数名我没有逐条核实，各版本改过**，请查对应版本的官方文档。模块 1 的 [vLLM / SGLang](/01-local-llm/vllm-sglang) 会展开。
:::

## Schema 设计：几条实践规矩

| 规矩 | 原因 |
| --- | --- |
| **能用 `enum` 就别用自由字符串** | 分类结果用 enum，下游不用做归一化，模型也不会发明新类别 |
| **扁平优于深嵌套** | 三层以上嵌套明显掉准确率，也更容易撞上各家的 schema 限制 |
| **字段名要有语义** | `has_urgent_issue` 比 `flag2` 好。字段名本身就是给模型的提示 |
| **每个字段写 `description`** | 模型会读。这是投入产出比最高的一条 |
| **数组元素定义清楚 `items`** | 不定义的话元素类型随机 |
| **数量约束写进 `description`** | 多数厂商不支持 `minItems` / `maxItems`，写进描述再程序侧校验 |
| **别让模型算数** | 不要设计 `total` 这种要求和的字段，让程序算 |
| **可选字段用 `["string", "null"]`** | 比"不放进 required"兼容性好，OpenAI strict 模式下更是唯一选择 |

**一个反直觉的技巧：需要模型做判断时，先让它输出依据，再输出结论。**

字段顺序在 JSON 里是有意义的——模型顺序生成，先写的内容会成为后写内容的上下文。

```json5
{
  "evidence": "用户提到「三次都失败了」和「等了两周」",  // 先
  "sentiment": "negative",                          // 后
  "needs_human": true
}
```

把 `sentiment` 放第一个字段，等于让它先拍脑袋再补理由。

## 校验与重试

即使用了受约束解码，**程序侧仍然要校验**。原因：

- 格式合法不代表业务合法（`age: -5` 是合法 JSON）
- `max_tokens` 截断会产生半截输出，多数实现下这就是非法 JSON
- 安全拒答走的是另一条分支
- 不支持受约束解码的模型你还是得兜底

Python 用 Pydantic，TypeScript 用 zod：

```python
from pydantic import BaseModel, Field, field_validator

class Triage(BaseModel):
    priority: int = Field(ge=1, le=5)
    reason: str = Field(min_length=10)
    assignee: str

    @field_validator("assignee")
    @classmethod
    def must_be_known(cls, v: str) -> str:
        if v not in KNOWN_ASSIGNEES:
            raise ValueError(f"未知的处理人：{v}")
        return v
```

```typescript
import { z } from "zod";

const Triage = z.object({
  priority: z.number().int().min(1).max(5),
  reason: z.string().min(10),
  assignee: z.enum(KNOWN_ASSIGNEES),
});
```

这两个库还能**反向生成 JSON Schema**（`model_json_schema()` / `z.toJSONSchema()`），所以 schema 只需要在代码里定义一次，API 请求和本地校验共用同一份。**别手抄两份，一定会不同步。**

### 重试循环

```
     ┌────────────────────────────────────────┐
     │                                        │
     ▼                                        │
 调用模型 ──→ 解析 JSON ──失败──→ 把错误原文    │
                 │                拼进消息 ────┘
               成功                    │
                 ▼                  重试 ≤ 2 次
            schema 校验 ──失败─────────┘
                 │                     │
               通过                  超次数
                 ▼                     ▼
              交给下游            走人工 / 降级分支
```

关键细节：**把校验错误原文喂回去**，别只说"格式不对重来"。

```text
上一次输出未通过校验：
- priority: 输入 8，超出允许范围 1~5
- assignee: "老王" 不在允许列表中，可选值为 ["zhang", "li", "wang"]

请修正后重新输出，只输出 JSON。
```

模型改一个**具体**错误的成功率，远高于让它重猜一遍。

::: danger 重试必须有上限
无上限重试 + 模型稳定输出同一个错误 = 无限循环烧钱。**2 次足够**，还不行说明 schema 或提示词本身有问题，走人工分支。

这和 Agent 的轮次上限是同一类护栏，见[成本监控](/09-production/cost)。
:::

## 常见问题

### 输出被代码围栏包起来了怎么办

说明你还在 L0/L1 层，上受约束解码是根治。临时兜底：剥掉围栏，再从第一个 `{` 截到最后一个 `}`。但这只是创可贴——嵌套 JSON 和字符串里含 `}` 的情况都会翻车。

### 结构化输出会不会让模型变笨

会有影响，尤其在需要推理的任务上——约束限制了它"先想再说"的空间。两个缓解办法：schema 里留一个 `reasoning` 字段放在最前面（见上文的字段顺序技巧）；或者拆成两次调用，第一次自由推理，第二次把推理结果格式化成 JSON（这一次用便宜的小模型就行）。

### n8n 里怎么做

n8n 的 AI 节点体系提供了结构化输出解析器类的节点，可以挂 JSON Schema。具体节点名和配置字段以 `docs.n8n.io` 为准，模块 4 的 [AI 节点体系](/04-workflow/n8n-ai-nodes)会写实测过的版本。

## 接下来

- [工具调用原理](/03-prompting/tool-calling) — 工具调用本质就是结构化输出的一个特例，理解了这章那章会很快
- [上下文工程](/03-prompting/context-engineering) — 结构化不只用在输出，工具返回结果更该结构化
- [提示词评估与迭代](/03-prompting/eval) — schema 改了，怎么保证没改坏
