# 组网：让机器互相看见

> **最后实测**：2026-08-31 · **对应版本**：Tailscale 文档 `2026-07-30` 校验版 · cloudflared `2026.7.3`

多机编排的第一个技术门槛不是派发，是**寻址**：中枢得知道怎么连上 worker，worker 得知道怎么回报结果。这一章解决这个问题。

结论先给：**用 Tailscale**。其余方案在特定场景下有用，但对本手册的目标形态（几台自己的机器，散在家里/公司/云上），Tailscale 是省事和安全的交集。

## 先说清楚：为什么不能直接开公网端口

最直觉的做法是路由器上做端口映射，把 worker 的 18789 端口转出去，中枢直接连公网 IP。**不要这么做。**

```
       公网                        你以为的
        │                    ┌──────────────────┐
        ▼                    │  只有我知道地址   │
  ┌──────────┐               │  应该没人会扫到   │
  │ 你的路由器 │               └──────────────────┘
  │  :18789  │
  └────┬─────┘                     现实
       │                    ┌──────────────────────────┐
       ▼                    │ Shodan/Censys 全网端口扫描 │
  ┌──────────┐              │ 从开放到被扫到 = 几分钟     │
  │ worker   │◀─────────────│ 自动化爆破 24 小时不停     │
  │ Gateway  │   任何人      └──────────────────────────┘
  └──────────┘
```

四条具体的理由，按严重程度排：

| 理由 | 说明 |
| --- | --- |
| **1. 这个端口后面是一台能执行命令的机器** | 普通 Web 服务被打穿，损失是数据；Agent Gateway 被打穿，攻击者拿到的是**你机器上的 shell**。这两者的爆炸半径差一个数量级 |
| **2. 认证是你自己配的，配错的概率不低** | `bind: 0.0.0.0` 加上 `auth.mode: "none"` 就是一个开放的 RCE 接口。这个组合在教程里出现的频率高得吓人 |
| **3. 明文流量** | OpenClaw 的 `ws://` 在公网上直接被规则拒绝（见下文），你要么配证书，要么走隧道——那还不如一开始就走隧道 |
| **4. 家宽 IP 会变，NAT 会变** | 你还得再搭一套 DDNS。工程量并不比装 Tailscale 小 |

::: danger 这条是本模块的红线
**任何一台跑 Agent 运行时的机器，都不应该有一个直接面向公网的监听端口。**

你要建的系统能改文件、跑命令、发消息、花钱。把这套东西的入口开在公网上，等于在门口挂一把钥匙然后指望没人发现。

正确的形态是：**所有机器加入一个私有的覆盖网络（overlay network），彼此可见，对公网完全不可见。** 这就是 Tailscale 干的事。
:::

## 方案对比

| 方案 | 类型 | 打洞 | 自建控制面 | 上手难度 | 适合 |
| --- | --- | --- | --- | --- | --- |
| **Tailscale** | WireGuard 覆盖网 | ✅ 自动 | 官方托管（Headscale 可自建） | ⭐ 最低 | **本手册的推荐** |
| **NetBird** | WireGuard 覆盖网 | ✅ 自动 | ✅ 可完全自建 | ⭐⭐ | 不接受第三方控制面，但想要同样体验 |
| **ZeroTier** | 自研 L2 覆盖网 | ✅ 自动 | 可自建 moon/controller | ⭐⭐ | 需要二层网络语义（广播、非 IP 协议） |
| **Cloudflare Tunnel** | 出站隧道 | 不适用 | 托管 | ⭐⭐ | **对外**暴露服务（webhook 入口） |
| **frp** | 反向代理 | 不适用 | 需要一台公网 VPS | ⭐⭐⭐ | 已有公网机器、只想转几个端口 |
| **WireGuard 自建** | 点对点 VPN | ❌ 要自己解决 | 全自建 | ⭐⭐⭐⭐ | 你确实想自己管密钥和路由 |

存活情况（2026-08-31 用 GitHub API 核实）：

| 项目 | 归档 | 最近推送 |
| --- | --- | --- |
| `tailscale/tailscale` | 否 | 2026-08-30 |
| `netbirdio/netbird` | 否 | 2026-08-31 |
| `zerotier/ZeroTierOne` | 否 | 2026-08-03 |
| `cloudflare/cloudflared` | 否 | 2026-08-31 |
| `fatedier/frp` | 否 | 2026-08-29 |

都活着，选型不用担心停更。差别在心智负担。

## Tailscale：主线方案

### 它解决了什么

```
  没有覆盖网时                        有了 Tailscale

  中枢（公司网络）                     中枢  100.x.x.1  hub.tailnet-xxxx.ts.net
     │                                 │
     │ ✗ 打不通 NAT                     │ ✅ 直连（打洞失败自动走 DERP 中继）
     ▼                                 ▼
  worker（家里，运营商 NAT）           worker 100.x.x.2  gpu-01.tailnet-xxxx.ts.net
     │                                 │
     │ ✗ IP 每天变                      │ ✅ IP 和域名永远不变
     ▼                                 ▼
  worker（云上，有公网但不敢开）        worker 100.x.x.3  cloud-01.tailnet-xxxx.ts.net
```

每台装了 Tailscale 的机器拿到一个 `100.64.0.0/10` 网段的稳定地址，和一个稳定的 MagicDNS 域名。**这些地址只有你的 tailnet 内部可达，公网上完全不存在。**

### 安装与上线

Linux 一行装：

```bash
curl -fsSL https://tailscale.com/install.sh | sh
```

macOS 有两个变体（App Store 版和独立版），CLI 位置不同。**App Store 版的 CLI 藏在应用包里**：

```bash
alias tailscale="/Applications/Tailscale.app/Contents/MacOS/Tailscale"
```

独立版可以在客户端设置里安装 CLI 集成（需要 macOS Ventura 13.0 以上），装完就是 `/usr/local/bin/tailscale`。

连接：

```bash
tailscale up
```

第一次会给一个 URL 让你去浏览器登录。登完这台机器就在 tailnet 里了。

看谁在线：

```bash
tailscale status
```

输出五列：Tailscale IP、机器名、设备属主邮箱、操作系统、连接状态。第五列的 `direct` 表示打洞成功直连，`relay` 表示走了 DERP 中继（带城市码如 `nyc` / `fra` / `tok` / `syd`）。

看到 `relay` 不一定是坏事：它只是意味着两台机器没能建立直连，流量绕道 Tailscale 的中继服务器，功能完全正常，只是延迟高一些、带宽受限。对 Agent 编队来说派发的是几 KB 的 JSON，走中继毫无感觉。真要争取直连，用 `tailscale netcheck` 诊断——通常是某一端的 UDP 被防火墙挡了。

脚本化上线（装 worker 时必用）：

```bash
tailscale up --auth-key=tskey-auth-xxxxxxxxxxxx
```

auth key 在管理后台的 Keys 页面生成。要点：

| 项 | 说明 |
| --- | --- |
| **One-off / Reusable** | 一次性 key 用完即废；可复用 key **一旦泄露非常危险**，官方建议放进密钥保管服务 |
| **有效期** | 1–90 天，不指定则默认 90 天上限 |
| **Ephemeral** | 设备离线后自动从 tailnet 移除，适合容器和临时 worker |
| **Pre-approved** | 开了设备审批时，用这个 key 上线的设备自动通过 |
| **Tags** | 用这个 key 上线的设备自动带上指定的 tag（见下文） |

::: warning auth key 过期不等于设备掉线
auth key 到期后，**已经用它上线的设备仍然有效**，直到设备自己的 node key 过期（默认 180 天）。

反过来说，**node key 到期会让 worker 突然失联**，而且症状是"昨天还好好的今天连不上了"。给 worker 打上 tag 可以解决这个问题：**带 tag 的设备默认关闭 key expiry**。
:::

### MagicDNS：别记 IP

MagicDNS 给每台设备一个域名，格式是 `<机器名>.<tailnet 名>.ts.net`：

```
   gpu-01  .  tailnet-abcd  .  ts.net
     │            │              │
   机器名      你的 tailnet 名   固定后缀
```

2022-10-20 之后创建的 tailnet 默认开启。开了之后 Tailscale 会自动往系统里加搜索域，所以下面两条等价：

```bash
ping gpu-01
```

```bash
ping gpu-01.tailnet-abcd.ts.net
```

**在编队里请一律用完整的 `.ts.net` 域名**，理由见下一节。改机器名会自动改 DNS 记录，所以给 worker 起名要有规则——`gpu-01`、`mac-mini`、`hub` 这种，别用默认的主机名。

另有一个会浪费你半小时的坑：**macOS 上 `host` 和 `nslookup` 查不到 MagicDNS 名字**，因为这两个工具绕过了系统 DNS 解析。`ping gpu-01` 能通但 `host gpu-01` 失败——这不是网络问题，别顺着这条线索排查。验证解析用 `ping` 或直接 `curl`。

### `.ts.net` 为什么对 OpenClaw 特别重要

这是本章和模块 5 的接点，**必须记住**：

[OpenClaw 的远程连接规则](/05-agent/openclaw-architecture)明确限制了明文 `ws://` 的目标范围——**只允许 loopback、RFC1918 私网地址（`10.x` / `172.16-31.x` / `192.168.x`）、以及 `.ts.net` 主机**。公网地址必须用 `wss://`。

也就是说：

```json5
// ✅ 直接可用，不需要证书
{
  gateway: {
    mode: "remote",
    remote: {
      transport: "direct",
      url: "ws://gpu-01.tailnet-abcd.ts.net:18789",
      token: "your-token",
    },
  },
}
```

**Tailscale 是唯一一个能让你跳过 TLS 配置、又不违反 OpenClaw 安全策略的组网方案。** 换成 frp 转出来的公网地址，你就得自己搞证书；换成 Cloudflare Tunnel，你得用 `wss://` 走它的边缘。

这一条本身就足以让 Tailscale 成为首选。

### ACL：把权限收窄

默认策略是 **tailnet 内全通**——任何设备能连任何设备的任何端口。够用，但不该是终态。

Tailscale 的访问控制写在 **tailnet policy file** 里，huJSON 语法，在管理后台的 Access controls 页面编辑（也支持 GitOps 和 API）。四条性质要先理解：

| 性质 | 含义 |
| --- | --- |
| **默认拒绝** | 规则里没写的就是不通。但**`acls` 段整个缺失时**，Tailscale 套用"全通"默认策略 |
| **有方向** | 允许 A → B 不等于允许 B → A |
| **本地执行** | 规则下发到每台设备，由设备自己执行，不经过 Tailscale 协调服务器 |
| **不管局域网** | ACL 不影响设备访问自己所在物理局域网的能力 |

编队的最小策略骨架：给中枢和 worker 分别打 tag，只开必要的端口。

先定义 tag 的属主：

```json
{
  "tagOwners": {
    "tag:hub":    ["you@example.com"],
    "tag:worker": ["you@example.com"]
  }
}
```

再写访问规则：

```json
{
  "acls": [
    { "action": "accept", "src": ["tag:hub"],    "dst": ["tag:worker:18789,22"] },
    { "action": "accept", "src": ["tag:worker"], "dst": ["tag:hub:5678"] },
    { "action": "accept", "src": ["autogroup:member"], "dst": ["tag:hub:5678"] }
  ]
}
```

三条规则的含义：中枢能连 worker 的 Gateway 端口和 SSH；worker 能连中枢的 n8n（回报用）；你本人（tailnet 成员）能开中枢的 n8n 界面。**worker 之间互相不通**——这正是[拓扑设计](/08-fleet/topology)里"控制爆炸半径"那条的落地。

给机器打 tag：

```bash
sudo tailscale login --advertise-tags=tag:worker
```

::: warning tag 会顶掉用户身份，且有几条硬限制
- 打了 tag 的设备**不再属于某个用户**，用户被删除时设备不会跟着消失（这正是给服务器用 tag 的理由）
- **不能给设备清空所有 tag**，带 tag 身份的设备至少要有一个 tag
- **用 auth key 上线的设备不能用 `--advertise-tags=` 摘掉 tag**，只能重新生成一个带新 tag 的 key
- **带 tag 的设备只能 SSH 到同样带 tag 的设备**，SSH 不到用户身份的设备
- 多个 tag 是**并集**不是交集——不能写"同时有 `tag:prod` 和 `tag:gpu` 的机器"这种规则，要这个语义就用组合 tag `tag:prod-gpu`

改 ACL 之前先在后台的 policy 编辑器里跑一下 tests，写错会把自己关在门外。
:::

### `tailscale serve`：给服务一个 HTTPS 地址

`tailscale serve` 把本机的一个本地端口以 **tailnet 内可访问的 HTTPS 地址**暴露出来：

```bash
tailscale serve 3000
```

它会打印出访问地址，形如 `https://gpu-01.tailnet-abcd.ts.net`，把请求代理到 `http://127.0.0.1:3000`。前台运行，Ctrl+C 退出。

三个关键性质：

| 性质 | 说明 |
| --- | --- |
| **需要开 HTTPS 证书** | tailnet 必须启用 HTTPS 证书功能。没开时 `tailscale serve` 会引导你去网页确认开启 |
| **ACL 照常生效** | Serve 出来的服务同样受访问规则约束，不是绕过 ACL 的后门 |
| **域名固定** | 只能是 `<机器名>.<tailnet>.ts.net`，不能自定义 |

**Serve 会往后端请求里加身份头**，这是它最有价值的地方：

| 头 | 内容 |
| --- | --- |
| `Tailscale-User-Login` | 请求者登录名，如 `alice@example.com` |
| `Tailscale-User-Name` | 显示名 |
| `Tailscale-User-Profile-Pic` | 头像 URL（如果 IdP 提供） |

Serve 会**主动剥掉**入站请求里已有的同名头，防止伪造。含非 ASCII 字符时可能用 RFC2047 的 "Q" 编码。

::: danger 用身份头做鉴权时，后端必须只监听 localhost
官方明确警告了这一点：如果你的服务同时监听在 `0.0.0.0`，**任何能直接访问该端口的人都可以自己编一个 `Tailscale-User-Login` 头**，绕过整套身份验证。

只监听 `127.0.0.1`，把篡改面缩小到"同一台机器上的其他进程"。

另外注意：**从 tagged 设备发出的流量不会填充这些身份头**——你的 worker 是 tagged 的，它调中枢时这些头是空的，别把它们当成必填字段。
:::

`tailscale funnel` 是 Serve 的公网版本（把服务开放到互联网）。**编队里别用它。** 唯一的合理场景是给外部服务（比如 GitHub webhook）一个回调地址，而那件事 Cloudflare Tunnel 做得更好。

还有一条容易误解的限制：**同一个端口不能同时 serve 和 funnel**。最后一次配置该端口的命令决定它的性质——最后跑的是 `serve` 就完全私有，最后跑的是 `funnel` 就完全公开。别指望"内网走 serve、公网走 funnel"这种混合。

## 备选方案

### NetBird：想要自建控制面时

同样是 WireGuard 覆盖网，体验和 Tailscale 高度相似，区别是**控制面可以完整自建**。如果"我的设备拓扑不能存在第三方"是硬约束，选它。

代价：你要自己运维一个管理服务和一个信令服务，出问题时没人替你兜底。

Tailscale 本身也有自建控制面的选项——社区实现 **Headscale**，但它不是官方产品，功能覆盖度和更新节奏都要自己评估。

### ZeroTier：需要二层语义时

ZeroTier 提供的是**虚拟二层网络**，能跑广播、组播和非 IP 协议。这个特性对编队没用（我们只需要 TCP 到某个端口），但如果你还有别的需求（比如让远程机器看起来在同一个局域网里做设备发现），它有价值。

对本手册的场景，**它的复杂度不换来任何好处**。

### Cloudflare Tunnel：对外暴露的正确姿势

方向相反的工具：Tailscale 让**你的机器互相看见**，Cloudflare Tunnel 让**公网服务能找到你的中枢**。

编队里的典型用途是给 n8n 一个公网 webhook 地址——Telegram、GitHub、各种 SaaS 的回调都需要能从公网打进来。

```
   Telegram / GitHub / SaaS
            │
            ▼  https://hook.yourdomain.com
   ┌──────────────────┐
   │ Cloudflare 边缘  │
   └────────┬─────────┘
            │  出站隧道（机器不开任何入站端口）
            ▼
   ┌──────────────────┐
   │ 中枢：cloudflared │──▶ 127.0.0.1:5678（n8n）
   └──────────────────┘
```

关键点：**cloudflared 是从你的机器主动向外建连接的**，所以本机不需要开任何入站端口，也不需要公网 IP。

实测 `2026.7.3` 的命令序列：

```bash
cloudflared tunnel login
```

```bash
cloudflared tunnel create my-first-tunnel
```

```bash
cloudflared tunnel route dns my-first-tunnel hook.yourdomain.com
```

```bash
cloudflared tunnel run my-first-tunnel
```

需要一个托管在 Cloudflare 的域名。搭配 **Cloudflare Access** 可以在边缘做身份校验，让只有你能访问 n8n 的 UI，而 webhook 路径单独放行。

::: tip 推荐的组合拳
**Tailscale 管内部（中枢 ↔ worker），Cloudflare Tunnel 管外部（公网 → 中枢的 webhook）。**

这两个不冲突，职责正交，都不需要开一个入站端口。这是本模块建议的标准组网形态，[完整案例走通](/08-fleet/case-study)里用的就是它。
:::

### frp：已有公网 VPS 时

`frps` 装在公网服务器上，`frpc` 装在内网机器上，把内网端口反向代理出去。原理简单、资源占用小、配置直白。

问题在于：**它只是把端口转出去，认证和加密都要你自己在应用层解决**。转出来的地址是公网地址，OpenClaw 会拒绝对它使用明文 `ws://`。而且你已经有一台公网 VPS 了——那台机器为什么不直接跑 Tailscale 当中枢？

**结论：除非你已经在用 frp 且不想换，否则没有理由为编队新引入它。**

### WireGuard 自建：知道自己在干什么时

Tailscale 和 NetBird 的底层都是 WireGuard。自己裸配的收益是完全掌控，代价是：密钥分发要自己做、NAT 穿透要自己解决（多数情况下解决不了，得有一台有公网 IP 的机器做中转）、加机器要改所有机器的配置。

**三台机器以内还能忍，五台以上就是自找麻烦。**

## 组网之后的验证清单

装完别急着往下走，逐条确认：

| 检查 | 命令 / 方法 | 期望 |
| --- | --- | --- |
| 所有机器都在线 | `tailscale status` | 每台都列出来了 |
| 中枢能解析 worker 域名 | `ping gpu-01.tailnet-abcd.ts.net` | 通 |
| 中枢能连 worker 的 Gateway | `curl -fsS http://gpu-01.tailnet-abcd.ts.net:18789/healthz` | 返回健康信息 |
| worker 能连中枢的 n8n | 在 worker 上 `curl -I http://hub.tailnet-abcd.ts.net:5678` | 有响应 |
| 公网连不上 worker | 用手机流量（关 Tailscale）访问 worker 的公网 IP:18789 | **连不上** |
| ACL 生效 | worker 之间互相 `curl` | **不通**（如果你按上面的 ACL 配了） |

最后一条最重要。**验证"连不上"比验证"连得上"更值得花时间**——前者是安全边界，后者只是功能。

::: details Gateway 的 healthz 返回了，但 OpenClaw CLI 连不上
先确认三件事，顺序别乱：

1. **Gateway 的 `bind` 改了吗**。默认是 `loopback`，只有本机能连。要让 tailnet 里的其他机器连上，需要改绑定或者用 `tailscale serve` 代理。官方建议**优先用 Tailscale Serve 而不是裸的 LAN 绑定**。
2. **token 传了吗**。`--url` 参数**不会**复用配置文件或环境变量里的凭据，必须同时显式传 `--token`（见[OpenClaw 运维](/05-agent/openclaw-ops)）。
3. **URL 用的是 `.ts.net` 域名还是 `100.x` 的 IP**。两者都在允许列表里（`100.64.0.0/10` 不是 RFC1918，但 `.ts.net` 域名一定被允许），**用域名更稳**。
:::

::: details 打洞失败，全部走 relay，延迟很高
```bash
tailscale netcheck
```

看 UDP 是否可用、能到哪些 DERP 区域。常见原因：某一端的防火墙禁了出站 UDP、运营商是对称 NAT（CGNAT）、公司网络只放行 443。

务实的处理：**先确认这真的构成问题**。派发 JSON 走中继完全无感。真要解决，最有效的一招是让其中一台有公网 IP 的机器（比如你的云服务器）留在直连可达的位置，其余机器和它打洞通常能成。
:::

::: details 想让 worker 只有出站、不接受任何入站连接
```bash
tailscale up --shields-up
```

`--shields-up` 阻断其他设备发起的入站连接。**注意这会让"推"模式失效**——中枢没法主动调用它了。开了这个就必须走"拉"模式（worker 轮询中枢取任务），见[任务派发模式](/08-fleet/dispatch)。

对于放在不完全信任的网络里（比如公司电脑、朋友家的机器）的 worker，这是个合理的取舍。
:::

## 接下来

- [远程执行](/08-fleet/remote-exec) — 机器能互相看见之后，怎么让它们干活
- [指挥中枢设计](/08-fleet/command-center) — 中枢该放什么
- [OpenClaw 运维 · 远程访问](/05-agent/openclaw-ops) — Gateway 侧的三种远程接法
- [模块 9 · 安全加固](/09-production/security) — 组网只是第一层防线
