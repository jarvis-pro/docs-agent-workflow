# OpenClaw Skills 开发

> **最后实测**：2026-08-31 · **对应版本**：`2026.8.1`

Skill 是把你的领域知识和操作规程塞进 Agent 脑子里的方式。这一章讲格式、讲它怎么被发现和加载、讲三个会让你调试半天的机制，最后手把手写一个。

## Skill 到底是什么

**一个含 `SKILL.md` 文件的目录。** 就这么简单。

`SKILL.md` = YAML frontmatter + Markdown 正文。加载时它的内容会被**注入系统提示词**——所以本质上，写 skill 就是在写一段会被自动带上的提示词，附带一套"什么时候带上它"的条件。

跟 MCP 的区别值得说清楚：

| | Skill | MCP Server |
| --- | --- | --- |
| 本质 | 一段注入系统提示词的**知识/规程** | 一个提供**可调用函数**的进程 |
| 开销 | 常驻上下文，占 token | 只在调用时消耗 |
| 适合 | "遇到 X 情况按 Y 流程办" | "去数据库查一条记录" |
| 写起来 | Markdown，5 分钟 | 要写代码、跑进程 |

**判断标准**：如果你想教它"怎么做事"，写 skill；如果你想给它"新的做事能力"，写 MCP server（见[模块 6](/06-mcp/build-server)）。

## SKILL.md 格式

最小可用版本：

```markdown
---
name: image-lab
description: Generate or edit images via a provider-backed image workflow
---

# 图像处理规程

遇到用户要求生成或编辑图片时：

1. 先确认输出尺寸和格式
2. ...
```

### frontmatter 字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `name` | ✅ | skill 标识。**这才是真正的 skill 名**，目录名只是回退值 |
| `description` | ✅ | 一句话说明。**模型靠这句话决定要不要用它**，写好它比写好正文更重要 |
| `user-invocable` | | 是否暴露为斜杠命令，默认 `true` |
| `disable-model-invocation` | | 禁止模型自主调用，只能用户手动触发 |
| `command-dispatch` | | 设为 `"tool"` 时以工具形式分发 |
| `homepage` | | 文档/仓库地址 |
| `metadata` | | 门控条件，见下文 |

::: tip `description` 是整个 skill 里最值钱的一行
模型看到的是一份"skill 清单"，每条只有 name 和 description。它靠这份清单决定当前任务要不要激活某个 skill。

**写得含糊，skill 永远不会被触发。** 对比：

- ❌ `description: 数据库相关操作`
- ✅ `description: 查询和维护生产 PostgreSQL：慢查询定位、索引建议、VACUUM 时机判断`

第二种明确说了触发场景和覆盖范围。写 description 的时候脑子里想的应该是"模型在什么问题上会想起我"，而不是"这个 skill 叫什么"。
:::

### 用 `user-invocable` 控制暴露方式

```markdown
---
name: deploy-prod
description: 生产环境发布流程
user-invocable: true
disable-model-invocation: true
---
```

这个组合的意思是：**只能由人打斜杠命令触发，模型自己不能决定用它。** 对危险操作（发布、清理、迁移）非常有用——你不希望模型某天自作主张地"觉得该发个版了"。

## 发现机制：它去哪找 skill

**配置根目录下任意位置出现 `SKILL.md` 就会被发现，最深扫 6 层。**

```
~/.openclaw/workspace/skills/
├── SKILL.md                          ← 深度 1，发现
├── db/
│   └── postgres/
│       └── SKILL.md                  ← 深度 3，发现
└── team/
    └── ops/
        └── deploy/
            └── prod/
                └── legacy/
                    └── SKILL.md      ← 深度 6，边界上
```

**目录嵌套只是给你组织用的，不构成命名空间。** skill 的名字来自 frontmatter 里的 `name`，只有 `name` 缺失时才回退到目录名。所以你可以随便按团队/领域建目录树，不影响引用。

### 加载优先级：六个位置

同名 skill 会被高优先级的覆盖。从高到低：

| 优先级 | 位置 | 典型用途 |
| --- | --- | --- |
| 1（最高） | `<workspace>/skills` | **项目专属**，跟着仓库走 |
| 2 | `<workspace>/.agents/skills` | 项目里的通用 agent 配置 |
| 3 | `~/.agents/skills` | **个人全局**，跨项目复用 |
| 4 | `<state-dir>/skills` | `openclaw skills install` 装的（托管/本地） |
| 5 | bundled | 安装包自带的 |
| 6（最低） | `skills.load.extraDirs` + 插件提供的 | 团队共享目录、插件附带 |

::: tip 这个顺序怎么用
"越靠近具体项目，优先级越高"。这意味着：

- 你可以在 `~/.agents/skills` 放一个通用的 `code-review` skill
- 某个项目有特殊规矩时，在 `<workspace>/skills` 放一个**同名**的覆盖掉它
- 装来的第三方 skill 优先级低于你自己写的，**不会意外盖掉你的东西**

想调试"到底加载了哪个"，去看会话开始时的 skill 清单，或者临时把 `name` 改掉看行为变化。
:::

`skills.load.extraDirs` 是共享 skill 根目录，优先级最低——适合放团队共用、但允许个人覆盖的那批。

## 门控：让 skill 只在满足条件时加载

不是所有 skill 在所有机器上都有意义。一个依赖 `uv` 的 skill 装在没有 `uv` 的机器上，只会让模型尝试跑不存在的命令然后失败。

用 frontmatter 里的 `metadata.openclaw` 声明条件（内容是 JSON5）：

```markdown
---
name: gemini-vision
description: 用 Gemini 处理图像分析任务
metadata:
  {
    "openclaw": {
      "requires": {
        "bins": ["uv"],
        "env": ["GEMINI_API_KEY"],
      },
      "primaryEnv": "GEMINI_API_KEY",
    },
  }
---
```

### 门控条件清单

| 键 | 语义 |
| --- | --- |
| `requires.bins` | 列出的二进制**全部**要在 PATH 里 |
| `requires.anyBins` | 列出的二进制**任意一个**在 PATH 里即可 |
| `requires.env` | 列出的环境变量必须存在 |
| `requires.config` | `openclaw.json` 里对应路径的值必须为真 |
| `os` | 限定操作系统：`darwin` / `linux` / `win32` |
| `primaryEnv` | 声明主环境变量名，配合 `skills.entries.*.apiKey` 用 |

一个只在 macOS 上有意义的 skill：

```markdown
---
name: mac-screenshot
description: 用系统截图工具抓屏并做标注
metadata:
  { "openclaw": { "os": ["darwin"], "requires": { "bins": ["screencapture"] } } }
---
```

**门控是在加载时过滤的**，条件不满足的 skill 根本不会进系统提示词——既省 token，又避免模型尝试它做不到的事。这比在正文里写"如果你在 Linux 上就不要用这个"可靠得多，因为后者只是建议，模型可能不听。

## 按 agent 分配 skill（这里的语义会咬人）

```json5
{
  agents: {
    defaults: {
      skills: ["github", "weather"],
    },
    entries: {
      writer: { default: true },              // 继承 defaults 的两个
      docs: { skills: ["docs-search"] },      // ⚠️ 只有这一个！
      "locked-down": { skills: [] },          // 一个都没有
    },
  },
}
```

::: danger 非空列表是最终集合，不与 defaults 合并
上面 `docs` 这个 agent 拿到的 skill 是 **`["docs-search"]`**，**不是** `["github", "weather", "docs-search"]`。

官方文档说得很明确：**非空的 `agents.entries.*.skills` 是最终集合。**

这个语义每个人都会踩一次。症状是"我给某个 agent 加了个 skill，结果它原来会的东西全忘了"。

正确做法——想在 defaults 基础上追加，就**把 defaults 的内容抄进来**：

```json5
{
  agents: {
    entries: {
      docs: { skills: ["github", "weather", "docs-search"] },
    },
  },
}
```

啰嗦，但显式。好处是你看一眼配置就知道这个 agent 到底有哪些 skill，不用去脑内做集合运算。

顺带一提 `skills: []`（空数组）是有意义的——它表示"**明确地一个都不要**"，用来锁死不受信任的 agent。
:::

## 三个会让你调试半天的机制

### 一、会话开始时快照

**符合条件的 skill 列表是在会话开始时快照一次的，整个会话后续所有轮次都复用这份快照。**

只有两种情况会中途刷新：

- watcher 检测到 `SKILL.md` 文件发生变化
- 有新的、符合条件的远程节点连接进来

::: warning 改了 skill 记得新开会话
这是 skill 开发时最浪费时间的坑：你改了 `SKILL.md`，在当前会话里反复测试，行为一点没变，于是开始怀疑是不是格式写错了。

**其实是快照还是旧的。**

调试 skill 的正确姿势：

1. 改 `SKILL.md`
2. **新开一个会话**（不是发新消息，是开新会话）
3. 测试

如果新会话也没生效，才去查格式和门控条件。

顺带说：这个机制本身是对的——它保证了一个会话里 Agent 的能力集合是稳定的，不会跑到一半突然多出或少掉能力，那样更难调试。
:::

### 二、env 注入的作用域是宿主，不是沙箱

skill 可以声明自己需要的环境变量和 API Key：

```json5
{
  skills: {
    entries: {
      "gemini-vision": {
        apiKey: "${GEMINI_API_KEY}",
        env: {
          GEMINI_MODEL: "gemini-3-pro",
        },
      },
    },
  },
}
```

`apiKey` 是个便利写法：skill 用 `primaryEnv` 声明了主环境变量名之后，这里填的值会被注入到那个变量里。它可以是明文字符串，也可以是 SecretRef 对象。

运行时的顺序是：run 开始 → 注入这些变量 → 把符合条件的 skill 用紧凑 XML 构建进系统提示词 → run 结束后恢复原环境。

::: warning env 注入进的是宿主进程，不是沙箱容器
这条必须记住：**注入的作用域是宿主上的 agent run，不是沙箱。**

后果：如果你开了沙箱（`sandbox.mode` 不是 `off`），skill 里注入的 `GEMINI_API_KEY` **在沙箱容器里是看不到的**。沙箱里跑的 `exec` 拿不到这个变量，脚本会报"缺少 API Key"。

要让沙箱里也有，得走沙箱自己的 env 配置（`agents.defaults.sandbox.docker.env`），那是另一套机制。

**反过来看，这也是个安全特性**：默认情况下你的 API Key 不会随便漏进沙箱里跑的不受信代码。详见[权限与沙箱](/05-agent/openclaw-security)。
:::

### 三、每个 skill 都在花你的 token

skill 是常驻系统提示词的。官方给的估算口径是 **约 4 字符 = 1 token**，一条 97 字符的 skill 条目大约 **24 token**（这个数只算了条目本身，没算字段值的长度）。

单看很少，但：

- 装了 30 个 skill，光清单就上千 token
- **每一轮**对话都要重新计费（除非命中提示词缓存）
- 更麻烦的是**注意力稀释**——清单越长，模型越容易在里面挑错

官方给的取舍原则也很实在：超预算时**优先保留 skill 身份（name），缩短描述**。因为模型至少要知道有这么个东西存在。

实践建议：

| 做法 | 效果 |
| --- | --- |
| 用门控条件过滤掉当前环境用不上的 | 最有效，直接不加载 |
| 按 agent 分配，而不是全给 defaults | 每个 agent 只带自己那摊 |
| 定期跑一遍清单删掉没用过的 | 装的时候都觉得有用，实际用到的没几个 |
| 开 `cacheRetention: "long"` | 不减少 token，但减少重复计费（见[接入模型](/05-agent/openclaw-models)） |

## 安装别人的 skill

```bash
openclaw skills search "calendar"
```

四种安装源：

```bash
openclaw skills install @owner/skill-slug
```

```bash
openclaw skills install git:owner/repo@ref
```

```bash
openclaw skills install ./path/to/skill --as my-name
```

```bash
openclaw skills install @owner/skill-slug --global
```

| 写法 | 来源 |
| --- | --- |
| `@owner/<slug>` | ClawHub 注册表 |
| `git:owner/repo@ref` | Git 仓库指定 ref |
| `./path` 或绝对路径 | 本地目录 |
| `--global` | 装到全局而非当前 workspace |
| `--as <name>` | 安装时重命名 |

**Git 和本地安装要求 `SKILL.md` 在源的根目录。** 如果仓库里 skill 放在子目录，得指到那个子目录，或者用 ClawHub 发布。

## ClawHub：注册表

[clawhub.ai](https://clawhub.ai) 是 skills 和 plugins 的官方公共注册表。

```bash
npm i -g clawhub
```

```bash
clawhub search "postgres backups"
```

发布一个 skill：

```bash
clawhub skill publish ./my-skill
```

发布插件包：

```bash
clawhub package publish <source>
```

**两个 CLI 的分工**：

| 工具 | 管什么 |
| --- | --- |
| `openclaw skills ...` | 搜索、安装、更新（消费侧） |
| `clawhub ...` | 注册表认证、发布、删除/恢复（生产侧） |

## 手把手：写一个自己的 skill

我们写一个"生产数据库操作规程"的 skill——这类"公司内部约定"正是 skill 最合适的用途，因为它没法从公开语料里学到。

### 1. 建目录

```bash
mkdir -p ~/.openclaw/workspace/skills/db-prod
```

### 2. 写 `SKILL.md`

文件路径 `~/.openclaw/workspace/skills/db-prod/SKILL.md`：

```markdown
---
name: db-prod
description: 操作生产 PostgreSQL 的强制规程：只读查询、慢查询定位、变更前检查清单。涉及生产库的任何读写都必须遵循
user-invocable: true
metadata:
  {
    "openclaw": {
      "requires": { "bins": ["psql"], "env": ["PGHOST"] },
      "os": ["darwin", "linux"],
    },
  }
---

# 生产 PostgreSQL 操作规程

## 铁律

1. **默认只读。** 任何 `INSERT` / `UPDATE` / `DELETE` / `DDL` 必须先向用户确认，说明影响行数。
2. **不允许 `SELECT *` 不带 `LIMIT`。** 生产表动辄千万行。
3. 连接一律走只读副本 `$PGHOST_REPLICA`，除非用户明确要求主库。

## 慢查询定位流程

1. 先看 `pg_stat_statements` 排前 10：

   SELECT query, calls, mean_exec_time
   FROM pg_stat_statements
   ORDER BY mean_exec_time DESC
   LIMIT 10;

2. 对可疑语句跑 `EXPLAIN (ANALYZE, BUFFERS)`，**不要**在写语句上跑 ANALYZE。
3. 判断是缺索引还是统计信息过期。统计信息问题先建议 `ANALYZE <table>`。

## 变更前检查清单

提交任何 DDL 之前，逐条回答：

- [ ] 这张表当前有多少行？
- [ ] 会不会锁表？锁多久？
- [ ] 有回滚方案吗？
- [ ] 是否需要 `CONCURRENTLY`？

任何一条答不上来，停下来问用户。

## 禁止事项

- 不要执行 `DROP`、`TRUNCATE`
- 不要修改 `pg_catalog`
- 不要在没有 `WHERE` 的情况下 `UPDATE`
```

### 3. 验证它被发现了

新开一个会话（记住快照机制），然后：

```bash
openclaw skills list
```

看 `db-prod` 在不在列表里。不在的话，八成是门控没过——检查 `psql` 在不在 PATH、`PGHOST` 有没有设。

### 4. 这个 skill 好在哪

对照着看，它示范了几个要点：

| 做法 | 为什么 |
| --- | --- |
| description 写了**触发场景**（"涉及生产库的任何读写"） | 模型才知道什么时候想起它 |
| 用 `requires.bins` 门控 `psql` | 没装 psql 的机器上不加载，省 token |
| 铁律放最前面 | 系统提示词里靠前的内容权重更高 |
| 检查清单用**问句** | 比"要小心"这种模糊指令有效得多，模型必须逐条回答 |
| 明确列出**禁止事项** | 负向约束要显式写，别指望它自己推断 |

### 5. 常见的写坏方式

| 反面做法 | 问题 |
| --- | --- |
| 正文写成一篇教程 | skill 不是给人看的文档，是给模型的**行为约束**。写指令，别写背景介绍 |
| description 只写名词（"数据库工具"） | 触发不了 |
| 把 API Key 明文写进正文 | 系统提示词会进日志、可能被模型复述出来。用 `skills.entries.*.apiKey` |
| 一个 skill 塞五个不相关的领域 | 触发条件互相干扰。**一个 skill 一件事** |
| 依赖某个二进制却不写门控 | 换台机器就开始报错 |

## 常见问题

::: details 改了 SKILL.md 完全没反应
99% 是快照机制——**新开一个会话**再试。

还是不行的话按顺序查：`openclaw skills list` 看在不在清单里 → 检查门控条件（bins / env / os / config）→ 检查 frontmatter 的 YAML 缩进。
:::

::: details 装了 skill 但某个 agent 用不了
检查 `agents.entries.<id>.skills` 是不是非空——非空就是**最终集合**，不会合并 defaults。把需要的 skill 全部列进去。
:::

::: details skill 里的脚本报"找不到环境变量"
如果开了沙箱：`skills.entries.*.env` 注入的是**宿主**环境，沙箱容器里看不到。要么关沙箱，要么在 `agents.defaults.sandbox.docker.env` 里也配一份。
:::

::: details 同名 skill 冲突了，不知道生效的是哪个
按优先级表，`<workspace>/skills` 最高、`extraDirs` 最低。临时把其中一个的 `name` 改掉，看行为变化就知道原来生效的是谁。
:::

## 接下来

- [权限与沙箱](/05-agent/openclaw-security) — skill 教它"怎么做"，这一章决定它"能做什么"
- [模块 6 · 手写 MCP Server](/06-mcp/build-server) — 需要的是新能力而不是新知识时走这条
- [运维](/05-agent/openclaw-ops) — skill 目录也要进备份
