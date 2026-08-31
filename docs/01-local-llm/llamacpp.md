# llama.cpp 与 llama-server

> **最后实测**：2026-08-31 · **对应版本**：llama.cpp release `b10712`（2026-08）

Ollama 和 LM Studio 底下跑的都是 llama.cpp。这一章讲什么时候值得跳过封装直接用它，以及那些封装没暴露出来的能力。

## 什么时候需要它

| 你的需求 | Ollama 够不够 | 说明 |
| --- | --- | --- |
| 跑个模型聊天 | ✅ 够 | 别折腾 |
| 调上下文、KV 量化 | ✅ 够 | Ollama 有对应环境变量 |
| **精确控制 GPU 卸载层数** | ❌ | `-ngl` 只有 llama.cpp 有 |
| **按张量粒度分配到 CPU/GPU** | ❌ | `-ot` / `--n-cpu-moe` |
| **GBNF 语法强约束输出** | ❌ | 让模型**物理上不可能**输出错误格式 |
| **投机解码** | 部分 | Ollama 有 MTP 支持，但草稿模型配置更灵活的是 llama.cpp |
| **不均等多卡按比例分配** | ❌ | `-ts 3,1` |
| **一个进程一套 KV 精度** | ❌ | Ollama 的 KV 量化是全局的 |
| 内置 rerank 端点 | ❌ | `--rerank` |
| Anthropic Messages API 兼容 | ✅ 两者都有 | — |

**一句话**：Ollama 是"够用的默认值"，llama.cpp 是"所有旋钮都给你"。**先用 Ollama，卡住了再来这里。**

## 装二进制还是自己编译

优先装官方预编译二进制。llama.cpp 每天发好几个 release（版本号形如 `b10712`），Releases 页提供的产物覆盖：

| 平台 | 产物 |
| --- | --- |
| macOS | `macos-arm64` / `macos-x64` |
| Linux | `ubuntu-arm64` / `ubuntu-x64` / `ubuntu-rocm-*` / `ubuntu-openvino-*` / `s390x` |
| Windows | 多个 CUDA 版本（如 `cuda-12.4-x64`、`cuda-13.3-x64`、`cuda-13.4-arm64`） |
| Android | `android-arm64` |

macOS 上也可以直接：

```bash
brew install llama.cpp
```

### 需要自己编译的情况

- 要特定的后端组合（比如同时 CUDA + 某个实验特性）
- 要最新的、还没进 release 的提交
- 平台没有预编译产物

CPU 版：

```bash
cmake -B build
```

```bash
cmake --build build --config Release -j
```

CUDA 版：

```bash
cmake -B build -DGGML_CUDA=ON
```

编译产物在 `build/bin/`，主要有 `llama-server`、`llama-cli`、`llama-bench`、`llama-quantize`、`llama-imatrix`。

**直接从 Hugging Face 拉模型，不用手动下 GGUF**

`-hf` 参数会自动下载并缓存：

```bash
llama-server -hf ggml-org/GLM-4.7-Flash-GGUF:Q4_K_M
```

冒号后面是量化档，**不给的话默认 `Q4_K_M`**（找不到就用仓库里第一个文件）。多模态模型的 `mmproj` 也会自动一起下。

私有仓库用 `-hft` 传 token，或设 `HF_TOKEN` 环境变量。

## llama-server 的定位

`llama-server` 不只是"一个推理进程"。截至 `b10712`，它自带：

- OpenAI 兼容的 chat completions / responses / embeddings
- **Anthropic Messages API 兼容**
- rerank 端点
- 连续批处理 + 多用户并行
- 多模态（图片、音频、视频）
- Prometheus 监控端点
- JSON Schema / GBNF 约束输出
- assistant 消息预填充（类似 Claude API 的 prefill）
- 对几乎任意模型的函数调用支持
- 投机解码
- 内置 Web UI
- **路由模式**（一个进程管多个模型，按需加载）

## 关键参数

启动一个基本服务：

```bash
llama-server -m ./model.gguf -c 65536 --host 0.0.0.0 --port 8080
```

### 内存与上下文

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `-c, --ctx-size N` | 0（读模型元数据） | **上下文长度**，最重要的参数 |
| `-ngl, --n-gpu-layers N` | `auto` | 放到显存的层数，可写数字、`auto` 或 `all` |
| `-fa, --flash-attn [on\|off\|auto]` | `auto` | Flash Attention |
| `-ctk, --cache-type-k TYPE` | `f16` | K cache 精度：`f32` `f16` `bf16` `q8_0` `q4_0` `q4_1` `iq4_nl` `q5_0` `q5_1` |
| `-ctv, --cache-type-v TYPE` | `f16` | V cache 精度，同上 |
| `-b, --batch-size N` | 2048 | 逻辑最大批大小 |
| `-ub, --ubatch-size N` | 512 | 物理最大批大小 |
| `-lm, --load-mode MODE` | `auto` | `mmap` / `mlock` / `mmap+mlock` / `dio` / `none`。**取代了旧的 `--mmap` `--mlock` `--direct-io`** |

::: tip `-fit` 会自动帮你把参数调到刚好装得下
llama.cpp 现在默认开启 `-fit on`：**未显式设置的参数会被自动调整以适配设备内存**。

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `-fit [on\|off]` | `on` | 是否自动适配 |
| `-fitt, --fit-target MiB` | 1024 | 每个设备保留的余量（MiB），可按设备逗号分隔 |
| `-fitc, --fit-ctx N` | 4096 | `--fit` 能设的最小上下文 |

这意味着**你不显式给 `-c` 的话，上下文可能被自动缩到 4096**——和 Ollama 一样的坑。跑 Agent 时务必显式写 `-c 65536`。
:::

### 多 GPU 与 CPU 卸载

| 参数 | 说明 |
| --- | --- |
| `-sm, --split-mode` | `none`（只用一张）/ `layer`（默认，按层切，流水线）/ `row`（按行切，并行）/ `tensor`（实验） |
| `-ts, --tensor-split N0,N1` | 按比例分配，如 `3,1` 表示第一张卡拿 3/4 |
| `-mg, --main-gpu INDEX` | `split-mode=none` 时用哪张卡 |
| `-dev, --device dev1,dev2` | 指定设备，`--list-devices` 查看可用设备 |
| `-cmoe, --cpu-moe` | **所有 MoE 专家权重放 CPU** |
| `-ncmoe, --n-cpu-moe N` | 前 N 层的 MoE 专家权重放 CPU |
| `-ncffn, --n-cpu-ffn N` | 前 N 层的稠密 FFN 权重放 CPU（非 MoE 模型用这个） |
| `-ot, --override-tensor 模式=类型` | 按张量名正则覆盖缓冲区类型，最细粒度 |

::: tip 显存差一点装不下大 MoE？先试 `--n-cpu-moe`
MoE 模型每次推理只激活一小部分专家，把专家权重放 CPU 的性能损失**远小于按层平均切分**。

```bash
llama-server -m ./moe-model.gguf -c 65536 --n-cpu-moe 24
```

从小数字试起（比如 8），逐步加大到刚好不 OOM。这条路能让 24GB 显存跑起原本需要 48GB 的 MoE 模型。
:::

### 服务与并发

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--host` | `127.0.0.1` | 监听地址；`.sock` 结尾则绑 Unix socket |
| `--port` | 8080 | 端口 |
| `-np, --parallel N` | -1（自动） | 服务槽位数 |
| `-cb, --cont-batching` | 启用 | 连续批处理（动态批） |
| `--api-key KEY` | 无 | API key，逗号分隔可多个 |
| `--api-key-file FNAME` | — | 从文件读 key，一行一个 |
| `--ssl-key-file` / `--ssl-cert-file` | — | HTTPS |
| `--cors-origins ORIGINS` | `*` | CORS 白名单；特殊值 `localhost` 只回显 localhost |
| `--cache-prompt` | **启用** | 提示词缓存（省 TTFT） |
| `--cache-reuse N` | 0 | 通过 KV shifting 复用缓存的最小块大小 |
| `-cram, --cache-ram N` | 8192 MiB | 缓存上限；`-1` 无限，`0` 禁用 |
| `--metrics` | 关 | Prometheus 端点 |
| `--slots` | 启用 | 槽位监控端点 |
| `-to, --timeout N` | 3600 | 读写超时（秒） |

### 对话与推理格式

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--jinja` | **启用** | 用 Jinja 模板引擎处理对话模板 |
| `--chat-template` / `--chat-template-file` | 读模型元数据 | 自定义模板。内置模板包括 chatml、llama2/3/4、mistral 各版本、deepseek 系、gpt-oss、granite 系、kimi-k2、gemma、phi3/4、hunyuan、exaone、seed_oss 等 |
| `-rea, --reasoning [on\|off\|auto]` | `auto` | 是否启用思考 |
| `--reasoning-format` | `auto` | `none` 不解析 / `deepseek` 放进 `message.reasoning_content` / `deepseek-legacy` 两边都放 |
| `--reasoning-effort LEVEL` | `default` | `minimal` / `low` / `medium` / `high` / `xhigh` / `max` |
| `--reasoning-budget N` | -1 | 思考的 token 预算，`0` 立即结束思考 |
| `--prefill-assistant` | 启用 | 最后一条是 assistant 消息时做预填充 |

::: warning `--reasoning-format` 决定了思考内容放哪，接 Agent 时很关键
思考型模型会输出一大段推理过程。这段东西：

- 放在 `message.content` 里 → Agent 框架会把它当成给用户的回答，一团糟
- 放在 `message.reasoning_content` 里 → 框架可以选择丢弃或折叠

如果 Agent 的输出里混进了大段自言自语，先检查这个参数。
:::

### 内置 Agent 能力（实验）

`b10712` 的 `llama-server` 带了一组实验性的 Agent 功能：

| 参数 | 说明 |
| --- | --- |
| `--tools TOOL1,TOOL2` | 启用内置工具。可用：`read_file` `file_glob_search` `grep_search` `exec_shell_command` `write_file` `edit_file` `get_info`；`all` 全开 |
| `--tools-runtime OPTION` | 工具的执行环境：`docker:<image>` / `podman:<image>` / `docker-container:<id>` / `ssh:<target>` |
| `--mcp-servers-config PATH` | MCP server 定义文件（Cursor 兼容格式） |
| `--mcp-servers-json JSON` | 内联 MCP 配置 |
| `-ag, --agent` | 一次性打开 CORS 代理和全部内置工具 |

::: danger `exec_shell_command` 就是给模型一个 shell
官方在每个相关参数上都写了 "do not enable in untrusted environments"。启用后，**模型输出什么命令，服务器就执行什么命令**。

- 提示注入可以直接变成远程代码执行，见[提示注入防御](/09-production/prompt-injection)
- 至少要配 `--tools-runtime docker:<image>` 把执行放进容器
- 出于安全考虑，开启这些参数会自动把 `--cors-origins` 限制到 localhost——**别去覆盖这个限制**

这是很好的实验玩具，但**生产环境请走 [MCP](/06-mcp/) 那条正规路线**，工具的权限边界在那边可控得多。
:::

### 路由模式：一个进程管多个模型

```bash
llama-server --models-dir /data/models --models-max 4
```

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `--models-dir PATH` | 关 | 模型目录，开启路由模式 |
| `--models-preset PATH` | 关 | INI 格式的模型预设 |
| `--models-max N` | 4 | 同时加载的模型数上限，`0` 无限 |
| `--models-autoload` | 启用 | 请求到达时自动加载 |

这让 llama-server 具备了类似 Ollama 的"按模型名路由"能力，`/v1/models` 会返回目录里的所有模型。

## GBNF 语法约束输出

这是 llama.cpp 相对 Ollama 最有价值的独有能力：**在采样阶段就禁止模型生成不合语法的 token**。

不是"提示模型输出 JSON"，是**物理上让它输出不了非 JSON**。

| 参数 | 说明 |
| --- | --- |
| `--grammar GRAMMAR` | 内联 GBNF 语法 |
| `--grammar-file FNAME` | 从文件读语法 |
| `-j, --json-schema SCHEMA` | 直接给 JSON Schema，如 `{}` 表示任意 JSON 对象 |
| `-jf, --json-schema-file FILE` | 从文件读 JSON Schema |

### 最省事的用法：直接给 JSON Schema

```bash
llama-server -m ./model.gguf -c 32768 --json-schema-file ./out-schema.json
```

带 `$ref` 的复杂 Schema 官方建议先用 `example/json_schema_to_grammar.py` 转成 GBNF 再用 `--grammar`。

### GBNF 语法速览

GBNF 是 BNF 加了一些正则风格的扩展。规则形式：

```
非终结符 ::= 序列...
```

| 语法 | 含义 |
| --- | --- |
| `"文本"` | 字面量 |
| `[a-z]` | 字符范围 |
| `[^\n]` | 取反 |
| `\|` | 或 |
| `()` | 分组 |
| `*` `+` `?` | 零次以上 / 一次以上 / 可选 |
| `{m}` `{m,}` `{m,n}` | 精确/至少/区间重复 |
| `\xXX` `\uXXXX` `\UXXXXXXXX` | Unicode 转义 |

非终结符必须是**小写带连字符的单词**（如 `check-mate`）。入口规则必须叫 `root`。

一个约束"只能回答是/否 + 一句理由"的例子：

```
root ::= answer "|" reason
answer ::= "YES" | "NO"
reason ::= [^\n]{5,200}
```

**GBNF 还能约束到 tokenizer 的特定 token**

官方文档提到，GBNF 支持匹配 tokenizer 的具体 token 而不只是字符序列，用来约束 `<think>` / `</think>` 这类特殊标记很有用。

完整语法参考：[llama.cpp/grammars/README.md](https://github.com/ggml-org/llama.cpp/blob/master/grammars/README.md)

**什么时候用 GBNF、什么时候用提示词**，见[模块 3 · 结构化输出](/03-prompting/structured-output)。一句话：**能用 Schema 约束就别靠提示词祈祷**。

## 投机解码

用一个小的"草稿模型"先猜几个 token，大模型批量验证。命中率高时能明显提速。

| 参数 | 默认 | 说明 |
| --- | --- | --- |
| `-md, --spec-draft-model FNAME` | 无 | 草稿模型路径 |
| `-hfd, --spec-draft-hf` | 无 | 从 HF 拉草稿模型 |
| `--spec-draft-n-max N` | 3 | 每步草稿 token 数 |
| `--spec-draft-n-min N` | 0 | 最少草稿 token 数 |
| `-ngld, --spec-draft-ngl N` | `auto` | 草稿模型的 GPU 层数 |
| `--spec-type TYPE` | `none` | `draft-simple` / `draft-eagle3` / `draft-mtp` / `ngram-*` 等 |

::: warning 旧参数名已经被移除
`--draft` / `--draft-max` / `--draft-min` / `--spec-ngram-size-n` 等**已经删掉**，运行时会直接提示改用新名字。网上两年前的教程基本都用旧名，照抄会报错。
:::

草稿模型要和主模型**同一个 tokenizer 家族**，否则无法验证。通常用同系列的最小尺寸（例如 27B 主模型配 0.6B 草稿模型）。

## 和 Ollama 混用

一个务实的组合：

```
日常聊天 / 试模型  ────► Ollama（11434）
                          │
需要强约束输出的任务 ──► llama-server（8080）+ --json-schema
                          │
                          ▼
               LiteLLM 网关统一成一个模型列表
```

两个服务都暴露 `/v1`，前面挂一个 [LiteLLM](/02-model-api/litellm)，对上层就是同一张模型表。这也是[混合路由](/00-foundations/local-vs-cloud#混合路由-最终形态)的本地半边。

## 常见问题

### 上下文只有 4096，明明模型支持 256K

`-c` 默认是 0（从模型元数据读），但 `-fit on`（默认开）会为了装进显存自动把它缩小，下限是 `-fitc` 的 4096。

**显式写 `-c 65536`**。如果显存不够会直接报错，那是好事——总比悄悄缩到 4K 强。

### 报错说 `--draft-max` 不是有效参数

参数改名了。用 `--spec-draft-n-max`。见上面[投机解码](#投机解码)那一节。

### 想让某几个张量留在 GPU、其余去 CPU

用 `-ot`，支持正则：

```bash
llama-server -m ./model.gguf -ot "\.ffn_.*_exps\.=CPU"
```

这是最细粒度的控制手段，也最容易配错。**先试 `--n-cpu-moe`，不够再上 `-ot`。**

### 多用户请求时互相拖慢

`-np` 默认是自动。显式设置槽位数，并确认连续批处理开着（`-cb` 默认开）。

不过说到底，**llama.cpp 不是为高并发设计的**。真的要扛并发请上 [vLLM / SGLang](/01-local-llm/vllm-sglang)。

## 接下来

- 高并发场景 → [vLLM / SGLang](/01-local-llm/vllm-sglang)
- 自己动手量化模型 → [量化详解](/01-local-llm/quantization)
- 结构化输出的完整方法论 → [模块 3 · 结构化输出](/03-prompting/structured-output)
- 用 `llama-bench` 做基准测试 → [性能测试与调优](/01-local-llm/benchmark-tuning)
- 把它接进网关 → [模块 2 · LiteLLM](/02-model-api/litellm)
