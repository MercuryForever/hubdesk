#!/usr/bin/env node
import { createInterface } from 'node:readline';
import {
  addLog,
  buildContextText,
  createStore,
  formatProjectList,
  formatSearchResults,
  getContext,
  initProject,
  listProjects,
  parseTags,
  searchWorkbench,
  updateDoc,
} from './core.mjs';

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
