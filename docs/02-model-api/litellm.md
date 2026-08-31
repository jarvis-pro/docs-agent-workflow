# LiteLLM：自建统一网关

> **最后实测**：2026-08-31 · **对应版本**：官方文档 `docs.litellm.ai`（proxy 部分）

LiteLLM Proxy 是一个你自己跑的进程。它对外说 **OpenAI 方言**，对内把请求翻译给任意厂商——包括你机器上的 [Ollama](/01-local-llm/ollama)。

这是本手册推荐的**最终形态**：上层所有东西（[n8n](/04-workflow/)、[Agent](/05-agent/)、脚本）只认识一个 `base_url` 和一把 key，换模型只改一行 YAML。

## 它解决什么

没有网关的时候：

```
n8n         ──▶ Claude API      （一把 key）
OpenClaw    ──▶ DeepSeek API    （另一把 key）
Python 脚本  ──▶ 本地 Ollama      （另一个 base_url）
Claude Code ──▶ Claude API      （又一把 key）
```

问题不是"麻烦"，是这几个：**换模型要改四处**、**不知道钱花在哪个业务上**、**没法给某个脚本单独设预算**、**某家挂了要手动切**。

有网关之后：

```
n8n ────┐
        │
OpenClaw├──▶ ┌────────────────────────────┐ ──▶ Claude API
        │    │  LiteLLM Proxy :4000        │ ──▶ DeepSeek API
脚本 ────┤    │  路由 / 降级 / 预算 / 审计     │ ──▶ OpenRouter
        │    └────────────────────────────┘ ──▶ 本地 Ollama :11434
Claude ─┘         每个调用方一把虚拟 key
Code
```

## 部署

最省事的是 Docker。要用**虚拟 key、预算、消费统计**就必须带数据库（PostgreSQL）；只想做转发的话可以不带。

### 先写配置文件

```yaml
# config.yaml
model_list:
  # ---- 云端 ----
  - model_name: opus            # 调用方看到的名字，随你起
    litellm_params:
      model: anthropic/claude-opus-5
      api_key: os.environ/ANTHROPIC_API_KEY

  - model_name: sonnet
    litellm_params:
      model: anthropic/claude-sonnet-5
      api_key: os.environ/ANTHROPIC_API_KEY

  - model_name: cheap
    litellm_params:
      model: deepseek/deepseek-v4-flash
      api_key: os.environ/DEEPSEEK_API_KEY

  # ---- 本地 ----
  - model_name: local
    litellm_params:
      model: ollama_chat/qwen3:8b
      api_base: http://host.docker.internal:11434

litellm_settings:
  num_retries: 3
  request_timeout: 600

general_settings:
  master_key: os.environ/LITELLM_MASTER_KEY
```

四个顶层 key 的分工：

| 顶层 key | 管什么 |
| --- | --- |
| `model_list` | **模型清单**。每一条把"对外名字"映射到"真实的 provider/模型" |
| `litellm_settings` | 模块级参数：重试、超时、回调、缓存 |
| `router_settings` | 路由行为：策略、fallback、多实例共享的 Redis |
| `general_settings` | 服务器本身：master key、数据库、告警 |

`model_list` 条目的字段：

| 字段 | 说明 |
| --- | --- |
| `model_name` | **调用方使用的名字**。可以随便起，`opus` / `cheap` / `写代码用的` 都行 |
| `litellm_params.model` | 真实模型，格式 `provider/model` |
| `litellm_params.api_base` | 端点地址（本地模型、Azure、自建服务必填） |
| `litellm_params.api_key` | 凭据，用 `os.environ/XXX` 引用环境变量 |
| `litellm_params.rpm` / `tpm` | 给这个**部署**设的限流 |
| `model_info` | 可选元数据 |

::: danger 密钥永远写 `os.environ/XXX`，别写明文
`api_key: os.environ/ANTHROPIC_API_KEY` 会在启动时执行 `os.getenv("ANTHROPIC_API_KEY")`。

`config.yaml` 是要进 Git 的（它是配置，不是秘密）。**明文 key 写进去就等于提交进了仓库**，而且因为它看起来"只是个配置文件"，很容易被忽略。

配套做法见[密钥管理](/02-model-api/key-management)。
:::

### 启动

不带数据库，本机跑：

```bash
pip install 'litellm[proxy]'
```

```bash
litellm --config /path/to/config.yaml
```

默认监听 `http://0.0.0.0:4000`。

带数据库的 Docker 版本（虚拟 key、预算统计需要它）：

```bash
docker run -e DATABASE_URL=postgresql://user:pass@host:5432/litellm -p 4000:4000 docker.litellm.ai/berriai/litellm-database:latest
```

::: warning 容器里访问宿主机的 Ollama
容器里的 `localhost` 是容器自己，不是你的机器。写 `api_base: http://localhost:11434` 一定连不上。

- macOS / Windows Docker Desktop：用 `http://host.docker.internal:11434`
- Linux：用宿主机在 docker 网桥上的 IP（通常 `172.17.0.1`），或者给容器加 `--add-host=host.docker.internal:host-gateway`

另外 Ollama 默认只监听 `127.0.0.1`，容器访问不到。要设 `OLLAMA_HOST=0.0.0.0`。细节见[模块 1 · Ollama 完全指南](/01-local-llm/ollama)。
:::

### 验证

```bash
curl http://localhost:4000/v1/models -H "Authorization: Bearer $LITELLM_MASTER_KEY"
```

```bash
curl http://localhost:4000/v1/chat/completions -H "Authorization: Bearer $LITELLM_MASTER_KEY" -H "Content-Type: application/json" -d '{"model":"cheap","messages":[{"role":"user","content":"说一句你好"}]}'
```

注意请求里的 `model` 用的是你在 `model_list` 里起的 `model_name`（`cheap`），不是真实模型 ID。**这就是解耦点**——哪天想让 `cheap` 指向别的模型，改 YAML 重启即可，调用方一行代码不用动。

## 把本地 Ollama 纳管

这是自建网关相对 [OpenRouter](/02-model-api/openrouter) 最大的优势：**本地模型和云端模型在同一张表里，长得一模一样。**

```yaml
model_list:
  - model_name: local
    litellm_params:
      model: ollama_chat/qwen3:8b
      api_base: http://host.docker.internal:11434
      keep_alive: "8m"        # 可选，覆盖 Ollama 的模型卸载时间
```

::: tip 用 `ollama_chat/` 而不是 `ollama/`
两个前缀走的是 Ollama 的不同端点：

| 前缀 | 端点 | 用途 |
| --- | --- | --- |
| `ollama_chat/` | `/api/chat` | **对话模型用这个**，官方明确推荐，回答质量更好 |
| `ollama/` | `/api/generate` | 补全场景，比如代码 FIM（fill-in-the-middle） |

写错前缀不会报错，只会让对话质量莫名其妙地差一截——这是个很难查的坑。
:::

配好之后，本地模型也能享受网关的所有能力：出现在同一份模型列表里、走同一套预算统计、可以作为云端模型的[降级目标](/02-model-api/routing-fallback)。

## 虚拟 key：给每个调用方发独立凭据

虚拟 key 是 LiteLLM 最值钱的功能。它让你能回答两个问题：**"这个月谁花的钱？"** 和 **"能不能让某个脚本最多花 20 块？"**

### 前置条件

1. `DATABASE_URL` 指向一个 PostgreSQL
2. 一把 master key：环境变量 `LITELLM_MASTER_KEY`，或 `general_settings.master_key`。**必须以 `sk-` 开头**

master key 是管理员凭据，能创建其他 key。**它不该被任何业务代码持有。**

### 发一把 key

```bash
curl http://localhost:4000/key/generate -H "Authorization: Bearer $LITELLM_MASTER_KEY" -H "Content-Type: application/json" -d '{"models":["cheap","local"],"max_budget":20,"budget_duration":"30d","rpm_limit":60,"tpm_limit":50000,"metadata":{"owner":"n8n-监控工作流"}}'
```

| 字段 | 作用 |
| --- | --- |
| `models` | **白名单**。这把 key 只能调这几个 `model_name`，调别的直接拒绝 |
| `max_budget` | 预算上限（美元） |
| `budget_duration` | 预算周期，如 `"30d"` |
| `rpm_limit` / `tpm_limit` | 每分钟请求数 / token 数上限 |
| `metadata` | 自由字段，**用来记"谁在用"，强烈建议每把都填** |

返回一把 `sk-` 开头的虚拟 key。调用方用它就跟用普通 OpenAI key 一样：

```bash
curl http://localhost:4000/v1/chat/completions -H "Authorization: Bearer sk-生成出来的虚拟key" -H "Content-Type: application/json" -d '{"model":"cheap","messages":[{"role":"user","content":"hi"}]}'
```

### 管理

| 端点 | 用途 |
| --- | --- |
| `/key/generate` | 创建 |
| `/key/info` | 查这把 key 花了多少、配置是什么 |
| `/key/update` | 改预算、限流、模型白名单 |
| `/key/block` / `/key/unblock` | 临时停用 / 恢复 |
| `/key/delete` | 删除 |

**这是"泄露处置"从灾难变成小事的关键。** 直连原厂时，一把 key 泄露 = 全部模型任意调用 + 你的整个额度，处置要去后台吊销、重建、更新所有用到它的地方。用虚拟 key：泄露的那把只能调白名单里的模型，最多花掉它自己的 `max_budget`，而且你 `/key/block` 一下就完事了，**其他调用方毫无感知**。

真实的原厂 key 只存在于网关的环境变量里，从不下发。详见[密钥管理](/02-model-api/key-management)。

## 降级与重试

```yaml
litellm_settings:
  num_retries: 3
  request_timeout: 600
  allowed_fails: 3
  cooldown_time: 30
  fallbacks: [{"opus": ["sonnet", "cheap"]}]
  context_window_fallbacks: [{"sonnet": ["opus"]}]
  content_policy_fallbacks: [{"opus": ["local"]}]
```

| 配置 | 含义 |
| --- | --- |
| `num_retries` | 每个 `model_name` 上重试几次 |
| `request_timeout` | 超过多少秒算 Timeout。**Agent 场景要给大**，几百秒不夸张 |
| `allowed_fails` | 失败多少次后把这个部署拉进冷却 |
| `cooldown_time` | 冷却多少秒 |
| `fallbacks` | **通用降级链**：`opus` 失败就试 `sonnet`，再失败试 `cheap` |
| `context_window_fallbacks` | 专门处理"上下文超了"——降级到长窗口模型 |
| `content_policy_fallbacks` | 专门处理内容策略拒绝——比如降级到本地模型 |
| `default_fallbacks` | 任何模型组失败时的兜底 |

::: warning `fallbacks` 放在哪一层，文档里有出入
官方文档同时把 `fallbacks`、`context_window_fallbacks` 等描述为 **`router_settings`** 的字段，而给出的完整示例却把它们放在 **`litellm_settings`** 下。

本次未能确认两处是否都被接受，或者哪个是当前正确写法。**部署时按你那个版本的文档实测**：启动后故意让主模型失败（比如临时把 key 改错），看降级有没有真的发生。日志里会打出实际路由到了哪个部署。

同样未核实的还有 `routing_strategy` 的取值列表和 `retry_policy` 是否存在。
:::

三种 fallback 分开设很重要，因为**它们的正确处理方式完全不同**：

- 限流/宕机 → 换一家同档模型，任务照常完成
- 上下文超了 → 换**长窗口**模型，换同档的没用
- 内容策略拒绝 → 换厂商可能还是被拒，换[本地模型](/01-local-llm/)才有意义

设计思路见[模型路由与降级](/02-model-api/routing-fallback)。

## 把上游工具接过来

配好之后，上层全都指向网关：

| 工具 | 怎么指过来 |
| --- | --- |
| **OpenAI SDK / 任何兼容库** | `base_url="http://localhost:4000/v1"`，key 换成虚拟 key |
| **n8n 的 OpenAI 节点** | 凭据里填自定义 base URL，见[模块 4](/04-workflow/n8n-ai-nodes) |
| **OpenClaw** | 配成 OpenAI 兼容 provider，见[模块 5](/05-agent/openclaw-models) |
| **Claude Code** | 设 `ANTHROPIC_BASE_URL` 环境变量（LiteLLM 提供 Anthropic 格式端点） |

**编队里让网关跑在中枢机器上。** [模块 8 的董事长模式](/08-fleet/topology)里，各台 worker 不该各自持有原厂 key。正确做法是网关跑在中枢机，worker 只拿到「中枢的地址 + 一把虚拟 key」——加一台机器不用分发密钥，撤一台机器 `/key/block` 一下即可，而且**你能看到每台机器分别花了多少**。

## 常见问题

| 症状 | 原因与解法 |
| --- | --- |
| 启动就报连不上数据库 | `DATABASE_URL` 要用 `postgresql://` 开头的完整连接串。用 Docker 跑数据库时注意容器间网络：从 LiteLLM 容器看，数据库主机名是**数据库容器的名字**，不是 `localhost` |
| 调用返回 401，但 key 是刚生成的 | 先确认用的是**虚拟 key** 而不是 master key（反过来也一样）。再检查这把 key 的 `models` 白名单里有没有请求的那个 `model_name`——白名单外的模型返回的错误有时看起来像鉴权失败 |
| 本地 Ollama 在网关里超时，直连却很快 | `request_timeout` 默认值对本地大模型太短。首次加载模型进显存可能要几十秒，加上生成时间很容易超。调大 `request_timeout`，并给 Ollama 配 `keep_alive` 避免反复加载卸载 |
| 请求报「模型不存在」 | `model` 字段要填你在 `model_list` 里起的 `model_name`，不是真实模型 ID。用 `/v1/models` 确认网关认识哪些名字 |
| 改了 `config.yaml` 但没生效 | 配置在启动时读取。改完要重启进程（或用管理接口热加载） |

## 接下来

- [模型路由与降级](/02-model-api/routing-fallback) — 降级链该按什么维度设计
- [成本、限流与缓存](/02-model-api/cost-control) — 虚拟 key 的预算怎么定才合理
- [密钥管理](/02-model-api/key-management) — 网关持有全部原厂 key，它自己得管好
- [模块 8 · 拓扑设计](/08-fleet/topology) — 网关在多机编队里的位置
