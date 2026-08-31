# OpenClaw 架构解析

> **最后实测**：2026-08-31 · **对应版本**：`2026.8.1`

理解架构不是为了背概念，是为了回答三个实际问题：

1. 我在手机上发的消息，是怎么变成机器上执行的命令的？
2. 多台机器怎么组？谁是中心？
3. 出问题了该去哪一层查？

## 一张图

```
┌─────────────────────────────────────────────────────────────────────┐
│                          你的主机（Gateway 所在）                      │
│                                                                     │
│   ┌───────────────────────────────────────────────────────────┐     │
│   │                      G A T E W A Y                        │     │
│   │              长驻守护进程 · 本地控制平面                     │     │
│   │                  127.0.0.1:18789                          │     │
│   │                                                           │     │
│   │   持有所有消息通道连接 · 管理会话 · 分发工具调用             │     │
│   │   暴露带类型的 WebSocket API（JSON Schema 校验）            │     │
│   │   同端口复用 HTTP API + Control UI                          │     │
│   └───┬──────────────┬──────────────┬───────────────┬─────────┘     │
│       │              │              │               │               │
│   ┌───▼────┐   ┌─────▼─────┐  ┌─────▼──────┐  ┌─────▼──────┐        │
│   │Channels│   │  Agents   │  │   Tools    │  │  Skills    │        │
│   │        │   │ /Sessions │  │            │  │  Plugins   │        │
│   │Telegram│   │           │  │exec  read  │  │            │        │
│   │飞书    │   │defaults   │  │write edit  │  │SKILL.md    │        │
│   │Discord │   │entries.*  │  │browser     │  │注入系统提示  │        │
│   │WhatsApp│   │           │  │message ... │  │            │        │
│   └────────┘   └───────────┘  └────────────┘  └────────────┘        │
│                                                                     │
└──────┬──────────────────────────┬───────────────────────────────────┘
       │ WebSocket                │ WebSocket（role: node）
       │                          │
┌──────▼──────────────┐   ┌───────▼────────────────────────────┐
│  Clients（控制面）    │   │  Nodes（边缘设备）                  │
│                     │   │                                    │
│  CLI · TUI          │   │  macOS / iOS / Android / headless  │
│  Control UI（网页）  │   │  声明能力：camera / location /       │
│  macOS App          │   │           audio / computer-use     │
│  自动化脚本          │   │  提供设备身份                        │
└─────────────────────┘   └────────────────────────────────────┘
```

**一句话概括**：一个长驻的 Gateway 进程是整个系统的中心，所有东西——消息渠道、客户端、边缘设备——都连到它。

## 逐个组件

### Gateway：唯一的中心

它是**守护进程**，也是官方定义的"本地控制平面"。职责：

- 持有所有消息通道的连接（Telegram 的 long polling、WhatsApp 的 Baileys session…）
- 管理会话（session）的生命周期与连续性
- 接收工具调用请求，按策略放行或拒绝，然后分发执行
- 广播 `agent` / `chat` / `presence` / `health` 事件给订阅者
- 在**同一个端口**上同时提供 WebSocket API、HTTP API 和 Control UI

默认监听 `127.0.0.1:18789`，`bind` 默认是 `loopback`——**只有本机能连**。这是个正确的默认值，想远程访问要额外配置，见[运维](/05-agent/openclaw-ops)和[模块 8](/08-fleet/)。

::: warning 一个 Gateway 一个 WhatsApp
官方明确约束：**一个主机上的一个 Gateway 只能控制一个 Baileys（WhatsApp）session**。想跑多个 WhatsApp 账号，得跑多个 Gateway 实例（用 profile 隔离端口和状态目录）。
:::

### Clients：你怎么跟它说话（控制面）

客户端通过 WebSocket 连 Gateway，每个客户端一条连接，走"请求-响应 + 事件订阅"模式。

| 客户端 | 怎么启动 |
| --- | --- |
| CLI | `openclaw <command>` |
| TUI（终端界面） | `openclaw tui` |
| Control UI（网页） | `openclaw dashboard` 或浏览器开 `http://127.0.0.1:18789/` |
| WebChat | `/web/webchat` |
| macOS App | 桌面应用 |

**Control UI** 是个 Vite + Lit 的单页应用，功能比想象中全：聊天、会话列表/重命名/归档、带工具细节的实时活动流、`openclaw.json` 的配置编辑器、设备配对、插件与 skill 管理、终端、浏览器面板，甚至能从 Claude Code 和 Codex 导入记忆。

### Nodes：边缘设备（这是多机的关键）

Node 和 Client 走**同一个 WebSocket 协议**，区别在于握手时声明 `role: node`，并且要**显式声明自己的能力和命令**。

Node 能提供的能力包括：`camera`、`location`、`audio`、`computer-use` 等。官方为 iOS、Android、macOS、Windows 都提供了 node 端。

相关命令：

```bash
openclaw nodes       # 列出节点
openclaw devices     # 设备管理
openclaw node        # 节点侧操作
openclaw worker      # worker 相关
openclaw directory   # 目录服务
```

::: tip Node ≠ 另一台跑 Agent 的机器
这是最容易混淆的一点。**Node 是给中心 Gateway 提供"手和眼"的外设**（比如让 Gateway 能调用你手机的摄像头和定位），它不是一个独立思考的 Agent。

如果你要的是"多台机器各自独立干活"（也就是你的董事长模式），那是**多个独立的 Gateway**，不是多个 Node。两种拓扑的取舍见[模块 8 · 拓扑设计](/08-fleet/topology)。
:::

### Channels：消息从哪进来

消息渠道分三个等级，这个分级对中文用户尤其重要：

| 等级 | 渠道 |
| --- | --- |
| **内置**（不用装插件） | A2A、Reef、**Telegram**、**WebChat** |
| **官方插件** | Discord、**飞书**、Slack、iMessage、Matrix、Signal、WhatsApp、Teams、LINE、QQ bot、SMS、Google Chat、IRC、Mattermost、Nextcloud Talk、Nostr、Synology Chat、Twitch、Zalo 等 |
| **社区/外部插件** | **微信**（`openclaw-weixin`）、**企业微信**、元宝 等 |

::: tip 中文用户注意
**飞书是官方插件，微信和企业微信是社区插件。** 稳定性和维护力度不在一个量级。

官方也直说了：最快上手的是 **Telegram**（一个 bot token 就行，不用装插件）。如果只是想先跑通，从 Telegram 开始，别一上来就啃微信。
:::

详见[消息渠道](/05-agent/openclaw-channels)。

### Agents 与 Sessions

配置上是两层结构：

```json5
{
  agents: {
    defaults: {
      // 所有 agent 的默认值
      model: { primary: "anthropic/claude-opus-5" },
      workspace: "~/.openclaw/workspace",
    },
    entries: {
      // 单个 agent 的覆盖
      writer: { model: { primary: "ollama/qwen3:14b" } },
      ops: { tools: { deny: ["exec"] } },
    },
  },
}
```

**Session** 承载对话连续性。一个重要细节：通过 HTTP API 调用时，**每次请求默认新建 session**，除非你传 OpenAI 规范里的 `user` 字段——传了就会得到一个稳定的 session。这个细节在做编队时很关键。

### Skills：注入系统提示词的能力包

Skill 就是一个含 `SKILL.md` 的目录，`SKILL.md` 是 YAML frontmatter + Markdown 正文。它的作用是**把领域知识和操作规程注入系统提示词**。

关键机制：

- **发现**：配置的根目录下任意位置出现 `SKILL.md` 就会被发现，最深扫 6 层
- **快照**：会话**开始时**快照一次符合条件的 skill 列表，整个会话复用。改了 skill 需要新开会话才生效（除非 watcher 检测到文件变化）
- **门控**：可以声明依赖某个二进制、某个环境变量、某个配置项、某个操作系统，不满足就不加载

详见 [Skills 开发](/05-agent/openclaw-skills)。

### Plugins：进程内扩展

比 Skill 重的扩展形式——一个 `openclaw.plugin.json` 清单 + 进程内运行时模块。插件可以提供**渠道、工具、skill**。

有意思的是它还支持"兼容包"：能把 Agent Plugins、Codex、Claude、Cursor 的插件布局映射进 OpenClaw 的清单体系。

安装源需要显式前缀：

```bash
openclaw plugins install clawhub:<package>
openclaw plugins install npm:<package>
openclaw plugins install git:owner/repo@ref
openclaw plugins install ./local/path
```

### Tools：实际的手脚

内置工具按类别大致是：

| 类别 | 工具 |
| --- | --- |
| 执行 | `exec` `process` `terminal` `code_execution` |
| 文件 | `read` `write` `edit` `apply_patch` |
| 网络 | `web_search` `web_fetch` `browser` `x_search` |
| 消息 | `message` |
| 会话/子任务 | `sessions_*` `subagents` `agents_wait` `agents_list` `session_status` |
| 目标管理 | `get_goal` `create_goal` `update_goal` |
| 调度 | `cron` `heartbeat_respond` |
| 系统 | `gateway` `nodes` `secrets` `ask_user` `screen` |
| 生成 | `image_generate` `video_generate` `music_generate` `tts` `view_image` |
| 工具发现 | `tool_search` `tool_search_code` `tool_describe` |

::: warning 未核实
以上是工具**名称**清单。每个工具各自的配置项我没有逐个核实，需要时查 [docs.openclaw.ai/tools](https://docs.openclaw.ai/tools)。
:::

## 通信协议

理解这个能帮你调试连接问题。

### 握手

```
Client/Node                          Gateway
    │                                   │
    │──── WebSocket 连接 ──────────────▶│
    │                                   │
    │──── connect 帧（带设备身份）──────▶│
    │                                   │  校验 / 配对审批
    │◀─── 批准 + 下发 token ────────────│
    │                                   │  （或拒绝）
```

**设备身份是强制的**——`connect` 帧必须携带。Gateway 决定批准配对还是拒绝。

### 握手之后

三种帧：

```json5
{ type: "req", ... }     // 客户端发起请求
{ type: "res", ... }     // Gateway 响应
{ type: "event", ... }   // Gateway 主动推送（agent/chat/presence/health）
```

所有帧都会做 **JSON Schema 校验**。

## ★ OpenAI 兼容 HTTP API

**这是做机器编队时最重要的一个能力，值得单独讲。**

Gateway 在同一个端口上暴露了一组 OpenAI 兼容的 REST 端点：

| 方法 | 路径 |
| --- | --- |
| POST | `/v1/chat/completions` |
| GET | `/v1/models` |
| GET | `/v1/models/{id}` |
| POST | `/v1/embeddings` |

```bash
curl http://127.0.0.1:18789/v1/chat/completions \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -H 'Content-Type: application/json' \
  -d '{
    "model": "openclaw/default",
    "messages": [{"role": "user", "content": "看一下今天的日志有没有异常"}]
  }'
```

**关键点：`model` 字段路由到的是 agent，不是原始模型。**

| 写法 | 含义 |
| --- | --- |
| `openclaw` | 默认 agent |
| `openclaw/default` | 默认 agent 的稳定别名 |
| `openclaw/<agentId>` | 指定 agent |
| `agent:<agentId>` | 兼容写法 |

也就是说：**你 POST 一段自然语言过去，触发的是一整个 Agent 循环**——它会自己规划、调工具、执行、返回结果。

可选请求头：

| 头 | 作用 |
| --- | --- |
| `x-openclaw-model` | 覆盖本次使用的模型 |
| `x-openclaw-agent-id` | 指定 agent |
| `x-openclaw-session-key` | 指定会话 |
| `x-openclaw-message-channel` | 指定消息渠道 |

流式加 `"stream": true`。

::: tip 这为什么重要
你要的"董事长模式"里，中枢需要给多台 worker 派活。有了这个 API，**n8n 的 HTTP Request 节点就能直接指挥任意一台机器上的 OpenClaw**，不用自己造派发协议、不用写 agent 端的接收程序。

```
n8n [HTTP Request] ──POST──▶ worker-1:18789/v1/chat/completions
                   ──POST──▶ worker-2:18789/v1/chat/completions
                   ──POST──▶ worker-3:18789/v1/chat/completions
```

配合 Tailscale 组网（模块 8），跨机派发就是几个 HTTP 节点的事。

**记得处理 session**：默认每次请求新建 session。要让 worker 记住上下文，传 OpenAI 的 `user` 字段。
:::

顺带一提，因为它是 OpenAI 兼容的，**Open WebUI / LobeChat / LibreChat 这类前端可以直接接上来**，等于白送一个聊天界面。

## 远程连接模式

除了 HTTP API，CLI 也能连远程 Gateway：

```json5
{
  gateway: {
    mode: "remote",
    remote: {
      url: "ws://127.0.0.1:18789",   // 配合 SSH 隧道
      token: "your-token",
    },
  },
}
```

SSH 隧道：

```bash
ssh -N -L 18789:127.0.0.1:18789 user@gateway-host
```

内网 / Tailscale 直连：

```json5
{
  gateway: {
    mode: "remote",
    remote: {
      transport: "direct",
      url: "ws://192.168.0.202:18789",
      token: "your-token",
    },
  },
}
```

::: danger 三条容易踩的规则
1. **明文 `ws://` 只允许**用于 loopback、RFC1918 私网地址、`.ts.net`（Tailscale）主机。公网必须 `wss://`。
2. **SSH 隧道不绕过 Gateway 认证**——隧道只是把端口搬过来，token 该给还得给。
3. **CLI 的 `--url` 参数不会复用配置文件或环境变量里的凭据**，必须同时显式传 `--token` 或 `--password`。这条坑过很多人。

凭据优先级：显式 `--token` / `--password` → `OPENCLAW_GATEWAY_TOKEN` → `gateway.remote.token`
:::

## 排障时该看哪一层

| 症状 | 大概率在哪一层 | 怎么查 |
| --- | --- | --- |
| 手机发消息没反应 | Channel | `openclaw channels status`，检查配对与权限策略 |
| 连不上 Gateway | Gateway / 网络 | `openclaw gateway status --deep` |
| Agent 不用某个工具 | Tool policy | 检查 `tools.allow/deny`，策略在模型调用前就生效了 |
| Skill 没生效 | Skills | 会话开始时才快照，试试新开会话 |
| 命令被拒绝 | exec 审批 | 看 `tools.exec.mode` |
| 模型报错 | Models | `openclaw models list`，检查 key 和降级链 |
| 整体状态 | 全部 | `openclaw doctor` |

## 接下来

- [接入模型](/05-agent/openclaw-models) — 让它有脑子
- [权限与沙箱](/05-agent/openclaw-security) — 让它别乱来
- [模块 8 · 拓扑设计](/08-fleet/topology) — 多机怎么组
