# OpenClaw 接入模型

> **最后实测**：2026-08-31 · **对应版本**：`2026.8.1`

装完 OpenClaw 它还没有脑子。这一章解决：怎么把云端 API 和本地模型接进去，怎么配降级链让它不至于因为某家限流就整个瘫掉。

## 模型怎么被引用

OpenClaw 里所有模型都用 `provider/model` 两段式引用：

```json5
// ~/.openclaw/openclaw.json
{
  agents: {
    defaults: {
      model: {
        primary: "anthropic/claude-opus-5",
      },
    },
  },
}
```

`anthropic` 是 provider 名，`claude-opus-5` 是模型 ID。provider 要么是内置目录里已知的（anthropic / openai / google / groq / openrouter / ollama…），要么是你在 `models.providers` 下自己定义的。

不想手写 JSON 的话，命令行等价：

```bash
openclaw models set anthropic/claude-opus-5
```

它改的就是配置文件里的 `agents.defaults.model.primary`。

## 降级链：这是必配的

单一模型接入在真实使用里撑不住。限流、临时 5xx、某个地区断供，任何一个都会让 Agent 在半夜停摆。OpenClaw 用 `fallbacks` 数组解决：

```json5
{
  agents: {
    defaults: {
      model: {
        primary: "anthropic/claude-opus-5",
        fallbacks: [
          "anthropic/claude-sonnet-5",   // 同家降档，先省钱
          "openai/gpt-5.1",              // 换家，防单点
          "ollama/qwen3:14b",            // 最后兜底，本地永远在
        ],
      },
    },
  },
}
```

**语义**：primary 失败后按顺序依次尝试，每个失败的条目会进入冷却期，避免反复撞同一堵墙。

命令行也能管：

```bash
openclaw models fallbacks list
```

```bash
openclaw models fallbacks add ollama/qwen3:14b
```

```bash
openclaw models fallbacks clear
```

::: warning 字段名是复数 `fallbacks`
网上不少中文教程写成 `fallback`（单数），配上去不报错但**完全不生效**——JSON5 里多一个未知键是被静默忽略的，你不会看到任何提示。

判断依据：CLI 子命令是 `openclaw models fallbacks`，配置参考里的示例也是 `fallbacks: [...]`。改完之后用这条验证有没有真读进去：

```bash
openclaw models status
```
:::

::: tip 降级链的排序原则
按"**先同家降档，再跨家换供，最后本地兜底**"排。

- 同家降档（Opus → Sonnet）最省事，prompt 兼容、工具调用格式一致
- 跨家换供防的是整家挂掉，但要注意工具调用能力差异，能力弱的模型接管后可能开始乱调工具
- 本地模型放最后。它慢、笨，但它**不会限流也不会欠费**，对"半夜必须有人应答"的场景是刚需

`fallbacks: []`（空数组）表示强制不降级，失败就失败——适合跑对结果质量敏感、宁可报错也不要低质量输出的任务。
:::

## 接 Anthropic

两条路，选一条。

### 路线 A：API Key

Key 放 `~/.openclaw/.env`，别写进 JSON：

```bash
# ~/.openclaw/.env
ANTHROPIC_API_KEY=sk-ant-xxxxx
```

或者引导时直接传：

```bash
openclaw onboard --anthropic-api-key sk-ant-xxxxx
```

按调用量计费，适合 Agent 长期挂机跑任务的场景——用多少算多少，不受订阅的会话限制。

### 路线 B：复用已登录的 Claude Code 订阅

如果你机器上已经装了 `claude` CLI 并且登录过，OpenClaw 可以直接复用那份认证，**走订阅计费而不是 API 计费**。

先确认 `claude` 已认证：

```bash
claude auth status --text
```

然后在引导流程里选 "Claude CLI" 作为认证方式：

```bash
openclaw onboard
```

### 两条路怎么选

| | API Key | 复用 Claude Code 订阅 |
| --- | --- | --- |
| 计费 | 按 token 用量 | 走订阅额度 |
| 额度 | 充多少用多少 | 受订阅的速率/用量限制约束 |
| 依赖 | 无 | 机器上必须有已登录的 `claude` CLI |
| 适合 | 长期挂机、批量任务 | 个人日常、试水期 |

**推荐 API Key。** 订阅路线在 Agent 高频调用时很容易撞到订阅侧的用量限制，撞上之后整个 Agent 停摆，而且这种限制的恢复时间你无法控制。真要跑生产任务用 API Key，或者至少把一个 API Key 放进 `fallbacks` 里兜底。

### Anthropic 的两个专属开关

**提示词缓存保留时长**：

```json5
{
  models: {
    providers: {
      anthropic: {
        cacheRetention: "long",   // "short" = 5 分钟（默认档）；"long" = 1 小时
      },
    },
  },
}
```

Agent 场景下系统提示词 + skills 注入通常有几千 token，每轮都重新计费很亏。`long` 把缓存命中窗口拉到 1 小时，适合"一个会话断断续续跑一下午"的用法。代价是缓存写入本身有溢价，**如果你的会话都是几分钟内结束的短任务，`long` 反而更贵**。

**thinking effort**：

Opus 5 和 Sonnet 5 默认是 **high thinking effort**。这意味着每次响应前都有一段（收费的）推理过程。对"把这个文件重命名一下"这种任务纯属浪费。

会话里临时关掉：

```
/think off
```

## 接 Ollama 本地模型

前提是 Ollama 已经在跑（安装见[模块 1](/01-local-llm/ollama)）。OpenClaw 内置了 ollama provider，默认端点 `http://127.0.0.1:11434`，**不用配 provider 就能直接引用**：

```json5
{
  agents: {
    defaults: {
      model: {
        primary: "ollama/llama3.3",
      },
    },
  },
}
```

Ollama 装在别的机器上时才需要显式配置：

```json5
{
  models: {
    providers: {
      ollama: {
        baseUrl: "http://192.168.0.50:11434",
      },
    },
  },
}
```

::: danger 本地模型别当主力
这条得说死：**给 Agent 当主力模型的本地小模型，几乎都不好用。**

原因不是"笨"，是**工具调用可靠性**。Agent 循环要求模型稳定地输出结构化的工具调用、正确处理多轮工具结果、在长上下文里不丢指令。14B 以下的模型在这几件事上失败率高得离谱——它会把工具名拼错、把参数塞进正文、或者干脆开始复述系统提示词。

官方文档自己也警告过：**给启用了工具的 Agent 不要用小模型档位**，因为模型档位直接影响提示注入的抵抗力。

本地模型的正确位置：
1. 降级链末端的兜底（有总比没有强）
2. `utilityModel`——那些不需要智商的内部小任务
3. 纯对话、不给工具的 agent
:::

把本地模型放到"打杂"位置：

```json5
{
  agents: {
    defaults: {
      model: { primary: "anthropic/claude-opus-5" },
      utilityModel: "ollama/qwen3:8b",   // 摘要、改写标题这类内部活
    },
  },
}
```

## 接 LM Studio

LM Studio 走 OpenAI 兼容接口，需要显式声明 provider：

```json5
{
  agents: {
    defaults: {
      model: {
        primary: "lmstudio/openai/gpt-oss-20b",
      },
    },
  },
  models: {
    providers: {
      lmstudio: {
        baseUrl: "http://localhost:1234/v1",
        api: "openai-completions",
      },
    },
  },
}
```

注意模型引用是三段：`lmstudio` 是 provider，`openai/gpt-oss-20b` 整体是 LM Studio 里的模型 ID（它自己就带斜杠）。**第一个斜杠是分隔符，后面的全算模型 ID。**

## 接任意 OpenAI 兼容端点

vLLM、one-api、new-api、DeepSeek、通义、Kimi、智谱——只要它是 OpenAI 兼容的，配法都一样：

```json5
{
  models: {
    providers: {
      deepseek: {
        baseUrl: "https://api.deepseek.com/v1",
        apiKey: "${DEEPSEEK_API_KEY}",     // 从环境变量插值，别写明文
        api: "openai-completions",
        models: [
          {
            id: "deepseek-chat",
            contextWindow: 128000,
            maxTokens: 8192,
          },
          {
            id: "deepseek-reasoner",
            contextWindow: 128000,
            maxTokens: 8192,
          },
        ],
      },
    },
  },
}
```

然后引用 `deepseek/deepseek-chat`。

`${VAR}` 插值不只用于 apiKey——配置里凡是字符串值都能写 `${环境变量名}`，变量从 `~/.openclaw/.env` 或进程环境读。这样 `openclaw.json` 本身可以安全地进 git 仓库。

自建 vLLM 的例子：

```json5
{
  models: {
    providers: {
      vllm: {
        baseUrl: "http://192.168.0.60:8000/v1",
        apiKey: "${VLLM_TOKEN}",
        api: "openai-completions",
        models: [
          { id: "Qwen/Qwen3-32B-Instruct", contextWindow: 131072, maxTokens: 8192 },
        ],
      },
    },
  },
}
```

::: warning `contextWindow` 和 `maxTokens` 一定要填对
自定义 provider 的模型不在官方目录里，OpenClaw 不知道它的窗口有多大。**填大了**会在上下文压缩策略上误判，跑着跑着直接被服务端拒绝；**填小了**会白白浪费窗口，Agent 过早开始丢历史。

拿不准就照着服务端的实际配置填，vLLM 看启动参数 `--max-model-len`。
:::

## Provider 级配置项

| 键 | 作用 |
| --- | --- |
| `apiKey` | 认证凭据，支持 `${VAR}` 插值 |
| `baseUrl` | API 端点 |
| `api` | 协议方言，OpenAI 兼容端点填 `openai-completions` |
| `models[]` | 模型清单，每项含 `id` / `contextWindow` / `maxTokens` / 能力元数据 |
| `headers` | 自定义 HTTP 头（网关鉴权、路由标记常用） |
| `localService` | 按需拉起本地进程（本地推理服务用） |

全局侧还有两个开关：

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `models.mode` | `"merge"` | `merge` = 你的配置叠加在官方目录之上；`replace` = **只用**你配的 provider |
| `models.catalogRefresh.enabled` | `true` | 是否自动拉取托管的模型目录更新 |
| `models.catalogRefresh.url` | — | 自定义目录镜像地址 |

**内网离线部署把两个都关掉**：

```json5
{
  models: {
    mode: "replace",
    catalogRefresh: { enabled: false },
  },
}
```

`replace` 之后官方目录里的模型全部不可用，只有你显式声明的 provider 生效——这既是离线环境的需要，也是一道"防止有人误配到外网模型"的约束。

## 分角色模型：别一个模型干所有活

`agents.defaults` 下不止 `model` 一个模型槽：

| 键 | 用途 |
| --- | --- |
| `model.primary` | 主模型，跑 Agent 循环 |
| `model.fallbacks` | 降级链 |
| `utilityModel` | 内部低成本任务（摘要、命名、分类） |
| `imageModel` | 主模型不支持图像输入时接管 |
| `pdfModel` | 支撑 `pdf` 工具 |
| `mediaModels.image` / `.music` / `.video` | 媒体生成工具用 |
| `modelPolicy.allow` | 模型白名单，支持 `provider/*` 通配 |
| `modelSelectionScope` | 会话里 `/model` 命令的可选范围 |
| `models` | 模型别名与逐模型设置 |

`modelPolicy.allow` 是一个被低估的成本控制手段：

```json5
{
  agents: {
    defaults: {
      modelPolicy: {
        allow: ["anthropic/claude-sonnet-5", "ollama/*"],
      },
    },
  },
}
```

配上之后，即使有人在会话里 `/model anthropic/claude-opus-5` 也切不过去。**给共享给他人使用的 Agent 一定要配这个**，否则一个人手滑就能把你的账单翻十倍。

## Key 轮换机制（以及它的坑）

多个 Key 轮着用可以缓解单 Key 的限流。OpenClaw 按下面的优先级找 Key：

```
1. OPENCLAW_LIVE_<PROVIDER>_KEY     ← 最高，运行时热覆盖
2. <PROVIDER>_API_KEYS              ← 逗号或分号分隔的列表，轮换池
3. <PROVIDER>_API_KEY               ← 单个 key
4. <PROVIDER>_API_KEY_*             ← 带后缀的多个变量
```

配一个轮换池：

```bash
# ~/.openclaw/.env
ANTHROPIC_API_KEYS=sk-ant-aaa,sk-ant-bbb,sk-ant-ccc
```

::: danger 只有限流才会轮换
这是最容易理解错的一点：**只有收到限流（rate limit）响应时才会切换到池里的下一个 Key。**

其他失败**不会**触发轮换：

| 失败类型 | 会轮换吗 |
| --- | --- |
| 429 / 限流 | ✅ 会 |
| 401 / Key 失效或吊销 | ❌ 不会 |
| 402 / 余额不足 | ❌ 不会 |
| 500 / 服务端错误 | ❌ 不会 |
| 网络超时 | ❌ 不会 |

**后果**：如果你池子里第一个 Key 余额耗尽了，OpenClaw 会一直撞它，**永远不会自动去用后面那两个还有钱的 Key**。你会看到 Agent 持续报错，然后困惑于"我明明配了三个 Key"。

轮换池解决的是**限流**，不是**可用性**。可用性要靠 `fallbacks` 降级链——降级链对任何失败都会往下走。两个机制解决的是不同问题，**都要配**。
:::

## `openclaw models` 命令速查

| 命令 | 干什么 |
| --- | --- |
| `openclaw models status` | 当前生效的模型配置（**改完配置先跑这个验证**） |
| `openclaw models list` | 列出所有可用模型 |
| `openclaw models set <ref>` | 设置主模型 |
| `openclaw models set-image <ref>` | 设置图像模型 |
| `openclaw models scan` | 扫描端点探测可用模型 |
| `openclaw models refresh` | 刷新托管模型目录 |
| `openclaw models aliases list\|add\|remove` | 模型别名 |
| `openclaw models fallbacks list\|add\|remove\|clear` | 降级链 |
| `openclaw models image-fallbacks ...` | 图像模型降级链 |
| `openclaw models auth list\|add\|login\|paste-api-key\|paste-token\|setup-token\|order` | 认证管理 |

交互式登录某家：

```bash
openclaw models auth login --provider anthropic
```

`openclaw models auth order` 值得单独说一句：它管的是**同一个 provider 有多套凭据时的使用顺序**（比如同时有订阅认证和 API Key），跟上面的 Key 轮换池是两回事。

## 一份能直接用的完整配置

```json5
// ~/.openclaw/openclaw.json
{
  agents: {
    defaults: {
      workspace: "~/.openclaw/workspace",

      model: {
        primary: "anthropic/claude-opus-5",
        fallbacks: [
          "anthropic/claude-sonnet-5",
          "deepseek/deepseek-chat",
          "ollama/qwen3:14b",
        ],
      },

      // 打杂用本地模型，省钱
      utilityModel: "ollama/qwen3:8b",

      // 防止会话里手滑切到超贵的模型
      modelPolicy: {
        allow: ["anthropic/*", "deepseek/*", "ollama/*"],
      },
    },
  },

  models: {
    providers: {
      anthropic: {
        cacheRetention: "long",
      },
      deepseek: {
        baseUrl: "https://api.deepseek.com/v1",
        apiKey: "${DEEPSEEK_API_KEY}",
        api: "openai-completions",
        models: [
          { id: "deepseek-chat", contextWindow: 128000, maxTokens: 8192 },
        ],
      },
      // ollama 内置，端点默认 127.0.0.1:11434，无需声明
    },
  },
}
```

配套的密钥文件：

```bash
# ~/.openclaw/.env
ANTHROPIC_API_KEY=sk-ant-xxxxx
DEEPSEEK_API_KEY=sk-xxxxx
```

## 常见问题

::: details 改了配置没生效
`agents.defaults.model` 的改动对**已有会话不一定立刻生效**。先验证配置读进去了：

```bash
openclaw models status
```

再重启 Gateway：

```bash
openclaw gateway restart
```
:::

::: details 自定义 provider 的模型在 `models list` 里看不到
多半是 `models[]` 数组没写，或者 `api` 字段漏了。OpenAI 兼容端点必须显式写 `api: "openai-completions"`——不写的话 OpenClaw 不知道该用哪种协议方言。

也可以让它自己探测：

```bash
openclaw models scan
```
:::

::: details 降级链一直不触发，主模型报错就直接失败了
检查是不是把键名写成了单数 `fallback`。JSON5 对未知键是静默忽略的，不会报错。
:::

::: details 本地 Ollama 明明在跑却连不上
如果 OpenClaw 跑在 Docker 里，`127.0.0.1` 指的是容器自己。改成宿主机地址，或者用 `host.docker.internal`：

```json5
{ models: { providers: { ollama: { baseUrl: "http://host.docker.internal:11434" } } } }
```
:::

## 接下来

- [消息渠道](/05-agent/openclaw-channels) — 让它能收到你的消息
- [权限与沙箱](/05-agent/openclaw-security) — **模型接好了先别急着给工具，读这个**
- [模块 2 · 路由与降级](/02-model-api/routing-fallback) — 用 LiteLLM 做更复杂的多家路由
- [模块 1 · Ollama](/01-local-llm/ollama) — 本地模型怎么跑起来
