import { defineConfig } from 'vitepress'

// 侧边栏即课程大纲。每个模块一个数组，nav 与 sidebar 共用。
const sidebar = {
  '/00-foundations/': [
    {
      text: '模块 0 · 起步与地基',
      items: [
        { text: '本模块导读', link: '/00-foundations/' },
        { text: '全景图：三层心智模型', link: '/00-foundations/landscape' },
        { text: 'LLM 必备概念', link: '/00-foundations/concepts-llm' },
        { text: 'Agent 到底是什么', link: '/00-foundations/concepts-agent' },
        { text: '工作流 vs Agent：怎么选', link: '/00-foundations/workflow-vs-agent' },
        { text: '本地模型 vs 云端 API', link: '/00-foundations/local-vs-cloud' },
        { text: '硬件规划：从一台机器开始', link: '/00-foundations/hardware-planning' },
        { text: '环境准备', link: '/00-foundations/env-setup' },
        { text: 'Docker 速成', link: '/00-foundations/docker-primer' },
        { text: '安全基线：第一天就别裸奔', link: '/00-foundations/security-baseline' },
        { text: '术语表', link: '/00-foundations/glossary' },
      ],
    },
  ],

  '/01-local-llm/': [
    {
      text: '模块 1 · 本地大模型',
      items: [
        { text: '本模块导读', link: '/01-local-llm/' },
        { text: '硬件与显存估算', link: '/01-local-llm/hardware' },
        { text: 'Ollama 完全指南', link: '/01-local-llm/ollama' },
        { text: 'Ollama 进阶调优', link: '/01-local-llm/ollama-advanced' },
        { text: 'LM Studio', link: '/01-local-llm/lmstudio' },
        { text: 'llama.cpp 与 llama-server', link: '/01-local-llm/llamacpp' },
        { text: 'vLLM / SGLang：高吞吐推理', link: '/01-local-llm/vllm-sglang' },
        { text: '其他运行时横评', link: '/01-local-llm/other-runtimes' },
        { text: '开源模型选型', link: '/01-local-llm/model-selection' },
        { text: '量化详解', link: '/01-local-llm/quantization' },
        { text: 'OpenAI 兼容层', link: '/01-local-llm/openai-compatible' },
        { text: '嵌入与重排模型', link: '/01-local-llm/embeddings-rerank' },
        { text: '本地多模态与语音', link: '/01-local-llm/multimodal-speech' },
        { text: '性能测试与调优', link: '/01-local-llm/benchmark-tuning' },
      ],
    },
  ],

  '/02-model-api/': [
    {
      text: '模块 2 · 云端模型与网关',
      items: [
        { text: '本模块导读', link: '/02-model-api/' },
        { text: 'Claude API', link: '/02-model-api/claude-api' },
        { text: 'OpenAI 与 Gemini', link: '/02-model-api/openai-gemini' },
        { text: '国内模型厂商', link: '/02-model-api/china-providers' },
        { text: 'OpenRouter：一个 Key 打天下', link: '/02-model-api/openrouter' },
        { text: 'LiteLLM：自建统一网关', link: '/02-model-api/litellm' },
        { text: '成本、限流与缓存', link: '/02-model-api/cost-control' },
        { text: '模型路由与降级', link: '/02-model-api/routing-fallback' },
        { text: '密钥管理', link: '/02-model-api/key-management' },
      ],
    },
  ],

  '/03-prompting/': [
    {
      text: '模块 3 · 提示与上下文工程',
      items: [
        { text: '本模块导读', link: '/03-prompting/' },
        { text: '提示词基础', link: '/03-prompting/basics' },
        { text: '结构化输出', link: '/03-prompting/structured-output' },
        { text: '工具调用原理', link: '/03-prompting/tool-calling' },
        { text: '上下文工程', link: '/03-prompting/context-engineering' },
        { text: '写给 Agent 的系统提示词', link: '/03-prompting/agent-prompts' },
        { text: '提示词评估与迭代', link: '/03-prompting/eval' },
      ],
    },
  ],

  '/04-workflow/': [
    {
      text: '模块 4 · 确定性工作流',
      items: [
        { text: '本模块导读', link: '/04-workflow/' },
        { text: 'n8n 部署', link: '/04-workflow/n8n-install' },
        { text: 'n8n 核心概念', link: '/04-workflow/n8n-concepts' },
        { text: '数据结构与表达式', link: '/04-workflow/n8n-data' },
        { text: '触发器全解', link: '/04-workflow/n8n-triggers' },
        { text: '错误处理与重试', link: '/04-workflow/n8n-error' },
        { text: '子工作流与模块化', link: '/04-workflow/n8n-subworkflow' },
        { text: 'Code 节点', link: '/04-workflow/n8n-code' },
        { text: 'AI 节点体系', link: '/04-workflow/n8n-ai-nodes' },
        { text: 'AI Agent 节点', link: '/04-workflow/n8n-agent-node' },
        { text: '队列模式与扩展', link: '/04-workflow/n8n-scale' },
        { text: '安全与运维', link: '/04-workflow/n8n-security' },
        { text: '实用配方集', link: '/04-workflow/n8n-recipes' },
        { text: 'Dify：LLMOps 平台', link: '/04-workflow/dify' },
        { text: '替代方案横评', link: '/04-workflow/alternatives' },
      ],
    },
  ],

  '/05-agent/': [
    {
      text: '模块 5 · AI Agent 运行时',
      items: [
        { text: '本模块导读', link: '/05-agent/' },
        { text: 'Agent 解剖：循环怎么跑', link: '/05-agent/agent-anatomy' },
      ],
    },
    {
      text: 'OpenClaw',
      items: [
        { text: '安装部署', link: '/05-agent/openclaw-install' },
        { text: '架构解析', link: '/05-agent/openclaw-architecture' },
        { text: '接入模型（本地 & API）', link: '/05-agent/openclaw-models' },
        { text: '消息渠道', link: '/05-agent/openclaw-channels' },
        { text: 'Skills 开发', link: '/05-agent/openclaw-skills' },
        { text: '权限与沙箱', link: '/05-agent/openclaw-security' },
        { text: '运维：守护、日志、升级', link: '/05-agent/openclaw-ops' },
      ],
    },
    {
      text: 'Claude Code',
      items: [
        { text: '当作 Agent 运行时', link: '/05-agent/claude-code' },
        { text: '记忆与配置', link: '/05-agent/claude-code-config' },
        { text: '扩展：Skills / Hooks / Subagents', link: '/05-agent/claude-code-extend' },
        { text: 'Headless 与 SDK', link: '/05-agent/claude-code-headless' },
      ],
    },
    {
      text: '其他方案',
      items: [
        { text: '编码 Agent 横评', link: '/05-agent/coding-agents' },
        { text: 'Agent 开发框架', link: '/05-agent/frameworks' },
        { text: '多 Agent 协作模式', link: '/05-agent/multi-agent' },
        { text: '浏览器与 GUI 自动化', link: '/05-agent/browser-agent' },
      ],
    },
  ],

  '/06-mcp/': [
    {
      text: '模块 6 · MCP 与工具生态',
      items: [
        { text: '本模块导读', link: '/06-mcp/' },
        { text: 'MCP 协议原理', link: '/06-mcp/protocol' },
        { text: '客户端接入', link: '/06-mcp/clients' },
        { text: '常用 Server 清单', link: '/06-mcp/servers' },
        { text: '手写一个 MCP Server', link: '/06-mcp/build-server' },
        { text: '传输与鉴权', link: '/06-mcp/transport-auth' },
        { text: 'MCP 安全', link: '/06-mcp/security' },
        { text: '什么该做成工具', link: '/06-mcp/tools-vs-scripts' },
      ],
    },
  ],

  '/07-rag-memory/': [
    {
      text: '模块 7 · 记忆与知识库',
      items: [
        { text: '本模块导读', link: '/07-rag-memory/' },
        { text: 'RAG 原理', link: '/07-rag-memory/rag-basics' },
        { text: '文档解析与切分', link: '/07-rag-memory/chunking' },
        { text: '向量数据库选型', link: '/07-rag-memory/vector-db' },
        { text: '检索策略与重排', link: '/07-rag-memory/retrieval' },
        { text: 'GraphRAG 与结构化知识', link: '/07-rag-memory/graphrag' },
        { text: 'Agent 长期记忆', link: '/07-rag-memory/agent-memory' },
        { text: 'RAG 评估', link: '/07-rag-memory/rag-eval' },
        { text: '全本地 RAG 实战', link: '/07-rag-memory/local-rag-stack' },
      ],
    },
  ],

  '/08-fleet/': [
    {
      text: '模块 8 · 多机编排：董事长模式',
      items: [
        { text: '本模块导读', link: '/08-fleet/' },
        { text: '拓扑设计', link: '/08-fleet/topology' },
        { text: '组网：让机器互相看见', link: '/08-fleet/networking' },
        { text: '远程执行', link: '/08-fleet/remote-exec' },
        { text: '指挥中枢设计', link: '/08-fleet/command-center' },
        { text: '任务派发模式', link: '/08-fleet/dispatch' },
        { text: '队列与状态机', link: '/08-fleet/queue' },
        { text: '结果回收与汇总', link: '/08-fleet/report-back' },
        { text: 'ChatOps：消息软件当遥控器', link: '/08-fleet/chatops' },
        { text: '定时与事件驱动', link: '/08-fleet/scheduling' },
        { text: 'Worker 标准化', link: '/08-fleet/worker-image' },
        { text: '完整案例走通', link: '/08-fleet/case-study' },
      ],
    },
  ],

  '/09-production/': [
    {
      text: '模块 9 · 生产化与运维',
      items: [
        { text: '本模块导读', link: '/09-production/' },
        { text: '安全加固', link: '/09-production/security' },
        { text: '提示注入防御', link: '/09-production/prompt-injection' },
        { text: '密钥与凭据', link: '/09-production/secrets' },
        { text: '沙箱与隔离', link: '/09-production/sandbox' },
        { text: '可观测性', link: '/09-production/observability' },
        { text: '成本监控', link: '/09-production/cost' },
        { text: '评估与回归测试', link: '/09-production/evaluation' },
        { text: '可靠性设计', link: '/09-production/reliability' },
        { text: '备份与灾备', link: '/09-production/backup' },
        { text: '故障排查手册', link: '/09-production/troubleshooting' },
      ],
    },
  ],

  '/10-projects/': [
    {
      text: '模块 10 · 实战项目',
      items: [
        { text: '本模块导读', link: '/10-projects/' },
        { text: '项目一 · 个人事务助理', link: '/10-projects/p1-personal-assistant' },
        { text: '项目二 · 信息监控与告警', link: '/10-projects/p2-monitor-alert' },
        { text: '项目三 · 私有知识库问答', link: '/10-projects/p3-local-rag' },
        { text: '项目四 · 内容生产流水线', link: '/10-projects/p4-content-pipeline' },
        { text: '项目五 · 分布式 Agent 舰队', link: '/10-projects/p5-agent-fleet' },
      ],
    },
  ],

  '/appendix/': [
    {
      text: '附录',
      items: [
        { text: '附录导读', link: '/appendix/' },
        { text: '命令速查', link: '/appendix/cheatsheet' },
        { text: '选型决策表', link: '/appendix/decision-tables' },
        { text: '资源与社区', link: '/appendix/resources' },
        { text: '本站维护约定', link: '/appendix/contributing' },
        { text: '更新日志', link: '/appendix/changelog' },
      ],
    },
  ],
}

export default defineConfig({
  title: 'AI 工作流手册',
  description: '本地化 AI 工作流与 Agent 自动化：从小白到精通',
  lang: 'zh-CN',
  cleanUrls: true,
  lastUpdated: true,
  // 内容已全部落地，死链一律视为错误。
  // 另有 scripts/check-links.py 做更严的校验（连锚点一起查），走 pnpm check。
  ignoreDeadLinks: false,

  markdown: {
    lineNumbers: true,
    container: {
      tipLabel: '提示',
      warningLabel: '注意',
      dangerLabel: '警告',
      infoLabel: '信息',
      detailsLabel: '详细信息',
    },
  },

  themeConfig: {
    outline: { level: [2, 3], label: '本页目录' },

    nav: [
      { text: '开始', link: '/00-foundations/' },
      {
        text: '基础设施',
        items: [
          { text: '模块 1 · 本地大模型', link: '/01-local-llm/' },
          { text: '模块 2 · 云端 API 与网关', link: '/02-model-api/' },
          { text: '模块 3 · 提示与上下文工程', link: '/03-prompting/' },
        ],
      },
      {
        text: '两条主线',
        items: [
          { text: '模块 4 · 确定性工作流（n8n）', link: '/04-workflow/' },
          { text: '模块 5 · AI Agent 运行时', link: '/05-agent/' },
          { text: '模块 6 · MCP 与工具生态', link: '/06-mcp/' },
          { text: '模块 7 · 记忆与知识库', link: '/07-rag-memory/' },
        ],
      },
      {
        text: '进阶',
        items: [
          { text: '模块 8 · 多机编排', link: '/08-fleet/' },
          { text: '模块 9 · 生产化', link: '/09-production/' },
          { text: '模块 10 · 实战项目', link: '/10-projects/' },
        ],
      },
      { text: '附录', link: '/appendix/' },
    ],

    sidebar,

    search: {
      provider: 'local',
      options: {
        locales: {
          root: {
            translations: {
              button: { buttonText: '搜索文档', buttonAriaLabel: '搜索文档' },
              modal: {
                noResultsText: '无法找到相关结果',
                resetButtonTitle: '清除查询条件',
                footer: { selectText: '选择', navigateText: '切换', closeText: '关闭' },
              },
            },
          },
        },
      },
    },

    docFooter: { prev: '上一篇', next: '下一篇' },
    darkModeSwitchLabel: '主题',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',
    sidebarMenuLabel: '菜单',
    returnToTopLabel: '回到顶部',
    lastUpdated: { text: '最后更新于' },

    footer: {
      message: '个人学习笔记 · 内容以实测为准，版本变动请以上游官方文档为准',
      copyright: 'AI 工作流手册',
    },
  },
})
