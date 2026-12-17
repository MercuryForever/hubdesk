#!/usr/bin/env node
import { createInterface } from 'node:readline';
import {
  ackMessage,
  addLog,
  buildContextText,
  claimMessage,
  createStore,
  doneMessage,
  formatAgentList,
  formatMessage,
  formatProjectList,
  formatSearchResults,
  getContext,
  getEvents,
  getInbox,
  getNorms,
  getNotes,
  getOverview,
  getToday,
  getTodos,
  initProject,
  listAgents,
  listProjects,
  parseTags,
  registerAgent,
  replyMessage,
  resolveConfig,
  searchWorkbench,
  sendMessage,
  updateDoc,
} from './core.mjs';

function storeAndConfig() {
  const config = resolveConfig();
  return { store: createStore(), config };
}

const VERSION = '0.1.0';
const PROTOCOL_VERSION = '2025-03-26';

const tools = [
  {
    name: 'workdesk_context',
    description:
      '读取项目在当前工作台中的共享记忆：概览、计划、当前进度与最近进展。开始项目工作前先调用它。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目标识 slug，例如 workdesk' },
        recentLogs: { type: 'number', description: '返回最近几条进展，默认 8' },
      },
      required: ['project'],
      additionalProperties: false,
    },
    async handler(args) {
      const recentLogs = Number(args.recentLogs) > 0 ? Number(args.recentLogs) : 8;
      const { project, docs } = await getContext(createStore(), args.project, { recentLogs });
      return buildContextText(project, docs, recentLogs);
    },
  },
  {
    name: 'workdesk_search',
    description: '在工作台的项目资料中按关键词搜索，可按项目标识限定范围。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词' },
        project: { type: 'string', description: '可选，限定某个项目 slug' },
        limit: { type: 'number', description: '最多返回条数，默认 20' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    async handler(args) {
      const results = await searchWorkbench(createStore(), {
        query: args.query,
        project: args.project,
        limit: Number(args.limit) > 0 ? Number(args.limit) : 20,
      });
      return formatSearchResults(results, args.query);
    },
  },
  {
    name: 'workdesk_list',
    description: '列出工作台中的所有项目及其描述与最近更新时间。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async handler() {
      return formatProjectList(await listProjects(createStore()));
    },
  },
  {
    name: 'workdesk_init',
    description: '在工作台中初始化一个新项目，并创建概览/计划/进度三份初始文档。',
    inputSchema: {
      type: 'object',
      properties: {
        slug: { type: 'string', description: '项目标识（小写字母、数字、连字符/下划线）' },
        name: { type: 'string', description: '项目显示名称' },
        description: { type: 'string' },
        repoUrl: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
      },
      required: ['slug'],
      additionalProperties: false,
    },
    async handler(args) {
      const project = await initProject(createStore(), {
        slug: args.slug,
        name: args.name || args.slug,
        description: args.description || '',
        repoUrl: args.repoUrl || '',
        tags: parseTags(args.tags),
      });
      return `已创建项目「${project.name}」(${project.slug})`;
    },
  },
  {
    name: 'workdesk_update',
    description:
      '更新项目的 readme / plan / status 文档，或写入一份项目资料（note）。内容为 Markdown；更新已有文档前先用 workdesk_context 读取最新内容。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目标识 slug' },
        kind: { type: 'string', enum: ['readme', 'plan', 'status', 'note'] },
        content: { type: 'string', description: '完整 Markdown 内容' },
        title: { type: 'string', description: '标题（note 新建时使用）' },
        tags: { type: 'array', items: { type: 'string' } },
        source: { type: 'string', description: '写入来源，如 agent 名称' },
        noteId: { type: 'string', description: '更新已有 note 时传入其 id' },
      },
      required: ['project', 'kind', 'content'],
      additionalProperties: false,
    },
    async handler(args) {
      const result = await updateDoc(createStore(), args.project, {
        kind: args.kind,
        content: args.content,
        title: args.title,
        tags: args.tags,
        source: args.source,
        noteId: args.noteId,
      });
      return `已更新项目「${args.project}」的${args.kind}文档：${result.id}`;
    },
  },
  {
    name: 'workdesk_log',
    description: '为项目追加一条进展记录（只追加、不覆盖其他记录），适合阶段完成或交接时调用。',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '项目标识 slug' },
        content: { type: 'string', description: '进展内容（Markdown）' },
        source: { type: 'string', description: '来源，如 agent 名称' },
        title: { type: 'string' },
      },
      required: ['project', 'content'],
      additionalProperties: false,
    },
    async handler(args) {
      const doc = await addLog(createStore(), args.project, {
        content: args.content,
        source: args.source || '',
        title: args.title || '',
      });
      return `已为项目「${args.project}」添加进展：${doc.id}`;
    },
  },
  {
    name: 'workdesk_overview',
    description: '工作台总览：项目、待办/笔记/日程计数、今日安排与收件箱未读数，紧凑输出。',
    inputSchema: {
      type: 'object',
      properties: {
        maxChars: { type: 'number', description: '输出字数上限，默认 4000' },
        json: { type: 'boolean', description: '返回 JSON 数据而非文本' },
      },
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const result = await getOverview(store, config, {
        maxChars: Number(args.maxChars) > 0 ? Number(args.maxChars) : 4000,
      });
      if (args.json) {
        const { text, ...data } = result;
        return JSON.stringify(data, null, 2);
      }
      return result.text;
    },
  },
  {
    name: 'workdesk_today',
    description: '今日日程与到期/逾期未完成待办（时区默认 Asia/Shanghai）。',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'number', description: '最多条数，默认 20' } },
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      return (await getToday(store, config, { limit: Number(args.limit) > 0 ? Number(args.limit) : 20 })).text;
    },
  },
  {
    name: 'workdesk_todos',
    description: '待办列表，按未完成、优先级、截止日期排序。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多条数，默认 20' },
        all: { type: 'boolean', description: '包含已完成待办' },
        json: { type: 'boolean', description: '返回 JSON 数据而非文本' },
      },
      additionalProperties: false,
    },
    async handler(args) {
      const result = await getTodos(createStore(), {
        limit: Number(args.limit) > 0 ? Number(args.limit) : 20,
        includeDone: Boolean(args.all),
      });
      return args.json ? JSON.stringify(result.sorted, null, 2) : result.text;
    },
  },
  {
    name: 'workdesk_notes',
    description: '笔记列表，按最近更新排序，含摘要。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '最多条数，默认 10' },
        json: { type: 'boolean', description: '返回 JSON 数据而非文本' },
      },
      additionalProperties: false,
    },
    async handler(args) {
      const result = await getNotes(createStore(), {
        limit: Number(args.limit) > 0 ? Number(args.limit) : 10,
      });
      return args.json ? JSON.stringify(result.notes, null, 2) : result.text;
    },
  },
  {
    name: 'workdesk_events',
    description: '未来若干天的日程列表。',
    inputSchema: {
      type: 'object',
      properties: {
        days: { type: 'number', description: '天数窗口，默认 7' },
        from: { type: 'string', description: '起始日期 YYYY-MM-DD，默认今天' },
        limit: { type: 'number', description: '最多条数，默认 20' },
        json: { type: 'boolean', description: '返回 JSON 数据而非文本' },
      },
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const result = await getEvents(store, config, {
        days: Number(args.days) > 0 ? Number(args.days) : 7,
        from: args.from,
        limit: Number(args.limit) > 0 ? Number(args.limit) : 20,
      });
      return args.json ? JSON.stringify(result.upcoming, null, 2) : result.text;
    },
  },
  {
    name: 'workdesk_norms',
    description: '输出 Hubdesk Agent 规范全文（public-memory 项目 readme）。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async handler() {
      return getNorms(createStore());
    },
  },
  {
    name: 'workdesk_agent_register',
    description: '注册或更新当前 agent（身份来自 WORKDESK_AGENT_ID 或 config agentId），并刷新在线时间。',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: '显示名称' },
        kind: { type: 'string', description: 'agent 类型，默认 muse' },
        capabilities: { type: 'array', items: { type: 'string' }, description: '能力标签' },
      },
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const agent = await registerAgent(store, config, {
        name: args.name || '',
        kind: args.kind || 'muse',
        capabilities: args.capabilities,
      });
      return `已注册 agent ${agent.id}`;
    },
  },
  {
    name: 'workdesk_agent_list',
    description: '列出已注册 agent 及最后在线时间。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    async handler() {
      const { store, config } = storeAndConfig();
      return formatAgentList(await listAgents(store), config.timezone);
    },
  },
  {
    name: 'workdesk_inbox',
    description: '查看发给当前 agent（含广播）的收件箱消息。',
    inputSchema: {
      type: 'object',
      properties: {
        unread: { type: 'boolean', description: '只看未读' },
        all: { type: 'boolean', description: '包含已完成' },
        json: { type: 'boolean', description: '返回 JSON 数据而非文本' },
      },
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const mine = await getInbox(store, config, {
        unreadOnly: Boolean(args.unread),
        includeDone: Boolean(args.all),
      });
      if (args.json) return JSON.stringify(mine, null, 2);
      if (mine.length === 0) return '收件箱是空的';
      return mine.map((msg) => formatMessage(msg, config.timezone)).join('\n\n');
    },
  },
  {
    name: 'workdesk_send',
    description: '给其他 agent 发送消息/问题/任务/交接，to 为 agent_id 或 *（广播）。',
    inputSchema: {
      type: 'object',
      properties: {
        to: { type: 'string', description: '收件人 agent_id 或 *' },
        body: { type: 'string', description: '消息正文' },
        kind: { type: 'string', enum: ['message', 'question', 'task', 'handoff'], description: '默认 message' },
        subject: { type: 'string' },
        project: { type: 'string', description: '关联项目 slug' },
      },
      required: ['to', 'body'],
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const msg = await sendMessage(store, config, {
        to: args.to,
        kind: args.kind || 'message',
        subject: args.subject || '',
        body: args.body,
        projectSlug: args.project || '',
      });
      return `已发送给 ${args.to}，消息 id ${msg.id}`;
    },
  },
  {
    name: 'workdesk_ack',
    description: '确认收到一条发给自己的消息（id 可用唯一前缀）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: '消息 id 或唯一前缀' } },
      required: ['id'],
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const msg = await ackMessage(store, config, args.id);
      return `已确认消息 ${String(msg.id).slice(0, 8)}（状态 ${msg.status}）`;
    },
  },
  {
    name: 'workdesk_claim',
    description: '认领一条任务消息，带租约防重复处理（id 可用唯一前缀）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '消息 id 或唯一前缀' },
        leaseMinutes: { type: 'number', description: '租约分钟数，默认 120' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const msg = await claimMessage(store, config, args.id, {
        leaseMinutes: Number(args.leaseMinutes) > 0 ? Number(args.leaseMinutes) : 120,
      });
      return `已认领消息 ${String(msg.id).slice(0, 8)}（状态 ${msg.status}）`;
    },
  },
  {
    name: 'workdesk_done',
    description: '完成一条发给自己或自己认领的消息（id 可用唯一前缀）。',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: '消息 id 或唯一前缀' } },
      required: ['id'],
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const msg = await doneMessage(store, config, args.id);
      return `已完成消息 ${String(msg.id).slice(0, 8)}（状态 ${msg.status}）`;
    },
  },
  {
    name: 'workdesk_reply',
    description: '回复一条消息，自动发回原发送者并关联 replyTo。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '原消息 id 或唯一前缀' },
        body: { type: 'string', description: '回复正文' },
        kind: { type: 'string', enum: ['message', 'question', 'task', 'handoff'], description: '默认 message' },
        subject: { type: 'string', description: '默认 Re: 原主题' },
      },
      required: ['id', 'body'],
      additionalProperties: false,
    },
    async handler(args) {
      const { store, config } = storeAndConfig();
      const msg = await replyMessage(store, config, args.id, {
        body: args.body,
        kind: args.kind || 'message',
        subject: args.subject,
      });
      return `已回复 ${msg.to}，消息 id ${msg.id}`;
    },
  },
];

const toolMap = new Map(tools.map((t) => [t.name, t]));

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function sendResult(id, result) {
  send({ jsonrpc: '2.0', id, result });
}

function sendError(id, code, message) {
  send({ jsonrpc: '2.0', id, error: { code, message } });
}

async function handleRequest(message) {
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;

  if (method === 'initialize') {
    if (isNotification) return;
    const requested = params && typeof params.protocolVersion === 'string' ? params.protocolVersion : PROTOCOL_VERSION;
    sendResult(id, {
      protocolVersion: requested || PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: { name: 'workdesk', version: VERSION },
    });
    return;
  }
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'ping') {
    if (!isNotification) sendResult(id, {});
    return;
  }
  if (method === 'tools/list') {
    if (isNotification) return;
    sendResult(id, {
      tools: tools.map((t) => ({
        name: t.name,
        description: t.description,
        inputSchema: t.inputSchema,
      })),
    });
    return;
  }
  if (method === 'tools/call') {
    if (isNotification) return;
    const name = params?.name;
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    const tool = toolMap.get(name);
    if (!tool) {
      sendError(id, -32602, `未知工具：${name}`);
      return;
    }
    try {
      const text = await tool.handler(args);
      sendResult(id, { content: [{ type: 'text', text: String(text) }] });
    } catch (err) {
      sendResult(id, {
        content: [{ type: 'text', text: `错误：${err instanceof Error ? err.message : String(err)}` }],
        isError: true,
      });
    }
    return;
  }
  if (!isNotification) sendError(id, -32601, `Method not found: ${method}`);
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let message;
  try {
    message = JSON.parse(trimmed);
  } catch {
    sendError(null, -32700, 'Parse error');
    return;
  }
  if (Array.isArray(message)) {
    for (const item of message) void handleRequest(item);
  } else {
    void handleRequest(message);
  }
});
rl.on('close', () => {
  process.exit(0);
});
