# Claude Code 记忆与配置

> **最后实测**：2026-08-31 · **对应版本**：Claude Code `2.1.247`

Claude Code 有两套彼此独立的配置系统，混在一起讲会很乱，所以先分清楚：

| 系统 | 文件 | 性质 | 谁执行 |
| --- | --- | --- | --- |
| **记忆** | `CLAUDE.md`、`.claude/rules/*.md` | **上下文**，写给模型看的自然语言 | 模型（会不听） |
| **配置** | `settings.json` | **规则**，程序读的 JSON | Claude Code 本体（强制） |

::: danger 这是最容易踩的认知坑
**CLAUDE.md 里写"绝对不要 `git push`"拦不住任何东西。** 它只是上下文，模型可能忽略、可能被工具返回的内容绕过、可能在长会话里"忘掉"。

要真正阻止一个动作，只有三条路：`permissions.deny` 规则、`PreToolUse` hook、或者不给那个工具。
:::

## 一张图：什么在哪

```
~/.claude/                             ← 用户级，跨所有项目
├── CLAUDE.md                          个人偏好（记忆）
├── settings.json                      个人设置（配置）
├── rules/*.md                         个人规则（记忆）
├── skills/<name>/SKILL.md             个人 Skills
├── agents/*.md                        个人 Subagents
└── plugins/                           插件

~/.claude.json                         ← Claude Code 自己写的，别手改
                                         登录态、MCP 配置、每项目信任决定

<project>/
├── CLAUDE.md            或 .claude/CLAUDE.md      项目记忆（提交到 git）
├── CLAUDE.local.md                                个人项目记忆（gitignore）
├── .mcp.json                                      项目 MCP 服务器
└── .claude/
    ├── settings.json                              团队设置（提交）
    ├── settings.local.json                        个人覆盖（不提交）
    ├── rules/*.md                                 项目规则
    ├── skills/<name>/SKILL.md                     项目 Skills
    ├── agents/*.md                                项目 Subagents
    └── commands/*.md                              自定义斜杠命令
```

**想把 `~/.claude` 挪个地方**

设 `CLAUDE_CONFIG_DIR`。设置、会话历史、插件都会跟着走。多账号或多环境隔离时有用。

## CLAUDE.md：给模型的常驻上下文

### 层级与作用域

按加载顺序从宽到窄：

| 作用域 | 位置 | 给谁看 |
| --- | --- | --- |
| **企业策略** | macOS `/Library/Application Support/ClaudeCode/CLAUDE.md`<br>Linux / WSL `/etc/claude-code/CLAUDE.md`<br>Windows `C:\Program Files\ClaudeCode\CLAUDE.md` | 全组织 |
| **用户** | `~/.claude/CLAUDE.md` | 你，所有项目 |
| **项目** | `./CLAUDE.md` 或 `./.claude/CLAUDE.md` | 团队（提交到版本控制） |
| **本地** | `./CLAUDE.local.md` | 你，仅本项目（要 gitignore） |

### 加载规则

这几条是实际行为，不是推测：

1. **向上遍历**。从工作目录一路往上到文件系统根，每层的 `CLAUDE.md` 和 `CLAUDE.local.md` 都会加载。
2. **拼接，不覆盖**。所有找到的文件按"根 → 工作目录"的顺序拼进上下文。**越靠近你启动位置的，模型越晚读到**。同一层里 `CLAUDE.local.md` 排在 `CLAUDE.md` 之后。
3. **子目录按需加载**。工作目录下面的 `CLAUDE.md` 不在启动时加载，等 Claude 真的读那个目录里的文件时才带进来。
4. **HTML 注释被剥掉**。`<!-- 维护者笔记 -->` 这类块级注释在注入上下文前会被去掉，不花 token。代码块里的注释保留。

### 导入其他文件

用 `@路径` 语法：

```text
项目概览见 @README，可用命令见 @package.json

# 附加规则
- git 流程 @docs/git-instructions.md
```

相对路径**相对于写导入的那个文件**，不是工作目录。最多递归四层。

**想提路径但不想导入，用反引号**

` `@README` ` 保持字面量，`@README` 会真的把文件读进来。这个规则跳过代码块和行内代码。

**项目文件里的外部导入要审批**

项目级记忆文件里，如果 `@` 的路径解析到工作目录**外面**（比如 `@~/.claude/xxx.md`），首次遇到会弹一个审批对话框列出这些文件。拒绝之后就永久禁用，不再询问。

这是防止别人往共享仓库里提交恶意导入的。用户级记忆文件（`~/.claude/CLAUDE.md`）是你自己写的，不弹框。

**已经有 AGENTS.md 的仓库**

Claude Code **只读 `CLAUDE.md`，不读 `AGENTS.md`**。已有 `AGENTS.md` 的话，建一个 `CLAUDE.md` 导入它：

```markdown
@AGENTS.md

## Claude Code 专属补充
- ...
```

### 怎么写才有效

官方给的量化建议：**每个 CLAUDE.md 控制在 200 行以内**。它每次会话都进上下文，太长既费 token 又降低遵守率。

具体化程度决定一切：

| 别写 | 写 |
| --- | --- |
| 格式化好代码 | 用 2 空格缩进 |
| 测试你的改动 | 提交前跑 `npm test` |
| 保持文件组织 | API handler 放在 `src/api/handlers/` |

什么时候往里加东西：Claude 第二次犯同一个错、code review 抓到本该知道的项目常识、你又打了一遍上次打过的纠正、新同事需要同样的背景。

反过来，**多步骤流程和只对局部代码有效的东西不该进 CLAUDE.md**——前者做成 Skill，后者做成路径规则。monorepo 里被别的团队的 CLAUDE.md 干扰时，用 `claudeMdExcludes` 设置排除掉。

### 用 `.claude/rules/` 拆分

项目大了就把指令拆进 `.claude/rules/`，一个文件一个话题（`code-style.md`、`testing.md`…）。`.md` 文件递归发现，可以再分子目录。**没有 `paths` frontmatter 的规则在启动时加载**，优先级等同 `.claude/CLAUDE.md`。

真正省上下文的是**路径作用域规则**——只在 Claude 碰到匹配的文件时才加载：

```markdown
---
paths:
  - "src/api/**/*.ts"
---

# API 开发规则

- 所有端点必须做入参校验
- 用统一的错误响应格式
```

`paths` 接受多个模式，也支持 `"src/**/*.{ts,tsx}"` 这样的花括号展开。

**规则 vs Skill：判据是"要不要一直在上下文里"**

规则每次会话（或碰到匹配文件时）加载，是常驻成本。Skill 只在你 `/name` 调用或模型判断相关时才加载。

**"总是要遵守的约定"用规则，"某个任务的操作步骤"用 Skill。** Skill 的写法见[扩展机制](/05-agent/claude-code-extend)。

## settings.json：程序读的配置

### 四个层级

| 作用域 | 文件 | 影响谁 | 放什么 |
| --- | --- | --- | --- |
| **用户** | `~/.claude/settings.json` | 你，本机所有项目 | 个人偏好：主题、默认模型、你自己的权限规则 |
| **项目共享** | `.claude/settings.json` | 在这个目录工作的所有人（提交到 git） | 团队权限、Hooks、插件、项目需要的环境变量 |
| **项目本地** | `.claude/settings.local.json` | 你，仅这个项目 | 个人覆盖、上线前试验 |
| **托管** | `managed-settings.json` 等 | 组织下发，你覆盖不了 | 安全策略、合规要求 |

**`.claude/settings.local.json` 不用你手动 gitignore**

Claude Code 第一次写这个文件时，会把 `**/.claude/settings.local.json` 加进 git 的**全局** excludes 文件，所有仓库都生效。但**如果是你手工创建的**，它还没写过，那就得自己 gitignore。

它也是 Claude Code 自己写东西的地方——你在权限提示上选"是，以后别问了"，规则就存这儿。

### 优先级栈

同一个 key 出现在多处时，**高层覆盖低层**：

```
1. 托管设置（managed-settings.json / MDM / 服务端下发）  ← 最高，覆盖不了
2. 命令行参数（--settings、--model 这些）
3. 项目本地  .claude/settings.local.json
4. 项目共享  .claude/settings.json
5. 用户      ~/.claude/settings.json                    ← 最低
```

::: warning 列表类的 key 是合并，不是覆盖
`permissions.allow` 这种数组 key，多个文件里都写了的话，Claude Code **把列表拼起来**，不是取最高层那份。也就是说下层文件加的条目不会被上层挤掉。

例外是几个模型相关的 key（`fallbackModel`、`modelPicker`、`availableModels`、`modelSettings`），它们按各自的规则整体取值。
:::

**环境变量不在这个栈里**

环境变量和设置项的关系是**逐对约定**的，不按层级：

- `ANTHROPIC_MODEL`（shell 里 export 的）**压过任何文件里的 `model`**
- `ANTHROPIC_DEFAULT_MODEL` **只在没有文件设 `model` 时生效**

设置文件里的 `env` 块是普通 key，走上面的层级规则。

### 一个 `auto` 的特殊坑

`permissions.defaultMode` 设成 `"auto"` 时，**在 `.claude/settings.json` 和 `.claude/settings.local.json` 里不生效**——写了也没用，Claude Code 会退回内置默认值，而且连 `~/.claude/settings.json` 里的 `defaultMode` 也不用了。

其他值（`default` / `acceptEdits` / `plan` / `dontAsk` / `bypassPermissions`）在任何设置文件里都正常。

**想让 `auto` 生效，只能放 `~/.claude/settings.json` 或托管设置。**

### 只改一次会话

```bash
claude --settings '{"spinnerTipsEnabled": false}'
```

接受文件路径或 JSON 字符串。它在优先级栈的第 2 层，压过所有文件（托管除外），且**不写盘**，下次启动就没了。

`--setting-sources` 则限制只加载某些层级，接受 `user`、`project`、`local` 的逗号分隔组合：

```bash
claude --setting-sources user,project
```

CI 里排除 `local` 能保证不受某台机器上的残留影响。

## 权限规则怎么写

### 三种规则，按顺序判

求值顺序是 **deny → ask → allow**：`deny` 直接禁止，`ask` 每次都问，`allow` 免批准。**第一个匹配上的决定结果，规则的具体程度不影响顺序。**

::: warning deny 规则不能带例外
`Bash(aws *)` 这条 deny 会拦住**所有** aws 命令，包括同时命中 `Bash(aws s3 ls)` 这条更具体的 allow 的调用。ask 和 allow 之间也一样——匹配的 ask 会弹框，哪怕有更具体的 allow。

**deny 和 ask 里不能写白名单例外。** 想放行子集，就把 deny 写窄。
:::

**光写工具名 vs 带括号，行为不同**

`"deny": ["Bash"]` 会把 Bash **整个从模型的上下文里拿掉**——模型根本看不见这个工具。
`"deny": ["Bash(rm *)"]` 保留工具，只在模型尝试匹配的调用时拦截。

想让模型"不知道自己能跑命令"，用前者；想放行大部分只拦一小撮，用后者。

### 语法

格式是 `Tool` 或 `Tool(specifier)`。

| 写法 | 匹配 |
| --- | --- |
| `Bash` | 所有 Bash 命令（等价于 `Bash(*)`） |
| `Bash(npm run build)` | 精确这一条命令 |
| `Bash(npm run *)` | `npm run` 开头的所有命令 |
| `Read(./.env)` | 读当前目录的 `.env` |
| `WebFetch(domain:example.com)` | 抓 example.com |
| `mcp__puppeteer__*` | puppeteer 这个 MCP 服务器的所有工具 |
| `mcp__*`（仅 deny / ask） | 所有 MCP 工具 |

### 通配符：那个空格是有意义的

这是最容易写错的地方。

| 你写 | 匹配 | 不匹配 |
| --- | --- | --- |
| `Bash(npm run build)` | `npm run build` | `npm run build --watch` |
| `Bash(npm run *)` | `npm run build`、`npm run test --watch`、`npm run` | `npm install` |
| `Bash(ls *)` | `ls -la`、`ls` | `lsof` |
| `Bash(ls*)` | `ls -la`、`lsof` | |
| `Bash(git log * main)` | `git log --oneline main` | `git log main` |
| `Bash(git * main)` | `git merge main`、`git push origin main` | `git log` |

三条规律：

1. **`*` 站在哪就替代哪的文本。** `Bash(git * main)` 里它替代子命令，所以**每个 git 子命令都匹配**——包括 `-c`，而 `git -c` 能让 git 去跑你指定的程序。
2. **结尾的 `*` 前面有空格时，也匹配裸命令。** `Bash(ls *)` 匹配 `ls`。但这只在结尾 `*` 是唯一通配符时成立。
3. **结尾 `*` 前的空格是规则的一部分。** 有空格 `lsof` 不匹配，没空格就匹配。

::: danger 星号要放在子命令后面
`Bash(git *)` 放行**所有** git 命令，包括 `git push`。想只放行 `git log`，写 `Bash(git log *)`。

Claude Code 会在启动时对"通配符出现在子命令之前"的 allow 规则发警告（比如 `Bash(git * main)`），但它不会替你修。
:::

`:*` 后缀是等价写法：`Bash(ls:*)` 等同 `Bash(ls *)`。但**只在模式末尾被识别**——`Bash(git:* push)` 里的冒号会被当普通字符。

### 一份可以直接抄的项目配置

`.claude/settings.json`，适合"团队共享、默认保守"的仓库：

```json
{
  "permissions": {
    "defaultMode": "acceptEdits",
    "allow": [
      "Read",
      "Grep",
      "Glob",
      "Bash(npm run *)",
      "Bash(git status *)",
      "Bash(git diff *)",
      "Bash(git log *)"
    ],
    "ask": [
      "Bash(git commit *)"
    ],
    "deny": [
      "Bash(git push *)",
      "Bash(curl *)",
      "Read(./.env)",
      "Read(./**/*.pem)",
      "WebFetch"
    ]
  },
  "env": {
    "DISABLE_TELEMETRY": "1"
  }
}
```

**别把 `defaultMode: "bypassPermissions"` 提交进仓库。** 克隆下来的人一启动就是全放行。管理员可以在托管设置里设 `permissions.disableBypassPermissionsMode: "disable"` 从组织层面禁掉，同理 `permissions.disableAutoMode: "disable"` 能禁掉 auto 模式。

### 按参数匹配（仅 deny / ask）

deny 和 ask 规则能匹配工具的顶层输入参数，写成 `Tool(param:value)`：

| 规则 | 匹配 |
| --- | --- |
| `Agent(model:opus)` | 请求 opus 的子 Agent 调用 |
| `Agent(isolation:worktree)` | 要求 worktree 隔离的子 Agent |
| `Bash(run_in_background:true)` | 后台跑的 Bash |

规则细节：参数必须是工具输入的**直接字段**（嵌套的不行）；一条规则只能写一个参数，要同时约束两个就写两条；值支持 `*` 通配；模型没传的参数永远不匹配，所以 `Agent(model:*)` 不匹配没指定 model 的调用。

**主内容字段不能这么匹配**

`command`（Bash）、`file_path`（Read/Edit/Write）、`path`（Grep/Glob）、`url`（WebFetch）这些不支持参数匹配。`Bash(command:rm *)` 会被复合命令绕过，所以 Claude Code **直接忽略它并在启动时警告**。用 `Bash(rm *)`。

### 保护路径：allow 规则也解不开

有一组路径的写入**永远不会被自动放行**（`bypassPermissions` 除外）：

- 目录：`.git`、`.config/git`、`.vscode`、`.idea`、`.husky`、`.cargo`、`.devcontainer`、`.yarn`、`.mvn`、`.claude`（`.claude/worktrees` 例外）
- 文件：`.gitconfig`、`.gitmodules`、`.bashrc`、`.zshrc`、`.profile`、`.envrc`、`.npmrc`、`.yarnrc`、`.pnpmfile.cjs`、`bunfig.toml`、`.pre-commit-config.yaml`、`.mcp.json`、`.claude.json` 等

::: danger 在 `~/.claude/settings.json` 里写 `Edit(.claude/**)` 是无效的
保护路径检查跑在 allow 规则**之前**。写进 allow 也改变不了结果。

会问你的模式下，`.claude/` 的写入提示里会多一个选项："是，并允许 Claude 在本次会话中编辑自己的设置"。
:::

## 环境变量

完整列表在官方 `env-vars` 页，这里是实际常用的：

| 变量 | 作用 |
| --- | --- |
| `ANTHROPIC_API_KEY` | API key。`--bare` 模式下**只认它**或 `apiKeyHelper`，不读 OAuth 和钥匙串 |
| `ANTHROPIC_BASE_URL` | 换 API 端点（走网关时用） |
| `ANTHROPIC_MODEL` | 覆盖模型，**压过文件里的 `model`** |
| `ANTHROPIC_DEFAULT_MODEL` | 默认模型，**只在没有文件设 `model` 时生效** |
| `CLAUDE_CONFIG_DIR` | 换掉 `~/.claude` |
| `CLAUDE_CODE_MAX_OUTPUT_TOKENS` / `MAX_THINKING_TOKENS` | 单次最大输出 token / 思考 token 预算 |
| `MCP_TIMEOUT` | MCP 服务器启动超时，默认 30000 毫秒 |
| `BASH_DEFAULT_TIMEOUT_MS` / `BASH_MAX_TIMEOUT_MS` / `BASH_MAX_OUTPUT_LENGTH` | Bash 命令超时与输出截断 |
| `DISABLE_AUTOUPDATER` | 设 `1` 关后台自动更新，手动 `claude update` 仍可用 |
| `DISABLE_TELEMETRY` | 关遥测 |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC` | 一次性关掉所有非必要外网请求：自动更新、遥测、错误上报 |
| `CLAUDE_CODE_MAX_CONCURRENT_SUBAGENTS` | 并发子 Agent 上限，默认 20 |
| `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` | 子 Agent 嵌套层数，默认 3，设 `1` 关闭嵌套 |

**`DISABLE_TELEMETRY` 的取值不符合直觉**

它设成 `0` 或 `false` **也是关闭遥测**。要重新打开只能把变量 unset。这跟大多数开关变量的行为相反。

设置文件里用 `env` 块也能设，比如 `{"env": {"CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH": "2"}}`。

## 排障

配置不生效时，按这个顺序查：

| 步骤 | 命令 | 看什么 |
| --- | --- | --- |
| 1 | `/status` | 实际加载了哪些设置文件、哪个托管源在生效 |
| 2 | `/context` | CLAUDE.md 和规则文件到底进上下文了没 |
| 3 | `/permissions` | 当前所有权限规则，以及每条来自哪个文件 |
| 4 | `claude doctor` | JSON 语法错误、被跳过的无效条目 |
| 5 | `claude --safe-mode` | 关掉所有自定义，确认是不是配置引起的 |

::: details 我的值被别的地方覆盖了
三种可能：① 更高层设了同一个 key（看优先级栈）；② 有 flag 或环境变量按逐对约定压过了它；③ 少数安全相关的 key，Claude Code 会取**任意层里更严格的那个值**，哪怕在低层。
:::

::: details 设置文件语法错了会怎样
JSON 无效或某个值不合法，Claude Code 会跳过整个文件或那一条，交互式会话里弹无效设置对话框。

**`-p` 模式下不弹框，静默忽略。** CI 里配置突然失效，先跑一次 `claude doctor` 确认。
:::

::: details 改了 CLAUDE.md，当前会话没反应
CLAUDE.md 在会话开始时装进上下文，中途改不会重新加载（提示缓存也是这个原因）。新开一个会话。

Skills 和 Subagents 不一样——`~/.claude/agents/` 和 `.claude/agents/` 是被监听的，改了几秒内生效。但**新建一个原先不存在的 `agents` 目录**需要重启。
:::

## 接下来

- [扩展机制](/05-agent/claude-code-extend) — Skills / 斜杠命令 / Hooks / Subagents
- [Headless 与 SDK](/05-agent/claude-code-headless) — 无人值守时权限怎么配
- [沙箱与隔离](/09-production/sandbox) — 配置之外的硬隔离
- [给 Agent 写提示词](/03-prompting/agent-prompts) — CLAUDE.md 本质上就是提示词工程
