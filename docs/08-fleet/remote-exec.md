# 远程执行：SSH、Ansible，以及它们为什么不够

> **最后实测**：2026-08-31 · **对应版本**：OpenSSH `10.2p1`

机器互相看见之后，下一步是让它们干活。这一章讲两套成熟的远程执行工具，然后讲一件更重要的事：**为什么有了它们，你还是需要 Agent 层。**

先把结论摆出来：

```
   SSH / Ansible                       Agent 派发
   ─────────────                       ──────────
   "在 gpu-01 上跑 npm test"           "看一下 gpu-01 上的构建为什么挂了"
        │                                   │
        ▼                                   ▼
   你已经知道该跑什么命令               你只知道要达成什么结果
   结果是确定的（退出码 + 输出）         过程是它自己规划出来的
   失败了你得自己想下一步               失败了它自己换个思路再试
```

**两者不是替代关系，是叠加关系。** 编队的最底层依然是 SSH——你得先能装软件、能看日志、能重启服务。Agent 层跑在它上面。

## SSH：一切的地基

### 密钥：先把免密做对

生成一对 ed25519 密钥（比 RSA 短、快、够安全）：

```bash
ssh-keygen -t ed25519 -C "hub@fleet" -f ~/.ssh/id_fleet
```

推到目标机器：

```bash
ssh-copy-id -i ~/.ssh/id_fleet.pub jarvis@gpu-01.tailnet-abcd.ts.net
```

`ssh-copy-id` 做的事就是把公钥追加到对方的 `~/.ssh/authorized_keys`，并修好权限。没有这个命令时手动追加也行，但**权限必须对**：`~/.ssh` 是 `700`，`authorized_keys` 是 `600`，否则 sshd 会拒绝使用它（且默认日志里不一定说清楚原因）。

::: danger 编队的 SSH key 要单独一把，而且要限制它能干什么
中枢上那把 key 是整个编队的万能钥匙。一旦中枢被攻破（或者被提示注入诱导去读了 `~/.ssh/`），攻击者拿到的是**所有 worker 的登录权限**。

三条务实的收敛手段：

1. **专用密钥**：编队用 `id_fleet`，别复用你日常那把 `id_ed25519`
2. **在 `authorized_keys` 里加限制项**：`from="100.64.0.0/10"` 限制来源网段、`command="..."` 强制只能跑指定命令、`no-port-forwarding,no-agent-forwarding,no-X11-forwarding,no-pty` 关掉不需要的能力
3. **别开 agent forwarding**：`ForwardAgent yes` 意味着你 SSH 到的那台机器上的 root 可以借用你的 key 去连别的机器

爆炸半径的完整讨论见[拓扑设计 · 坑五](/08-fleet/topology)和[模块 9 · 安全加固](/09-production/security)。
:::

`authorized_keys` 里带限制的一行长这样：

```
from="100.64.0.0/10",no-port-forwarding,no-agent-forwarding,no-pty,command="/usr/local/bin/fleet-runner" ssh-ed25519 AAAA... hub@fleet
```

`command=` 是很强的一招：**不管客户端请求执行什么命令，实际跑的永远是这一条**，原始命令放在环境变量 `SSH_ORIGINAL_COMMAND` 里由你的脚本自己决定要不要用。想做"只允许中枢触发指定几种任务"的白名单，这是最省事的实现。

### `~/.ssh/config`：别在命令行里堆参数

```
Host gpu-01
    HostName gpu-01.tailnet-abcd.ts.net
    User jarvis
    IdentityFile ~/.ssh/id_fleet
    IdentitiesOnly yes
    ServerAliveInterval 30
    ServerAliveCountMax 3
```

几个值得解释的：

| 配置项 | 为什么要写 |
| --- | --- |
| `IdentitiesOnly yes` | 只用指定的那把 key。不写的话 ssh-agent 里所有 key 会挨个试，key 多了会先撞上服务端的**认证尝试次数上限**然后失败——症状是"明明有正确的 key 却被拒绝" |
| `ServerAliveInterval` / `ServerAliveCountMax` | 30 秒发一次心跳，连续 3 次没响应就断开。**长跑任务的连接被 NAT/防火墙悄悄回收**是最常见的"任务跑到一半没了" |
| `BatchMode yes` | 禁用所有交互提示（密码、host key 确认）。**脚本和自动化里必开**——否则一个没见过的 host key 会让你的自动化卡在那里等一个永远不会来的回车 |

`BatchMode` 放在具体 Host 下，或者在调用时临时传：

```bash
ssh -o BatchMode=yes gpu-01 'uptime'
```

### 连接复用：ControlMaster

每次 SSH 都要重新做 TCP 握手 + 密钥协商。派发脚本里连续跑十条命令，就是十次完整握手。**ControlMaster 让后续连接复用第一条的通道**，省掉握手。

写进 `~/.ssh/config`：

```
Host *
    ControlMaster auto
    ControlPath ~/.ssh/cm/%C
    ControlPersist 10m
```

三个参数的准确语义（`ssh_config(5)` 实测确认）：

| 参数 | 值 | 含义 |
| --- | --- | --- |
| `ControlMaster` | `no`（默认） | 不共享 |
| | `yes` | 监听控制套接字，后续连接可复用 |
| | **`auto`** | **机会式复用**：有 master 就用，没有就新建一个并成为 master。**脚本里用这个** |
| | `ask` / `autoask` | 复用前需要 `ssh-askpass` 确认 |
| `ControlPath` | 套接字路径 | 支持 `%h`（主机）`%p`（端口）`%r`（远端用户）等 token。官方建议**至少包含 `%h`、`%p`、`%r`，或者直接用 `%C`**（这几项的哈希），并放在**其他用户不可写**的目录里 |
| `ControlPersist` | `no`（默认） | 首个连接关闭时 master 也关闭 |
| | `yes` 或 `0` | master 无限期后台驻留，直到被 kill 或 `ssh -O exit` |
| | 时间值（如 `10m`） | 空闲这么久之后自动退出 |

目录要先建，且权限收紧：

```bash
mkdir -p -m 700 ~/.ssh/cm
```

手动关掉一个驻留的 master：

```bash
ssh -O exit gpu-01
```

::: warning ControlPath 里不带 `%r` 会串号
如果你的 `ControlPath` 只写了 `%h`，那么 `ssh alice@host` 和 `ssh bob@host` 会试图复用同一个套接字——第二条命令会以 alice 的身份执行。

用 `%C` 最省事，它把 host、port、user、本地 hostname 一起哈希掉。
:::

### 批量执行：从 for 循环到并行

最朴素的写法：

```bash
for h in gpu-01 gpu-02 mac-mini; do ssh -o BatchMode=yes "$h" 'uptime'; done
```

串行、慢，但输出顺序清楚。真正的问题在于**一台机器挂起会卡住整个循环**——所以必须加超时：

```bash
ssh -o BatchMode=yes -o ConnectTimeout=10 gpu-01 'uptime'
```

`ConnectTimeout` 只管**建连接**这一步。命令本身跑太久要在远端加 `timeout`：

```bash
ssh -o BatchMode=yes gpu-01 'timeout 300 npm test'
```

并行跑：

```bash
printf '%s\n' gpu-01 gpu-02 mac-mini | xargs -P 8 -I{} ssh -o BatchMode=yes {} 'uptime'
```

`-P 8` 是并发度。**并行的代价是输出会交错**——多台机器的 stdout 混在一起，行与行之间没有分隔。要么每台的输出写到单独文件，要么在命令里带上主机名前缀。

::: warning 并行 SSH + ControlMaster 有一个竞态
多个进程同时对同一台主机发起首个连接时，它们会**同时**发现没有 master、**同时**试图创建，结果是套接字文件被抢占，部分连接报错退出。

规避：并行之前先用一条命令把 master 建起来（"预热"），或者在并行阶段用 `-o ControlMaster=no` 关掉复用。

```bash
ssh -o ControlMaster=yes -o ControlPersist=10m -fN gpu-01
```

`-fN` 的意思是后台运行、不执行远程命令——就是纯粹建一条通道。
:::

### n8n 里怎么用

n8n 的 **SSH 节点**支持三种操作：**Execute Command**（执行命令）、**Download File**、**Upload File**。执行命令时的参数：

| 参数 | 说明 |
| --- | --- |
| **Credential to connect with** | 用 n8n 的 SSH 凭据，**别把私钥贴进节点参数** |
| **Command** | 要执行的命令 |
| **Working Directory** | 在哪个目录执行 |

这是 n8n 调用 [Claude Code headless](/05-agent/claude-code-headless) 最省事的一条路——Claude Code 没有内建 HTTP 服务端，跨机调用就是"SSH 过去跑 `claude -p`"。具体配置见[任务派发模式](/08-fleet/dispatch)。

## Ansible：当机器数量上来之后

### 它解决什么

SSH 循环能跑命令，但做不好三件事：**幂等**（重复跑不出乱子）、**声明式**（描述目标状态而不是步骤）、**可复用**（把一套配置固化成能反复应用的东西）。Ansible 三件都做。

它的核心性质是**无 agent**：控制机通过 SSH 连过去，把模块推过去执行完再删掉。被管理的机器上什么都不用装（除了 Python）。

### 最小工作流

清单文件 `inventory.ini`：

```ini
[hub]
hub.tailnet-abcd.ts.net

[workers]
gpu-01.tailnet-abcd.ts.net
gpu-02.tailnet-abcd.ts.net
mac-mini.tailnet-abcd.ts.net

[all:vars]
ansible_user=jarvis
ansible_ssh_private_key_file=~/.ssh/id_fleet
```

ad-hoc 命令的形式是 `ansible [pattern] -m [module] -a "[module options]"`：

```bash
ansible workers -i inventory.ini -m ansible.builtin.ping
```

`-a` 既接受 `key=value` 语法，也接受 `{` 开头 `}` 结尾的 JSON 串。**`ansible` 命令行工具的默认模块是 `ansible.builtin.command`**，所以下面这条不写 `-m` 也能跑：

```bash
ansible workers -i inventory.ini -a "uptime"
```

playbook 才是它真正的形态——`fleet.yml`：

```yaml
- name: 配置 worker
  hosts: workers
  tasks:
    - name: 确保基础工具装好
      ansible.builtin.package:
        name: [git, curl, jq, tmux]
        state: present
      become: true

    - name: 部署 worker 配置
      ansible.builtin.template:
        src: templates/worker.env.j2
        dest: /etc/fleet/worker.env
        mode: "0600"
      become: true
```

```bash
ansible-playbook -i inventory.ini fleet.yml
```

**先干跑一遍再真跑**，这是 Ansible 最值钱的习惯之一：

```bash
ansible-playbook -i inventory.ini fleet.yml --check --diff
```

### 幂等：Ansible 的核心卖点

ad-hoc 任务和 playbook 一样用**声明式模型**：先检查当前状态，只有和目标状态不一致时才动手。所以同一个 playbook 跑十遍和跑一遍结果一样。

这和你自己写 shell 脚本的差别很大——`apt install foo` 跑十遍没问题，但 `echo "line" >> config` 跑十遍就有十行了。

### 什么时候该上 Ansible

| 情况 | 建议 |
| --- | --- |
| 1–2 台机器 | **不用**。一个 shell 脚本 + SSH 循环就够，Ansible 的学习成本不值 |
| 3–5 台，配置基本一致 | **值得**，主要收益是幂等和 `--check` |
| 5 台以上，或配置有差异 | **必需**，用 group_vars / host_vars 管差异 |
| 需要定期批量升级 | **必需**，见 [Worker 标准化](/08-fleet/worker-image) |

## 为什么这些不够

这是本章的重点。

### 它们执行命令，不解决问题

SSH 和 Ansible 的能力边界很清晰：**你告诉它做什么，它精确地做**。这个"精确"既是优点也是天花板。

考虑一个真实需求：

> "gpu-01 上的夜间构建失败了，看看什么原因，能修就修了，修不了给我发个消息说清楚卡在哪。"

用 SSH 你要写成什么样？

```
1. ssh gpu-01 'tail -200 /var/log/build.log'
2. 你（人）读日志，判断是依赖问题还是代码问题
3. 如果是依赖问题 → ssh gpu-01 'npm ci'
4. 如果是磁盘满了  → ssh gpu-01 'df -h' 然后找出什么占了空间
5. 如果是别的      → 你继续读、继续猜
6. 修完 → ssh gpu-01 'npm run build' 验证
7. 没修好 → 你自己写消息汇报
```

**第 2 步和第 4 步没法用 SSH 表达。** 它们需要读懂日志内容、在多种可能性之间做判断、然后决定下一条命令是什么。这正是 Agent 循环干的事。

Ansible 也一样——它能保证"依赖装到指定版本"，但没法处理"依赖装不上，看看为什么"。

### 三层能力，别用错层

```
┌────────────────────────────────────────────────────────────┐
│  第 3 层：Agent 层（OpenClaw / Claude Code）                 │
│                                                            │
│  输入：意图（"查清楚构建为什么挂了"）                          │
│  过程：自己规划 → 调工具 → 看结果 → 改计划 → 再来             │
│  输出：结果 + 过程说明                                       │
│  失败模式：理解错了但行为自洽 ← 传统测试防不住                 │
├────────────────────────────────────────────────────────────┤
│  第 2 层：配置管理层（Ansible）                              │
│                                                            │
│  输入：目标状态（"这些包要在，这个文件要长这样"）              │
│  过程：检查当前状态，差多少补多少                             │
│  输出：changed / ok / failed                                │
│  失败模式：状态描述不完整                                     │
├────────────────────────────────────────────────────────────┤
│  第 1 层：远程执行层（SSH）                                  │
│                                                            │
│  输入：一条命令                                              │
│  过程：跑                                                    │
│  输出：stdout / stderr / 退出码                              │
│  失败模式：网络断、命令不存在、权限不够                        │
└────────────────────────────────────────────────────────────┘
```

**上层跑在下层之上，不是替代下层。** 一个健康的编队三层都有：

| 用途 | 该用哪层 |
| --- | --- |
| 装 Tailscale、装 Node、开机自启 | 第 1/2 层 |
| 把 worker 配置推到 8 台机器 | **第 2 层** |
| 重启一个卡住的服务 | 第 1 层 |
| "把这批日志里的异常挑出来分类" | **第 3 层** |
| "看看这个 PR 有没有问题" | **第 3 层** |
| 批量升级 Agent 运行时到新版本 | **第 2 层** |

::: tip 一个实用的判据
**你能把这件事写成一条确定的命令吗？**

能 → 用 SSH / Ansible，便宜、快、结果可预测、不会跑偏。
不能，因为"取决于看到什么" → 才需要 Agent。

**别把能写成命令的事交给 Agent。** 让模型去执行 `systemctl restart foo` 这种确定动作，你付出的是 token、延迟、和一个"它可能理解成别的意思"的风险，换不来任何东西。这是[工作流 vs Agent](/00-foundations/workflow-vs-agent)那一章结论在多机场景的重述。
:::

### Agent 层不是免费的

第 3 层的代价必须说清楚，否则你会滥用它：

| 代价 | 说明 |
| --- | --- |
| **不确定性** | 同样的输入，两次结果可能不同 |
| **慢** | 一次 Agent 循环几秒到几十分钟，SSH 命令是毫秒到秒 |
| **贵** | 每一轮都是 token |
| **新的攻击面** | 它会读日志、读网页、读文件——这些内容里可能藏着给它的指令，见[提示注入防御](/09-production/prompt-injection) |
| **失败方式更难查** | 命令失败有退出码，Agent 跑偏没有 |

所以编队的正确形态不是"什么都交给 Agent"，而是：**确定的部分用确定的手段做掉，把 Agent 留给真正需要判断的那一步。**

## 常见问题

::: details SSH 上去命令能跑，n8n 的 SSH 节点跑同一条却失败
八成是 **PATH 不一样**。

交互式 SSH 会加载 `~/.bashrc` / `~/.zshrc`，非交互式（`ssh host 'cmd'`）通常不加载，于是 `nvm` 装的 node、`~/.local/bin` 里的东西全都找不到。

三条修法，按可靠性排：
1. 命令里写**绝对路径**（最可靠）
2. 命令前面显式 `source` 一下环境文件
3. 把需要的路径写进 `~/.ssh/environment`（需要服务端 `PermitUserEnvironment yes`，多数发行版默认关闭）

排查时先跑 `ssh host 'echo $PATH'` 和 `ssh host 'which claude'` 对一下。
:::

::: details 长任务跑到一半 SSH 断了，任务也死了
远程命令是 SSH 会话的子进程，会话断它就收到 SIGHUP。

三条路：
1. `ServerAliveInterval 30` + `ServerAliveCountMax 3`，先让连接别那么容易断
2. 远端用 `nohup` 或 `setsid` 脱离会话，输出重定向到文件，之后再去取
3. **正确的做法：别用同步 SSH 跑长任务。** 派发时立刻返回，让 worker 自己在后台跑完之后回调中枢。见[结果回收与汇总](/08-fleet/report-back)
:::

::: details Ansible 连 macOS worker 报 Python 相关的错
Ansible 需要目标机上有 Python 解释器。macOS 自带的那个位置和版本都不一定合用。

在 inventory 里显式指定：

```ini
[workers]
mac-mini ansible_python_interpreter=/opt/homebrew/bin/python3
```

具体路径按你机器上的实际情况填，先 `ssh mac-mini 'which python3'` 确认一下。
:::

::: details 想让 worker 只能被触发指定的几种任务，不给完整 shell
用 `authorized_keys` 的 `command=` 限制项（本章前面讲过），把它指向一个自己写的分发脚本：

```bash
case "$SSH_ORIGINAL_COMMAND" in
  build)   exec /srv/scripts/build.sh ;;
  status)  exec /srv/scripts/status.sh ;;
  *)       echo "拒绝：未授权的命令" >&2; exit 126 ;;
esac
```

这比在 Agent 层做权限控制更硬——**它在 shell 之前就生效了**，不依赖模型的配合。缺点是灵活性归零，只适合固定的几种操作。
:::

## 接下来

- [指挥中枢设计](/08-fleet/command-center) — 谁来发起这些远程调用
- [任务派发模式](/08-fleet/dispatch) — 把 SSH 和 HTTP 两条路组装起来
- [Worker 标准化](/08-fleet/worker-image) — 用 Ansible 把 worker 装机固化成十分钟的事
- [Claude Code Headless](/05-agent/claude-code-headless) — SSH 过去要跑的那条命令长什么样
