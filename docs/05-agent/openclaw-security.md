# OpenClaw 权限与沙箱

> **最后实测**：2026-08-31 · **对应版本**：`2026.8.1`

**这是本模块最重要的一章。** 前面几章讲的是怎么让它能干活，这一章讲怎么让它别把你的机器干掉。

先说结论：**OpenClaw 开箱即用时沙箱是关闭的**，Agent 的命令直接以你的用户身份在宿主上执行。如果你已经跟着前几章把模型和渠道接好了，现在请把这一章读完再继续。

## 信任模型：一个 Gateway 一个信任边界

官方的设计假设是 **one-trust-boundary-per-gateway**——一个 Gateway 服务于**一个操作者，或者一群互相信任的人**。

这句原话值得直译过来记住：

> 能给一个启用了工具的 Agent 发消息的每个人，都共享该 Agent 的委派工具权限。

::: danger 这句话的实际含义
它不是在说"权限管理比较宽松"，它是在说：**渠道白名单就是你的权限系统。**

- 你把 bot 拉进一个 20 人的工作群 → 这 20 个人都能让它在你机器上跑命令
- 你把 `dmPolicy` 改成 `open` → 互联网上任何人都可以
- 你批准了一个配对请求 → 你给了那个人一个 shell

**没有"这个人只能用读工具、那个人才能用 exec"这种粒度。** 想要区分权限，你需要的不是更细的 ACL，而是**另一个 Gateway**。

对抗性场景（面向不受信任的公众、多租户）必须完全隔离：独立 Gateway 进程、独立凭据、**最好独立的操作系统用户甚至独立主机**。
:::

好消息是默认值都很保守：

| 默认行为 | 保护了什么 |
| --- | --- |
| Gateway 只绑 `loopback` | 局域网里的其他机器连不上 |
| 即使 loopback 也强制认证 | 本机上的其他进程/用户也要 token |
| 未知 DM 发送者拿到的是配对码，不是回答 | 陌生人不能直接指挥 |
| 群组默认 `allowlist` + `requireMention` | 不会被拉进群就开始干活 |

**这些默认值不要为了图方便去关。** 每一个都是有人踩过坑之后加上的。

## 分层思路：先身份，再范围，最后模型

官方给的顺序，也是你应该动手的顺序：

```
第一层：身份  ── 谁能跟它说话？
                （渠道 dmPolicy / groupPolicy / 配对审批）
                     │
                     ▼
第二层：范围  ── 它能在哪动手？
                （沙箱：在哪执行 · 工具策略：有哪些工具）
                     │
                     ▼
第三层：模型  ── 假设它会被操纵，限制爆炸半径
                （exec 审批 · 模型档位 · 不给危险工具）
```

第三层的前提假设很重要：**假设模型会被提示注入操纵。** 不是"如果"，是"当"。一封邮件、一个网页、一个 issue 正文里都可能藏着给模型的指令。你的防线不能建立在"模型足够聪明不会上当"上。

官方还明确提醒过：**模型档位直接影响提示注入的抵抗力，启用了工具的 Agent 不要用小模型。** 省那点钱不值得。

## 三个独立的控制层（多数教程讲错的地方）

这是本章的核心。很多人把"沙箱"和"权限"混为一谈，然后配了半天发现没起作用。

**它们是三件不同的事，正交，互不替代：**

```
┌──────────────────────────────────────────────────────────────┐
│  1. Sandbox        工具在【哪里】执行                          │
│     agents.defaults.sandbox.*                                │
│     宿主 ←→ 容器                                              │
│     默认：off（不隔离！）                                      │
└──────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────┐
│  2. Tool policy    【哪些】工具存在                            │
│     tools.allow / tools.deny                                 │
│     在模型调用【之前】就生效——被移除的工具模型压根看不见        │
└──────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────────────┐
│  3. Elevated       仅 exec 的【宿主逃逸】                      │
│     tools.elevated.*                                         │
│     让沙箱里的会话为授权发送者在宿主上跑命令                    │
│     不授予任何额外工具                                         │
└──────────────────────────────────────────────────────────────┘
```

一句话记住区别：

| 层 | 回答的问题 | 类比 |
| --- | --- | --- |
| Sandbox | 在**哪**执行 | 你让他在哪个房间干活 |
| Tool policy | 有**哪些**工具 | 你给了他哪些工具 |
| Elevated | 能不能**出去** | 他能不能从那个房间走出来办事 |

关掉沙箱不影响工具策略；工具策略里放行了 `exec` 也不代表它能出沙箱。**三层都要配。**

---

## 第一层：Sandbox —— 工具在哪里执行

### 默认是关的，这必须强调

```json5
{
  agents: {
    defaults: {
      sandbox: {
        mode: "off",   // ← 这是默认值
      },
    },
  },
}
```

::: danger 装完之后 Agent 就在你的用户权限下跑
`sandbox.mode` 默认是 **`off`**。意味着刚装好的 OpenClaw：

- `exec` 直接在宿主上执行，**权限等同于你本人**
- `read` / `write` / `edit` 能碰到你用户能碰的**任何文件**——包括 `~/.ssh/`、浏览器 cookie、其他项目的 `.env`
- 一次成功的提示注入，损失范围就是你整个用户目录

很多"5 分钟跑通 OpenClaw"的教程到接上模型就结束了，**读者以为自己装了个聊天机器人，实际上装了个远程 shell。**

打开沙箱：

```bash
openclaw config set agents.defaults.sandbox.mode all
```

前提是本机有 Docker 或 Podman。**接任何真实数据之前先做这一步。**
:::

### 三种 mode

| 值 | 行为 | 适合 |
| --- | --- | --- |
| `off` | **默认**。全部在宿主执行 | 只有你自己用、且你清楚风险 |
| `non-main` | 主 agent 在宿主，其他 agent 进沙箱 | 主 agent 是你亲自操作的，子 agent 跑不受信任务 |
| `all` | 全部进沙箱 | **推荐的起点** |

### 关键配置项

```json5
{
  agents: {
    defaults: {
      sandbox: {
        mode: "all",
        scope: "agent",              // agent(默认) | session | shared
        backend: "docker",           // docker(默认) | podman | ssh | openshell
        workspaceAccess: "rw",       // none | ro | rw
        docker: {
          image: "openclaw-sandbox:bookworm-slim",
          network: "none",
          readOnlyRoot: true,
          capDrop: ["ALL"],
          memory: "2g",
          cpus: 2,
        },
      },
    },
  },
}
```

| 键 | 取值 | 说明 |
| --- | --- | --- |
| `mode` | `off` / `non-main` / `all` | 默认 `off` |
| `scope` | `agent` / `session` / `shared` | 默认 `agent`——每个 agent 一个容器。`session` 每会话一个（隔离最强，开销最大），`shared` 所有 agent 共用一个（最省，隔离最弱） |
| `backend` | `docker` / `podman` / `ssh` / `openshell` | 默认 `docker`。`ssh` 是"沙箱在另一台机器上" |
| `workspaceAccess` | `none` / `ro` / `rw` | `ro` 只读挂到 `/agent`，`rw` 读写挂到 `/workspace` |

**Docker 后端的默认值都很硬**，这是好事：

| 键 | 默认值 | 含义 |
| --- | --- | --- |
| `image` | `openclaw-sandbox:bookworm-slim` | 官方精简镜像 |
| `network` | `"none"` | **默认没有网络**。容器里 curl 不通任何地址 |
| `readOnlyRoot` | `true` | 根文件系统只读 |
| `capDrop` | `["ALL"]` | 丢弃所有 Linux capability |

其他可用的 docker 子键：`tmpfs`、`gpus`、`binds`、`setupCommand`、`env`、`user`、`memory`、`cpus`，以及三个带 `dangerously` 前缀的开关（下面讲）。

**`network: "none"` 是最容易被随手放开的一个。** 想清楚再开——一旦容器有网，提示注入的后果就从"读你的文件"升级成"把你的文件发出去"。真需要网络的话，考虑只给它一个内部网络加一层出站代理白名单，而不是直接 `bridge`。

### 挂载宿主目录

语法是 `宿主路径:容器路径:ro|rw`：

```json5
{
  agents: {
    defaults: {
      sandbox: {
        docker: {
          binds: [
            "/srv/shared/reference:/reference:ro",
            "/srv/shared/drafts:/drafts:rw",
          ],
          dangerouslyAllowExternalBindSources: true,
        },
      },
    },
  },
}
```

**workspace 之外的路径需要显式打开 `dangerouslyAllowExternalBindSources: true`。** 这个键名里的 `dangerously` 不是装饰——它就是在提醒你，你正在把沙箱外的东西递进去。

默认被封禁的挂载目标：系统路径、Docker socket、凭据目录。**Docker socket 尤其**——挂进去等于容器可以创建特权容器，沙箱直接失效。

### 哪些工具被沙箱，哪些不被

| 状态 | 内容 |
| --- | --- |
| ✅ **被沙箱** | `exec`、`read`、`write`、`edit`、`apply_patch`、`process`，以及可选的沙箱化 browser |
| ❌ **不被沙箱** | **Gateway 进程本身**、通过 `tools.elevated` 放行的工具 |

第二行很关键：**沙箱保护的是 Agent 的工具调用，不是 Gateway。** Gateway 始终跑在宿主上，持有所有渠道凭据和 API Key。如果 Gateway 进程本身被攻破，沙箱一点忙都帮不上。

### 调试命令

```bash
openclaw sandbox list
```

```bash
openclaw sandbox explain --agent <id>
```

`explain` 会告诉你**某个 agent/session 实际生效的沙箱配置是什么**——配置继承和覆盖搞不清时用这个，比对着 JSON 猜快得多。

```bash
openclaw sandbox recreate --all
```

改了镜像或 `setupCommand` 之后需要重建容器。

### 官方自己的免责声明

::: warning 沙箱不是完美的安全边界
这是官方文档的原话直译：

> 这不是一个完美的安全边界，但当模型干蠢事时，它能实质性地限制文件系统和进程访问。

这句话的诚实程度值得赞赏，也值得你认真对待。容器逃逸是存在的，内核漏洞是存在的。沙箱降低的是**事故**的影响面，不是**定向攻击**的可行性。

所以：真正敏感的东西（生产数据库主库凭据、私钥、财务系统）**不要放在 Agent 能触及的任何一层**，无论沙箱开没开。真正的隔离是"根本不给它"，而不是"给了但包了一层"。
:::

---

## 第二层：Tool policy —— 哪些工具存在

### 三个作用域

```json5
{
  tools: {
    // 全局：对所有 agent 生效
    deny: ["gateway", "cron"],

    // 沙箱内单独一套
    sandbox: {
      tools: { allow: ["read", "write", "edit", "exec"] },
    },
  },

  agents: {
    entries: {
      // 按 agent 覆盖
      "untrusted-reader": {
        tools: { allow: ["read", "web_fetch"] },
      },
    },
  },
}
```

| 作用域 | 配置路径 |
| --- | --- |
| 全局 | `tools.allow` / `tools.deny` |
| 沙箱内 | `tools.sandbox.tools.allow` / `.deny` |
| 按 agent | `agents.entries.<id>.tools.allow` / `.deny` |

### 两条规则

| 规则 | 含义 |
| --- | --- |
| **deny 永远赢** | 同时出现在 allow 和 deny 里，结果是拒绝 |
| **allow 非空 = 白名单** | 一旦 `allow` 里有内容，**没列出来的工具全部关闭** |

`allow` 是排他的——这跟很多人的直觉相反。写了 `allow: ["read"]` 不是"额外允许 read"，是"**只**允许 read"。

### 它在模型调用之前就生效了

这是 tool policy 最重要的性质，官方原话的意思是：

> 如果策略移除了某个工具，该轮模型根本收不到这个工具的 schema。

::: warning 这跟"模型自己不用"是两回事
很多人以为工具策略是"模型想调的时候被拦下来"。**不是。** 被策略移除的工具，模型在那一轮**根本不知道它存在**。

这带来两个实际后果：

**好的一面**：这是真正的硬约束。不存在"模型被说服了所以调用了"这种可能——提示注入再高明也没法调用一个它看不见的工具。**这也是为什么 tool policy 比在系统提示词里写"不要用 exec"可靠一个数量级。**

**要注意的一面**：模型不会告诉你"我没有这个工具"，它只会在它能看到的工具里想办法。你 deny 了 `exec`，它可能改用 `write` 写一个脚本文件然后……好在它也调不动执行。但你会看到一些绕路的、看起来莫名其妙的行为，那通常是策略在起作用，不是模型犯傻。

另外：**工具策略不能被 `/exec` 之类的会话内命令覆盖。** 配置说了不给，会话里就要不到。
:::

### 一份务实的 deny 清单

给任何"不完全受信"的 agent（跑自动化任务的、群里共享的、接外部输入的）：

```json5
{
  agents: {
    entries: {
      "auto-worker": {
        tools: {
          deny: ["gateway", "cron", "secrets", "nodes"],
        },
      },
    },
  },
}
```

| 工具 | 为什么危险 |
| --- | --- |
| `gateway` | 能改 Gateway 自身配置——**包括把沙箱关掉、把权限放开** |
| `cron` | 能装定时任务，实现持久化驻留 |
| `secrets` | 直接读凭据 |
| `nodes` | 操作已连接的边缘设备（摄像头、定位…） |

**`gateway` 工具排第一位。** 它是整个权限体系的自举漏洞：一个能调 `gateway` 工具的 Agent，可以把你上面配的所有东西全改掉。

---

## 第三层：Elevated —— 仅 exec 的宿主逃逸

沙箱开了之后会遇到一个真实需求：某些命令确实得在宿主上跑（重启服务、访问宿主的 Docker、读某个不该挂进容器的路径）。

`tools.elevated` 就是这个口子：

```json5
{
  tools: {
    elevated: {
      enabled: true,
      allowFrom: {
        telegram: ["123456789"],
        feishu: ["ou_xxxxxxxxxxxx"],
      },
    },
  },
}
```

它让**沙箱里的会话**为 `allowFrom` 里列出的授权发送者在**宿主**上执行命令。

三个必须记住的性质：

| 性质 | 含义 |
| --- | --- |
| **只影响 exec** | **不授予任何额外工具**。deny 掉的工具还是没有 |
| **按发送者授权** | 粒度是"谁发的消息"，不是"哪个 agent" |
| **creator 角色的沙箱拒绝 elevated** | 要求 creator 角色的沙箱会拒绝 elevated 执行 |

**这是整套体系里唯一一个"从沙箱里出来"的合法通道，所以 `allowFrom` 里的每一个 ID 都要当成"我给了这个人宿主 shell"来对待。**

---

## exec 审批：五种模式

即使不开沙箱，`tools.exec.mode` 也能给你一层保护。

| 模式 | 行为 | 适合 |
| --- | --- | --- |
| `deny` | 完全禁止宿主 exec | 不需要执行能力的 agent |
| `allowlist` | 只跑白名单里的命令，**未命中静默拒绝** | 固定几个运维命令的场景 |
| `ask` | 白名单直接跑，未命中**问你** | **推荐的日常默认** |
| `auto` | 白名单直接跑，未命中先走自动审查，再回退人工审批 | 量大、想少被打扰 |
| `full` | 无提示直接跑 | 只在完全隔离的一次性环境里 |

```bash
openclaw config set tools.exec.mode ask
```

### 常用的 `tools.exec` 配置项

| 键 | 默认 | 说明 |
| --- | --- | --- |
| `mode` | — | 上表五种 |
| `host` | `auto` | 在哪执行：`auto` / `sandbox` / `gateway` / `node` |
| `timeoutSeconds` | `1800` | 单条命令超时 |
| `node` | — | `host: "node"` 时指定哪个节点 |
| `notifyOnExit` | `true` | 后台会话结束时通知 |
| `approvalRunningNoticeMs` | `10000` | 审批等待多久后提示 |
| `strictInlineEval` | `false` | 收紧内联解释器求值 |
| `commandHighlighting` | `false` | 审批提示里高亮命令 |
| `pathPrepend` | — | 前置到 `PATH` 的目录列表 |
| `safeBins` | — | 仅接受 stdin 的安全二进制配置 |
| `safeBinTrustedDirs` | `/bin`, `/usr/bin` | 安全二进制的可信目录 |
| `safeBinProfiles` | — | 逐个安全二进制的 argv 策略 |
| `reviewer.model` | — | `auto` 模式下自动审查用的模型 |
| `reviewer.timeoutMs` | `30000` | 审查超时 |
| `applyPatch.enabled` | `true` | 结构化多文件编辑 |
| `applyPatch.workspaceOnly` | `true` | **补丁只能写 workspace 内**——别关 |

`auto` 模式的 `reviewer.model` 值得单独说：它是**让另一个模型来审查这条命令该不该跑**。这个设计很实用，但记住审查者也是模型，也会被绕过。它是降低打扰频率的工具，不是替代人工审批的安全边界。

### 审批只能收紧，不能放松

::: warning 生效策略取两者中更严的
批准一条命令**不会**让它突破配置里的限制。实际生效的策略是 `tools.exec.*` 与审批默认值中**更严格**的那一个。

也就是说：你配了 `mode: "allowlist"`，那么无论你在审批弹窗里点多少次"允许"，白名单之外的命令仍然跑不了。审批流程只能在配置允许的范围内**进一步收紧**，永远不能放松。

这个设计很重要——它意味着**配置文件是权威**，人在疲劳状态下的点击不会侵蚀你精心设置的边界。
:::

### 审批绑定：一个很少见的好设计

批准一次宿主执行时，这次批准会被绑定到：

- 精确的 **argv**（不是命令名，是完整参数）
- **cwd**（工作目录）
- **env 绑定**
- **固定的可执行文件路径**（不是 PATH 里的名字）

对 shell 脚本和直接的解释器调用，还会额外绑定一个**具体的本地文件操作数**。官方原话的意思是：

> 如果该文件在批准之后、执行之前发生了变化，则拒绝执行，而不是执行漂移后的内容。

**这防的是一类很阴险的攻击**：Agent 让你批准 `bash ./deploy.sh`，你看了一眼脚本内容觉得没问题，点了批准；然后在执行之前，脚本内容被改掉了。有了文件绑定，改动会导致执行被拒绝，而不是默默执行新内容。

同样的道理，`PATH` 里插一个假的 `git` 也没用——绑定的是可执行文件的**绝对路径**。

## 审计与加固清单

先跑审计：

```bash
openclaw security audit
```

然后逐条对照：

| # | 检查项 | 命令 / 配置 |
| --- | --- | --- |
| 1 | 沙箱开了吗 | `agents.defaults.sandbox.mode` ≠ `off` |
| 2 | 沙箱容器没有网络 | `sandbox.docker.network: "none"` |
| 3 | exec 不是 `full` | `tools.exec.mode` = `ask` 或更严 |
| 4 | 危险工具已 deny | `tools.deny` 含 `gateway`、`cron`、`secrets` |
| 5 | Gateway 只绑 loopback | `gateway.bind: "loopback"` |
| 6 | 非 loopback 绑定必须开认证 | `gateway.auth.mode` ≠ `none` |
| 7 | 渠道不是 `open` | `dmPolicy` = `pairing` 或 `allowlist` |
| 8 | 多用户会话隔离 | `session.dmScope: "per-channel-peer"` |
| 9 | 配置目录权限 | `chmod 700 ~/.openclaw` + 敏感文件 600 |
| 10 | 模型档位够高 | 启用工具的 agent 不用小模型 |
| 11 | 远程访问走 Tailscale 而非裸 LAN | 见[运维](/05-agent/openclaw-ops) |
| 12 | 没挂 Docker socket / 凭据目录进沙箱 | 检查 `sandbox.docker.binds` |

第 8 项补一句：

```bash
openclaw config set session.dmScope per-channel-peer
```

多人共用一个 Gateway 时，不配这个会导致不同人的对话落进同一个会话——既是隐私问题，也是权限问题（A 的上下文可能影响 B 的请求）。

第 9 项：

```bash
chmod 700 ~/.openclaw
```

`~/.openclaw/` 里有 API Key、渠道 token、会话历史。默认权限在多用户机器上可能是可读的。

## 一份可以抄的安全基线

```json5
// ~/.openclaw/openclaw.json
{
  agents: {
    defaults: {
      sandbox: {
        mode: "all",
        scope: "agent",
        backend: "docker",
        workspaceAccess: "rw",
        docker: {
          network: "none",
          readOnlyRoot: true,
          capDrop: ["ALL"],
          memory: "2g",
          cpus: 2,
        },
      },
    },
    entries: {
      // 接外部输入的 agent，权限收到最小
      "public-facing": {
        tools: { allow: ["read", "web_fetch"] },
        sandbox: { mode: "all", workspaceAccess: "ro" },
      },
    },
  },

  tools: {
    deny: ["gateway", "cron", "secrets", "nodes"],
    exec: {
      mode: "ask",
      timeoutSeconds: 600,
      applyPatch: { workspaceOnly: true },
    },
    elevated: {
      enabled: false,   // 确实需要时再开，并严格列 allowFrom
    },
  },

  gateway: {
    bind: "loopback",
    auth: { mode: "token" },
  },

  session: {
    dmScope: "per-channel-peer",
  },
}
```

改完验证：

```bash
openclaw security audit
```

## 常见问题

::: details 开了沙箱之后 Agent 说"命令找不到"
沙箱镜像是精简的（`bookworm-slim`），很多工具没有。三个解法：

1. 用 `sandbox.docker.setupCommand` 在容器启动时装
2. 换一个自己构建的、预装好工具的镜像
3. 确实必须在宿主跑的，走 `tools.elevated`

不要因为这个就把沙箱关掉。
:::

::: details 沙箱里访问不了网络
这是**默认行为**——`network: "none"`。

真需要的话改成 `bridge`，但请先想清楚：容器有网之后，一次提示注入就能把你 workspace 里的东西发到任意地址。更好的做法是给一个受限的内部网络加出站白名单。
:::

::: details 配置改了但某个 agent 行为没变
`agents.entries.*` 会覆盖 `defaults`。用这个看实际生效值：

```bash
openclaw sandbox explain --agent <id>
```

工具策略同理——记住 deny 永远赢，且 allow 非空即白名单。
:::

::: details 想给不同的人不同的权限
**做不到**，这是设计使然（一个 Gateway 一个信任边界）。

要区分权限就跑**多个 Gateway**，各自独立配置、独立凭据、独立状态目录，最好独立 OS 用户。见[运维 · 多实例隔离](/05-agent/openclaw-ops)。
:::

## 接下来

- [运维](/05-agent/openclaw-ops) — 多实例隔离、远程访问的安全规则
- [模块 6 · MCP 安全](/06-mcp/security) — 接入外部 MCP server 时的同类问题
- [模块 9 · 生产化](/09-production/) — 日志、审计、事故响应
