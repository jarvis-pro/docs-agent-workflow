# OpenClaw 消息渠道

> **最后实测**：2026-08-31 · **对应版本**：`2026.8.1`

渠道决定"你在哪跟 Agent 说话"。这一章把 Telegram 从零跑通，讲清楚 WhatsApp 的真实风险，以及中文用户最关心的飞书/微信到底谁靠谱。

## 三级分层：先搞清楚你要的渠道在哪一档

这个分级比渠道数量重要得多，因为它直接决定了你会不会踩坑。

| 等级 | 渠道 | 意味着什么 |
| --- | --- | --- |
| **内置** | A2A、Reef、**Telegram**、**WebChat** | 装完就有，不用装插件，跟主版本同步发布 |
| **官方插件** | Discord、**飞书**、Slack、iMessage、Signal、WhatsApp、Matrix、MS Teams、LINE、QQ bot、SMS、Google Chat、IRC、Mattermost、Nextcloud Talk、Nostr、Synology Chat、Twitch、Zalo、Zalo personal、Buzz、ClickClack、Raft | 官方维护，需要 `openclaw plugins install`，跟随主版本但不一定同步 |
| **社区 / 外部** | **微信**（`openclaw-weixin`）、**企业微信 WeCom**、元宝、Zalo ClawBot | 第三方维护，**质量与维护力度不保证** |

::: danger 中文用户必须知道的一件事
**飞书是官方插件，微信和企业微信是社区插件。** 这不是同一个量级的东西。

官方插件跟着主仓库走，配置字段变更会在官方文档里说明，出问题能提 issue。社区插件是个人或小团队维护的——OpenClaw 主版本一升级，配置格式或内部 API 一变，社区插件可能几周甚至永久跟不上。

**如果你的场景必须用微信**：做好"某次升级后它就不工作了"的心理准备，并且**不要**把它放在关键路径上。真要在国内团队里落地，飞书是明显更稳的选择。
:::

顺带一句：官网宣传的"29+ channels"是营销数字，文档实际列出的（含社区）大约 27 个。别按这个数字做技术选型。

## 怎么选第一个渠道

**先用 Telegram 跑通，别一上来就啃微信。** 官方自己也是这么建议的。

| 渠道 | 上手难度 | 认证方式 | 为什么 |
| --- | --- | --- | --- |
| **Telegram** | ⭐ 最低 | BotFather bot token | 内置、一个 token 搞定、无封号风险 |
| WebChat | ⭐ 最低 | 无（走 Gateway 认证） | 内置，但只是个网页，不解决"手机上随时找它" |
| Discord / Slack | ⭐⭐ | Bot token（Slack 支持 Socket Mode） | 要建应用、配权限 |
| **飞书** | ⭐⭐ | appId + appSecret | 要在开放平台建应用、开事件订阅、申请权限范围 |
| WhatsApp | ⭐⭐⭐ | 扫码配对（Baileys） | **有封号风险**，且远程主机扫码很麻烦 |
| Signal | ⭐⭐⭐ | signal-cli 守护进程 / 容器 | 要额外跑一个服务 |
| iMessage | ⭐⭐⭐ | 原生 imsg（JSON-RPC） | 只能在 macOS 上 |
| 微信 / 企微 | ⭐⭐⭐⭐ | 社区插件各自定义 | 社区维护，随时可能失效 |

理由很简单：**你第一次接渠道，遇到的坑八成不在渠道本身，而在权限策略、配对流程、Gateway 没起来。** 用最简单的渠道把这些坑踩完，再换复杂的，效率高得多。

## Telegram 完整实操

### 第一步：从 BotFather 拿 token

在 Telegram 里搜 `@BotFather`，发起对话，然后：

```
/newbot
```

它会依次问你两个问题：

1. **Bot 的显示名**——随便起，中文也行
2. **Bot 的 username**——全局唯一，**必须以 `bot` 结尾**（比如 `my_ops_agent_bot`）

搞定后它会给你一串形如 `123456789:AAF-xxxxxxxxxxxxxxxxxxxxxxxxxxxx` 的 token。**这串东西等同于这个 bot 的完整控制权，泄露了别人就能冒充你的 bot 收发消息。**

### 第二步：关掉 privacy mode

这一步很多教程漏掉，然后困惑于"为什么 bot 在群里收不到消息"。

继续在 BotFather 里：

```
/setprivacy
```

选中你的 bot，然后选 **Disable**。

::: warning privacy mode 开着的话，群里只能收到 @ 它的消息
Telegram bot 默认开启 privacy mode，此时 bot **只能看到**：直接 @ 它的消息、回复它的消息、以及命令消息。群里其他人的普通聊天它一概收不到。

两个解法，选一个：

1. **关掉 privacy mode**（`/setprivacy` → Disable）——bot 能看到群里所有消息
2. **把 bot 设为群管理员**——同样能看到全部消息

如果你的用法本来就是"@ 它才干活"（推荐，也是 OpenClaw 群组的默认策略），那 privacy mode 开着**反而更好**——bot 收到的消息少，token 消耗低，误触发概率也低。
:::

### 第三步：写配置

```json5
// ~/.openclaw/openclaw.json
{
  channels: {
    telegram: {
      enabled: true,
      botToken: "123456789:AAF-xxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      dmPolicy: "pairing",
      groups: {
        "*": { requireMention: true },
      },
    },
  },
}
```

token 也可以不写进配置文件，用环境变量：

```bash
# ~/.openclaw/.env
TELEGRAM_BOT_TOKEN=123456789:AAF-xxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

或者用 `tokenFile` 指向一个只含 token 的文件——适合用 Kubernetes Secret、systemd credentials 之类的机制注入。

### 第四步：起 Gateway 并配对

```bash
openclaw gateway
```

（第一次建议前台跑，能直接看到连接日志。确认没问题后再按[运维](/05-agent/openclaw-ops)装成服务。）

现在在 Telegram 里给你的 bot 发一条消息。因为 `dmPolicy: "pairing"`，它**不会**直接回答你，而是回一个配对码。

回到终端：

```bash
openclaw pairing list telegram
```

会列出待审批的请求和对应的配对码。批准它：

```bash
openclaw pairing approve telegram <CODE>
```

再发一条消息，这次它就会正常回应了。

整个流程：

```
   你的手机                  Telegram 服务器            你的机器
      │                            │                       │
      │──── "帮我看下日志" ────────▶│                       │
      │                            │──── long polling ────▶│ Gateway
      │                            │                       │
      │                            │                       │ dmPolicy=pairing
      │                            │                       │ 陌生人 → 生成配对码
      │◀─── "配对码：ABCD-1234" ───│◀──────────────────────│
      │                            │                       │
      │                            │        你在终端：      │
      │                            │   pairing approve ────▶│ 加入白名单
      │                            │                       │
      │──── "帮我看下日志" ────────▶│──────────────────────▶│ ✅ 正常处理
```

**为什么默认要走配对**：bot 的用户名是公开可搜索的，任何人都能给它发消息。没有配对这一层，随便一个陌生人就能指挥你机器上的 Agent。这个默认值是对的，别为了省事改成 `open`。

### 第五步：拉进群（可选）

把 bot 加进群，然后在群里发一条消息。看 Gateway 日志能拿到群 ID。

::: warning 群 ID 是负数，而且以 `-100` 开头
Telegram 的超级群（supergroup）ID 长这样：`-1001234567890`。

三个常见错误：

1. **漏掉负号**——写成 `1001234567890`，配置不生效且没有报错
2. **当成字符串加引号**——按渠道要求的类型写，别自作主张
3. **把用户 ID 当群 ID 用**——用户 ID 是正数，群 ID 是负数，混了一定不通

拿 ID 最可靠的方式是看 Gateway 的接收日志，不要从第三方 bot 或网页工具去猜。
:::

按群 ID 配策略：

```json5
{
  channels: {
    telegram: {
      enabled: true,
      botToken: "${TELEGRAM_BOT_TOKEN}",
      dmPolicy: "pairing",
      groupPolicy: "allowlist",
      groups: {
        "-1001234567890": { requireMention: false },  // 运维群，说啥都听
        "*": { requireMention: true },                // 其他群，必须 @
      },
    },
  },
}
```

## 权限策略：`dmPolicy` 与 `groupPolicy`

这两个键在多数渠道上语义一致，是渠道层的第一道门。

**`dmPolicy`——谁能私聊它**：

| 取值 | 行为 | 什么时候用 |
| --- | --- | --- |
| `pairing` | **默认**。陌生人收到配对码，需要你在终端批准 | 绝大多数场景 |
| `allowlist` | 只有 `allowFrom` 里的人能说话，其他人静默忽略 | 名单固定、不想每次批准 |
| `open` | 任何人都能直接指挥它 | **基本不该用** |
| `disabled` | 完全关闭私聊 | 只在群里工作的 bot |

**`groupPolicy`——它进哪些群干活**：

| 取值 | 行为 |
| --- | --- |
| `allowlist` | **默认**。只在显式列出的群里响应 |
| `open` | 任何群都响应 |
| `disabled` | 完全不响应群消息 |

配合 `requireMention`（群里默认 `true`）：不 @ 它就不响应。

::: danger 渠道权限就是工具权限
OpenClaw 的信任模型是"**一个 Gateway 一个信任边界**"。官方原话的意思是：**能给一个启用了工具的 Agent 发消息的每个人，都共享这个 Agent 的全部工具权限。**

翻译成人话：你把 bot 拉进一个 50 人的群、并且配了 `requireMention: false` + `groupPolicy: open`，那这 50 个人**每一个**都能让它在你的机器上执行命令、读你的文件。

`dmPolicy: "open"` 更夸张——全世界任何搜到你 bot 的人都行。

**渠道配置不是"方便性设置"，它是安全边界。** 详见[权限与沙箱](/05-agent/openclaw-security)。
:::

## WhatsApp：能用，但你得知道代价

### 怎么接

WhatsApp 走 Baileys（一个 WhatsApp Web 协议的实现），**只能扫码登录**：

```bash
openclaw channels login --channel whatsapp
```

多账号：

```bash
openclaw channels login --channel whatsapp --account work
```

查状态和登出：

```bash
openclaw channels status
```

```bash
openclaw channels logout --channel whatsapp
```

### 三个必须提前知道的问题

**一、封号风险是真实的。**

Baileys 是**非官方**的 WhatsApp Web 客户端实现。Meta 的检测策略不公开，也不承诺兼容。用它跑自动化，账号被封是一种真实存在的可能性。

**结论**：**用一个单独的号码，不要用你的主号。** 号被封了你损失的是一个 SIM 卡，不是十年的聊天记录和联系人。

**二、远程主机扫码是个真问题。**

登录时会生成一个**实时二维码**，你得用手机上的 WhatsApp 扫它。如果 Gateway 跑在一台没有显示器的云服务器上，你要提前想好怎么把这个码送到手边的手机上：

| 办法 | 问题 |
| --- | --- |
| 终端渲染 ASCII 二维码 | 字体/行高不对就扫不出来 |
| 截图发给自己 | **二维码有有效期，传输过程中可能就过期了** |
| SSH 隧道 + 本地终端 | 相对可靠，推荐 |

推荐做法：先在本地机器上 SSH 到服务器，在**本地终端窗口**里跑登录命令，让二维码直接渲染在你眼前的终端里。别走"截图 → 上传 → 下载 → 扫"这条链，太慢。

**三、一个 Gateway 只能有一个 WhatsApp session。**

官方明确约束：**一台主机上的一个 Gateway 只能控制一个 Baileys session**。要跑多个 WhatsApp 账号，得起多个 Gateway 实例，用 profile 隔离端口和状态目录（见[运维](/05-agent/openclaw-ops)）。

### 访问请求的时限

WhatsApp 侧的 DM 访问请求有两个硬限制：

- **1 小时过期**——用户发起请求后，你得在 1 小时内批准，超时要重来
- **每账号最多 3 个待处理请求**——堆满了新请求就进不来

批准流程跟 Telegram 一样走 `openclaw pairing`。

## 飞书（Lark）

国内团队的首选，官方插件。

### 在飞书开放平台建应用

去 [open.feishu.cn](https://open.feishu.cn) 创建企业自建应用，然后：

1. **拿凭据**：应用凭证页面拿 `App ID`（形如 `cli_xxx`）和 `App Secret`
2. **开事件订阅**：至少要订阅 `im.message.receive_v1`（接收消息）。如果要处理云文档评论，还需要 `drive.notice.comment_add_v1`
3. **申请权限范围**：消息读写相关的 scope，按你要用的能力申请
4. **选连接方式**：**长连接（WebSocket）** 或 Webhook。**推荐长连接**——不需要公网可达的回调地址，省掉一整套内网穿透的麻烦
5. **发布应用**并让管理员审核通过

### 配置

```json5
{
  channels: {
    feishu: {
      accounts: {
        default: {
          appId: "cli_xxxxxxxxxxxx",
          appSecret: "${FEISHU_APP_SECRET}",
        },
      },
      dmPolicy: "pairing",
      groupPolicy: "allowlist",
      groupAllowFrom: ["oc_xxxxxxxxxxxx"],
      requireMention: true,
    },
  },
}
```

登录/初始化：

```bash
openclaw channels login --channel feishu
```

### 飞书特有的配置项

| 键 | 说明 |
| --- | --- |
| `channels.feishu.accounts.<id>.appId` | 开放平台的 App ID |
| `channels.feishu.accounts.<id>.appSecret` | App Secret |
| `channels.feishu.domain` | `feishu`（国内）/ `lark`（国际）/ 自定义 HTTPS 地址 |
| `channels.feishu.connectionMode` | `websocket`（默认）或 `webhook` |
| `channels.feishu.verificationToken` | **仅 webhook 模式**需要 |
| `channels.feishu.encryptKey` | **仅 webhook 模式**、且开了加密时需要 |
| `channels.feishu.allowFrom` | 允许私聊的用户 open_id 列表，格式 `ou_xxx` |
| `channels.feishu.groupAllowFrom` | 允许的群 chat_id 列表，格式 `oc_xxx` |
| `channels.feishu.requireMention` | 群里是否必须 @，默认 `true` |

**ID 前缀是有意义的**：`ou_` 是用户 open_id，`oc_` 是群聊 chat_id。填错位置不会报错，只会静默不生效——这是飞书接入最常见的浪费时间的地方。

国际版（Lark）记得改 domain：

```json5
{ channels: { feishu: { domain: "lark" } } }
```

::: warning 未核实
飞书应用需要申请的**具体权限 scope 名称**（比如 `im:message`、`im:message.group_at_msg` 等）我没有从 OpenClaw 官方文档逐条确认——那份清单在飞书开放平台侧，而且随飞书自己的版本调整。

实操建议：先按最小集申请，跑起来后看日志里的权限报错，缺哪个补哪个。别一次性勾满所有权限。
:::

## 其他渠道速览

| 渠道 | 认证方式 | 值得注意的 |
| --- | --- | --- |
| **Discord** | Bot token | 要在 Developer Portal 开 Message Content Intent，否则收不到消息正文 |
| **Slack** | Bot token，可选 Socket Mode | Socket Mode 不需要公网回调地址，内网部署首选 |
| **Signal** | signal-cli 守护进程 / 容器 | 要额外跑一个服务，运维成本最高的一档 |
| **iMessage** | 原生 imsg（JSON-RPC） | **只能在 macOS 上跑**，需要相应的系统权限 |
| **SMS** | Twilio | 按条计费，适合告警而非对话 |
| **Matrix** | 凭据配置 | 自建同态，隐私敏感场景 |
| **QQ bot / LINE / Zalo** | 各平台官方 bot 机制 | 官方插件，但地区限制各不相同 |
| **微信 / 企业微信** | 社区插件自定义 | 见本页开头的警告 |

装官方插件的通用流程：

```bash
openclaw plugins install clawhub:<plugin-id>
```

```bash
openclaw plugins enable <plugin-id>
```

```bash
openclaw gateway restart
```

## 常见问题

::: details bot 在群里完全没反应
按顺序查这四样：

1. `groupPolicy` 是不是 `allowlist` 而群 ID 没加进去
2. 群 ID 有没有漏负号（Telegram 是 `-100` 开头）
3. `requireMention` 是不是 `true` 而你没 @ 它
4. Telegram 的 privacy mode 是不是还开着（`/setprivacy` → Disable）

看实际收到了什么：

```bash
openclaw channels status
```
:::

::: details 私聊一直只回配对码
配对码要在终端批准，光在聊天里回复没用：

```bash
openclaw pairing list telegram
```

```bash
openclaw pairing approve telegram <CODE>
```

注意配对码有时效，过期了重发一条消息拿新的。
:::

::: details WhatsApp 扫码总是失败或超时
二维码是实时生成的，有效期很短。别走"截图再传输"的路径。

正确做法：SSH 到远程主机后，**在你本地的终端窗口里**直接跑登录命令，让二维码渲染在眼前：

```bash
ssh -t user@gateway-host openclaw channels login --channel whatsapp
```
:::

::: details 想让 Agent 在不同渠道里互相隔离
默认情况下同一个人在不同渠道的对话可能落在同一个会话里。要按"渠道 + 对端"隔离：

```bash
openclaw config set session.dmScope per-channel-peer
```

多用户共用一个 Gateway 时这个必配，否则会串话。
:::

## 接下来

- [Skills 开发](/05-agent/openclaw-skills) — 给它加上你自己的操作规程
- [权限与沙箱](/05-agent/openclaw-security) — **渠道开完必读**，谁能说话 = 谁有工具权限
- [运维](/05-agent/openclaw-ops) — 把 Gateway 装成开机自启的服务
