# 密钥管理

> **最后实测**：2026-08-31 · **对应版本**：概念与实践章节；生产级方案见[模块 9 · 密钥与凭据](/09-production/secrets)

一把泄露的 API key 可以在你发现之前跑出四位数账单。这一章讲**够用的**做法——不追求企业级完备，但要能扛住最常见的几种翻车。

## 三条不用讨论的规矩

| 规矩 | 为什么 |
| --- | --- |
| **key 永远不进代码** | 提交进 Git 就等于公开了，删掉重新提交也没用——历史里还在 |
| **每个环境一把独立的 key** | 开发环境泄露不影响生产；能看出各环境分别花了多少 |
| **每把 key 都设消费上限** | 唯一能限制"泄露后损失多大"的手段 |

::: danger GitHub 上有专门扫新提交的爬虫
从你 `git push` 到 key 被别人拿去用，实测常常是**分钟级**。

不要以为"我这是私有仓库"就安全——仓库可能被转公开、被 fork、被某个装了插件的编辑器同步、被 CI 日志打出来。

也不要以为"我 commit 之后马上又删了"就没事。**Git 历史里还在**，任何人 clone 之后 `git log -p` 就能翻出来。真删掉要重写历史，而如果已经推送过，你必须假设它已经泄露了。
:::

## 本地开发：`.env`

最基础的形态。

```bash
touch .env
```

```ini
# .env（这个文件绝不进 Git）
ANTHROPIC_API_KEY=sk-ant-xxxxx
DEEPSEEK_API_KEY=sk-xxxxx
OPENROUTER_API_KEY=sk-or-xxxxx
LITELLM_MASTER_KEY=sk-xxxxx
```

**第一件事是把它加进 `.gitignore`，在写进任何真实 key 之前。**

```bash
echo ".env" >> .gitignore
```

```bash
echo ".env.*" >> .gitignore
```

```bash
echo "!.env.example" >> .gitignore
```

最后一行的作用是**放行示例文件**。示例文件是给别人（和未来的自己）看的，只有键名没有值：

```ini
# .env.example（这个进 Git）
ANTHROPIC_API_KEY=
DEEPSEEK_API_KEY=
OPENROUTER_API_KEY=
LITELLM_MASTER_KEY=
```

**确认 `.env` 没有被 Git 跟踪。** 如果你在加 `.gitignore` 之前就 `git add` 过它，`.gitignore` 对**已跟踪的文件不起作用**——它照样会被提交。

```bash
git ls-files --error-unmatch .env
```

这条命令**没有报错**就说明它已被跟踪，需要先取消跟踪：

```bash
git rm --cached .env
```

Python 里读取：

```bash
pip install python-dotenv
```

```python
from dotenv import load_dotenv
load_dotenv()          # 之后 os.environ 里就有了

# 官方 SDK 一般会自动读约定的环境变量，不用手动传
from anthropic import Anthropic
client = Anthropic()
```

**别在 shell 配置文件里 export。** 把 `export ANTHROPIC_API_KEY=...` 写进 `~/.zshrc` 很方便，但代价是**这台机器上任何一个进程都能读到它**——包括 `npm install` 装进来的任意依赖、任何一个装了插件的编辑器、任何一个你随手跑的脚本。用 `.env` + 按项目加载，作用域小得多。

## Docker：三种做法，一种不能用

| 方式 | 安全性 | 说明 |
| --- | --- | --- |
| `docker run -e KEY=值` | **差** | key 出现在 `docker inspect`、`ps` 输出、shell 历史里 |
| `--env-file .env` | 一般 | 不进命令行历史，但容器内 `env` 仍能看到 |
| **Docker secrets** | 好 | 以文件形式挂进容器，不出现在环境变量里 |

::: danger 绝对不要把 key 写进 Dockerfile
```dockerfile
ENV ANTHROPIC_API_KEY=sk-ant-xxxxx   # 千万别这样
```

镜像的每一层都是可读的。**任何拿到这个镜像的人都能用 `docker history` 把它翻出来**，哪怕你在后面的层里又 `unset` 了。

推到任何 registry（哪怕是私有的）就等于分发了这把 key。
:::

`docker-compose.yml` 里的常规做法：

```yaml
services:
  litellm:
    image: docker.litellm.ai/berriai/litellm-database:latest
    ports:
      - "4000:4000"
    env_file:
      - .env                       # 文件本身不进 Git
    environment:
      - DATABASE_URL=${DATABASE_URL}
```

要更进一步用 secrets：

```yaml
services:
  app:
    image: myapp
    secrets:
      - anthropic_key
    environment:
      # 应用读这个路径下的文件内容，而不是读环境变量
      - ANTHROPIC_API_KEY_FILE=/run/secrets/anthropic_key

secrets:
  anthropic_key:
    file: ./secrets/anthropic_key.txt      # 这个目录整个进 .gitignore
```

`_FILE` 后缀是一个常见约定：应用发现有 `XXX_FILE` 就去读那个文件。不是所有程序都支持，不支持的话在启动脚本里读文件再 export 也行。

多机部署的正规方案（Vault、云厂商的 secret manager、SOPS）见[模块 9 · 密钥与凭据](/09-production/secrets)。

## 用网关把原厂 key 收起来

这是**最有效的一招**，效果比前面所有措施加起来还大。

没有网关：

```
n8n         ── 持有原厂 key ──▶ Claude API
Agent 机器 A ── 持有原厂 key ──▶ Claude API
Agent 机器 B ── 持有原厂 key ──▶ Claude API
脚本         ── 持有原厂 key ──▶ Claude API
```

**四份拷贝，任何一份泄露 = 全部额度暴露。** 而且你根本不知道是哪一份泄露的。

有网关：

```
n8n         ── 虚拟 key A ──┐
Agent 机器 A ── 虚拟 key B ──┤    ┌──────────────┐
Agent 机器 B ── 虚拟 key C ──┼──▶ │ LiteLLM 网关  │ ── 原厂 key ──▶ Claude API
脚本         ── 虚拟 key D ──┘    │ 只有它持有原厂key│
                                └──────────────┘
```

原厂 key **只存在于网关的环境变量里，从不下发**。虚拟 key 的能力被限死：

| 限制项 | 效果 |
| --- | --- |
| `models` 白名单 | 这把 key 只能调指定的几个模型 |
| `max_budget` | 最多花这么多 |
| `rpm_limit` / `tpm_limit` | 调用频率上限 |
| `metadata` | 记录是谁在用 |

泄露一把虚拟 key 的处置：`/key/block` 一下，几秒钟，**其他调用方毫无感知**。

配法见 [LiteLLM 虚拟 key](/02-model-api/litellm#虚拟-key-给每个调用方发独立凭据)。

**注意：网关的 master key 是新的单点。** 虚拟 key 方案把风险集中到了一个地方——**master key 能创建任意权限的新 key**。它必须只存在于网关自己的环境里，不出现在任何业务代码和客户端配置里，和普通 key 分开存放、分开轮换，而且网关的管理端点（`/key/*`）**绝不暴露到公网**。

用它的场景只有一个：你手动发新 key 的时候。

## 轮换

### 什么时候必须轮换

| 触发条件 | 紧急程度 |
| --- | --- |
| 疑似泄露（截图、日志、粘贴、误提交） | **立刻** |
| 有人离职或不再需要访问 | 当天 |
| key 是很久以前建的，没人记得给谁用的 | 尽快 |
| 例行 | 季度或半年 |

### 零停机轮换的顺序

关键是**先加后删**，别先删后加：

```
1. 在厂商后台创建新 key（此时新旧两把都有效）
2. 更新网关/应用的配置，指向新 key
3. 重启/热加载，确认新 key 真的在工作（看日志和调用量）
4. 观察一段时间，确认没有任何地方还在用旧 key
5. 到后台吊销旧 key
```

第 4 步经常被跳过，结果是吊销旧 key 之后某个你忘了的定时任务开始报错。**厂商后台一般能看到每把 key 的最近使用时间**，确认它归零了再删。

**建 key 的时候就写清楚它是干什么的。** 绝大多数厂商允许给 key 起名字，认真起——`prod-litellm-gateway` 比 `key1` 好一万倍。半年后你要清理时，面对一堆 `key1` / `test` / `新建密钥`，你根本不敢删任何一个，因为不知道删了会挂掉什么。

配一张登记表（哪怕就是仓库里一个 Markdown 文件，**只记元数据不记值**）：

| key 名称 | 厂商 | 用途 | 所在环境 | 创建日期 | 负责人 |
| --- | --- | --- | --- | --- | --- |
| `prod-litellm-gateway` | Anthropic | 网关主 key | 中枢机 | 2026-08-01 | 我 |
| `dev-local` | Anthropic | 本机开发 | 笔记本 | 2026-08-01 | 我 |

## 泄露了怎么办

按这个顺序，**不要先做别的**：

| 步骤 | 动作 | 为什么排在这 |
| --- | --- | --- |
| 1 | **立刻去厂商后台吊销那把 key** | 每多一分钟就是钱。别先研究"是怎么泄露的" |
| 2 | 建新 key，更新配置，恢复服务 | 先止血再恢复 |
| 3 | 查用量记录，看有没有异常调用 | 确认损失范围 |
| 4 | 确认后台的消费上限还在生效 | 万一还有别的泄露途径 |
| 5 | 找到泄露路径并堵住 | 这时候才轮到根因分析 |
| 6 | 如果进了 Git 历史，清理历史 | 见下 |

::: danger 顺序不能变
新手的本能反应是"先搞清楚怎么回事"。**错的。**

吊销一把 key 只要十几秒，而你排查根因可能要半小时——这半小时里对方在花你的钱。

先吊销。吊销之后你的服务会挂，那没关系，挂着比烧钱好，而且第 2 步很快。
:::

### 进了 Git 历史怎么办

::: warning 假设它已经泄露了
即使你重写了历史，也要**先吊销那把 key**。理由：

- 你推送之后到你发现之前的这段时间，别人可能已经 clone/fork 了
- GitHub 等平台会缓存旧的 commit，通过 URL 直接访问可能仍然能看到
- 内网 mirror、CI 的缓存、别人本地的 clone 都还在

**清理历史是为了不再重复泄露，不是为了挽回已经泄露的。**
:::

清理工具（重写历史，需要强制推送，会影响所有协作者）：

```bash
git filter-repo --path .env --invert-paths
```

## 一份开工前的检查清单

| 项 | |
| --- | --- |
| `.gitignore` 里有 `.env`，且确认 `.env` 未被 Git 跟踪 | ☐ |
| 有 `.env.example`（只有键名，无值） | ☐ |
| 每家厂商后台都设了月度消费上限 | ☐ |
| 每把 key 都有能看懂的名字 | ☐ |
| 有一张登记表，记录每把 key 的用途和归属 | ☐ |
| Dockerfile 里没有任何 `ENV XXX_KEY=` | ☐ |
| 生产的 key 和开发的 key 是两把 | ☐ |
| （有网关的话）原厂 key 只在网关里，下游全用虚拟 key | ☐ |
| （有网关的话）管理端点没暴露到公网 | ☐ |

## 一个容易忽略的泄露途径

::: danger Agent 自己会把 key 说出去
这是 Agent 场景独有的风险，传统应用没有。

一个能读文件、能跑命令的 Agent，如果被[提示注入](/09-production/prompt-injection)，可能会：

- `cat .env` 然后把内容写进它的回复里
- 把环境变量打进日志，而日志被发到某个协作平台
- 在报错信息里带上完整的请求头
- 被诱导访问一个恶意 URL，把 key 放在查询参数里

防御要点：

1. **别把 key 放在 Agent 能读到的工作目录里**——`.env` 不要和它的项目文件放一起
2. **给 Agent 用虚拟 key**，权限和预算限死，泄露损失可控
3. **日志脱敏**，`sk-` 开头的串一律打码
4. Agent 的[沙箱与权限](/05-agent/openclaw-security)从第一天就配好

详见[模块 9 · 提示注入防御](/09-production/prompt-injection)。
:::

## 接下来

- [LiteLLM](/02-model-api/litellm) — 用虚拟 key 把原厂 key 收起来
- [模块 9 · 密钥与凭据](/09-production/secrets) — 多机、多环境的正规方案
- [模块 9 · 提示注入防御](/09-production/prompt-injection) — 别让 Agent 帮你泄密
- [模块 0 · 安全基线](/00-foundations/security-baseline) — 更全面的第一天安全习惯
