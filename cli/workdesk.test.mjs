import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  GitHubStore,
  addLog,
  applyAck,
  applyClaim,
  applyDone,
  applyHeartbeat,
  applyRegisterAgent,
  applySendMessage,
  buildContextText,
  extractNorms,
  formatEvents,
  formatNotes,
  formatOverview,
  formatToday,
  formatTodos,
  getContext,
  inboxMessages,
  initProject,
  listProjects,
  resolveConfig,
  searchWorkbench,
  updateDoc,
} from './core.mjs';

const here = dirname(fileURLToPath(import.meta.url));

function createMockGitHub() {
  const files = new Map();
  let version = 0;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const match = url.pathname.match(/^\/repos\/[^/]+\/[^/]+\/contents\/(.+)$/);
    if (!match) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'Not Found' }));
      return;
    }
    const path = decodeURIComponent(match[1]);
    let body = '';
    for await (const chunk of req) body += chunk;
    if (req.method === 'GET') {
      const entry = files.get(path);
      if (!entry) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'Not Found' }));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          content: Buffer.from(entry.content, 'utf8').toString('base64'),
          encoding: 'base64',
          sha: entry.sha,
        }),
      );
      return;
    }
    if (req.method === 'PUT') {
      const payload = JSON.parse(body || '{}');
      const current = files.get(path);
      if (current && payload.sha !== current.sha) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'sha mismatch' }));
        return;
      }
      if (!current && payload.sha) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ message: 'file does not exist' }));
        return;
      }
      version += 1;
      const sha = `sha-${version}`;
      files.set(path, { content: Buffer.from(payload.content, 'base64').toString('utf8'), sha });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ content: { sha }, commit: { sha: `commit-${version}` } }));
      return;
    }
    res.writeHead(405, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Method Not Allowed' }));
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, files, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test('CLI core roundtrip against mock GitHub Contents API', async () => {
  const { server, files, baseUrl } = await createMockGitHub();
  process.env.WORKDESK_API_BASE = baseUrl;
  process.env.WORKDESK_OWNER = 'tester';
  process.env.WORKDESK_REPO = 'data';
  process.env.WORKDESK_BRANCH = 'main';
  process.env.WORKDESK_TOKEN = 'test-token';

  try {
    const store = new GitHubStore(resolveConfig());
    const project = await initProject(store, {
      slug: 'workdesk',
      name: 'Hubdesk',
      description: '个人工作台',
      tags: ['react', 'pwa'],
    });
    assert.equal(project.id, 'project:workdesk');
    assert.deepEqual((await listProjects(store)).map((p) => p.slug), ['workdesk']);

    const projectsFile = JSON.parse(files.get('data/projects.json').content);
    const docsFile = JSON.parse(files.get('data/projectDocs.json').content);
    assert.equal(projectsFile.version, 1);
    assert.equal(docsFile.items.length, 3);
    assert.ok(docsFile.items.every((d) => d.id.startsWith('project:workdesk:')));

    await updateDoc(store, 'workdesk', {
      kind: 'readme',
      content: '# Hubdesk\n\n本地优先的个人工作台。',
      source: 'claude-code',
    });
    await updateDoc(store, 'workdesk', {
      kind: 'status',
      content: '## 已完成\n\n- 项目模块\n\n## 下一步\n\n- CLI 接入',
      source: 'claude-code',
    });
    await addLog(store, 'workdesk', { content: '**完成** 项目模块与项目详情页', source: 'claude-code' });
    await addLog(store, 'workdesk', { content: '补充 CLI 与 MCP', source: 'codex' });

    const note = await updateDoc(store, 'workdesk', {
      kind: 'note',
      title: '部署说明',
      content: '部署到 GitHub Pages。',
      tags: ['部署', 'pages'],
      source: 'claude-code',
    });
    assert.ok(note.id);

    const { project: loaded, docs } = await getContext(store, 'workdesk');
    assert.equal(loaded.name, 'Hubdesk');
    const readme = docs.find((d) => d.kind === 'readme');
    assert.match(readme.content, /本地优先/);
    assert.equal(readme.source, 'claude-code');
    assert.equal(docs.filter((d) => d.kind === 'log').length, 2);

    const text = buildContextText(loaded, docs);
    assert.match(text, /## 概览/);
    assert.match(text, /## 计划/);
    assert.match(text, /## 进度/);
    assert.match(text, /## 最近进展/);
    assert.match(text, /完成\*\* 项目模块|完成项目模块|\*\*完成\*\* 项目模块/);
    assert.match(text, /部署说明/);

    const search = await searchWorkbench(store, { query: 'CLI' });
    assert.ok(search.some((r) => r.type === 'doc' && r.kind === 'status'));
    assert.ok(search.some((r) => r.type === 'doc' && r.kind === 'log'));
    const scoped = await searchWorkbench(store, { query: '部署', project: 'workdesk' });
    assert.ok(scoped.some((r) => r.kind === 'note' && r.title === '部署说明'));

    // 并发写同一文件：冲突后应重读并保留另一条写入
    const [a, b] = await Promise.all([
      updateDoc(store, 'workdesk', { kind: 'note', title: '并发 A', content: 'A' }),
      updateDoc(store, 'workdesk', { kind: 'note', title: '并发 B', content: 'B' }),
    ]);
    assert.notEqual(a.id, b.id);
    const after = await getContext(store, 'workdesk');
    const titles = after.docs.filter((d) => d.kind === 'note').map((d) => d.title);
    assert.ok(titles.includes('并发 A') && titles.includes('并发 B'));

    await assert.rejects(() => initProject(store, { slug: 'workdesk', name: '重复' }), /已存在/);
    await assert.rejects(() => updateDoc(store, 'missing', { kind: 'readme', content: 'x' }), /找不到项目/);
  } finally {
    server.close();
  }
});

test('MCP stdio server lists tools and returns context', async () => {
  const { server, baseUrl } = await createMockGitHub();
  process.env.WORKDESK_API_BASE = baseUrl;
  process.env.WORKDESK_OWNER = 'tester';
  process.env.WORKDESK_REPO = 'data';
  process.env.WORKDESK_BRANCH = 'main';
  process.env.WORKDESK_TOKEN = 'test-token';
  const env = { ...process.env };
  try {
    const store = new GitHubStore(resolveConfig());
    await initProject(store, { slug: 'demo', name: 'Demo' });
    await addLog(store, 'demo', { content: '初始化完成', source: 'test' });

    const child = spawn(process.execPath, [join(here, 'mcp.mjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
    const lines = [];
    let buffer = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        lines.push(JSON.parse(buffer.slice(0, idx)));
        buffer = buffer.slice(idx + 1);
      }
    });
    const waitFor = async (predicate) => {
      for (let i = 0; i < 100; i++) {
        const found = lines.find(predicate);
        if (found) return found;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      throw new Error('timeout waiting for MCP response');
    };

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })}\n`);
    const init = await waitFor((m) => m.id === 1);
    assert.equal(init.result.serverInfo.name, 'workdesk');

    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' })}\n`);
    const list = await waitFor((m) => m.id === 2);
    const names = list.result.tools.map((t) => t.name);
    for (const expected of [
      'workdesk_context', 'workdesk_search', 'workdesk_update', 'workdesk_log',
      'workdesk_overview', 'workdesk_today', 'workdesk_todos', 'workdesk_notes',
      'workdesk_events', 'workdesk_norms', 'workdesk_agent_register',
      'workdesk_agent_list', 'workdesk_inbox', 'workdesk_send', 'workdesk_ack',
      'workdesk_claim', 'workdesk_done', 'workdesk_reply',
    ]) {
      assert.ok(names.includes(expected));
    }

    child.stdin.write(
      `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'workdesk_context', arguments: { project: 'demo' } } })}\n`,
    );
    const call = await waitFor((m) => m.id === 3);
    assert.match(call.result.content[0].text, /项目：Demo/);
    assert.match(call.result.content[0].text, /初始化完成/);

    child.stdin.end();
    await new Promise((resolve) => child.once('close', resolve));
  } finally {
    server.close();
  }
});

test('inbox pure helpers: register, send, ack, claim lease, done, filters', () => {
  let agents = { version: 1, items: [] };
  let result = applyRegisterAgent(agents, 'muse-main', { name: '主 Muse', capabilities: 'memory,inbox', ts: 10 });
  agents = result.file;
  assert.deepEqual(result.agent.capabilities, ['memory', 'inbox']);
  result = applyRegisterAgent(agents, 'muse-main', { ts: 20 });
  agents = result.file;
  assert.equal(agents.items.length, 1);
  assert.equal(result.agent.createdAt, 10);
  assert.equal(result.agent.lastSeenAt, 20);
  agents = applyHeartbeat(agents, 'muse-main', { ts: 30 }).file;
  assert.equal(agents.items[0].lastSeenAt, 30);
  assert.throws(() => applyHeartbeat(agents, 'muse-alt', { ts: 30 }), /尚未注册/);

  let messages = { version: 1, items: [] };
  let sent = applySendMessage(messages, {
    sender: 'muse-main', to: 'muse-alt', kind: 'task', subject: '验收', body: '请确认收件箱', ts: 100, id: 'msg-1',
  });
  messages = sent.file;
  assert.equal(sent.msg.status, 'unread');
  assert.throws(() => applyAck(messages, 'msg-1', 'muse-main', { ts: 110 }), /只能确认发给自己的消息/);
  let acted = applyAck(messages, 'msg-1', 'muse-alt', { ts: 120 });
  messages = acted.file;
  assert.equal(acted.msg.status, 'ack');
  acted = applyDone(messages, 'msg', 'muse-alt', { ts: 130 }); // 唯一前缀
  messages = acted.file;
  assert.equal(acted.msg.status, 'done');
  assert.throws(() => applyAck(messages, 'msg-1', 'muse-alt', { ts: 140 }), /已完成/);

  // claim 租约：广播任务被认领后，租约内他人不能抢，过期后可以
  sent = applySendMessage(messages, {
    sender: 'muse-main', to: '*', kind: 'task', subject: '广播任务', body: '谁有空谁做', ts: 0, id: 'task-1',
  });
  messages = sent.file;
  acted = applyClaim(messages, 'task-1', 'muse-alt', { leaseMinutes: 60, ts: 1000 });
  messages = acted.file;
  assert.equal(acted.msg.claimedBy, 'muse-alt');
  assert.equal(acted.msg.status, 'ack');
  assert.throws(() => applyClaim(messages, 'task-1', 'muse-main', { ts: 2000 }), /租约未过期/);
  acted = applyClaim(messages, 'task-1', 'muse-main', { ts: 1000 + 60 * 60_000 + 1 });
  assert.equal(acted.msg.claimedBy, 'muse-main');

  // inbox 过滤：收件人、未读、已完成
  let box = { version: 1, items: [] };
  box = applySendMessage(box, { sender: 'muse-main', to: 'muse-alt', body: 'hi', ts: 1, id: 'a' }).file;
  box = applySendMessage(box, { sender: 'muse-alt', to: 'muse-main', body: 'hi', ts: 2, id: 'b' }).file;
  box = applySendMessage(box, { sender: 'muse-main', to: '*', body: 'hi', ts: 3, id: 'c' }).file;
  box = applyDone(box, 'c', 'muse-alt', { ts: 4 }).file;
  assert.deepEqual(inboxMessages(box.items, 'muse-alt').map((m) => m.id), ['a']);
  assert.deepEqual(inboxMessages(box.items, 'muse-alt', { includeDone: true }).map((m) => m.id), ['a', 'c']);
  assert.deepEqual(inboxMessages(box.items, 'muse-main', { unreadOnly: true }).map((m) => m.id), ['b']);

  // 校验：kind、收件人、空正文
  assert.throws(() => applySendMessage(box, { sender: 'muse-main', to: 'muse-alt', kind: 'chat', body: 'x' }), /消息类型/);
  assert.throws(() => applySendMessage(box, { sender: 'muse-main', to: 'Bad Id', body: 'x' }), /收件人/);
  assert.throws(() => applySendMessage(box, { sender: 'muse-main', to: 'muse-alt', body: '  ' }), /不能为空/);
});

test('readable views: todos, notes, events, today, overview, norms', () => {
  const todos = [
    { id: 't1', title: '低优先', done: false, priority: 'low', project: '', createdAt: 1, updatedAt: 1 },
    { id: 't2', title: '高优先逾期', done: false, priority: 'high', project: 'hubdesk', dueDate: '2026-12-16', createdAt: 2, updatedAt: 2 },
    { id: 't3', title: '已完成', done: true, priority: 'high', project: '', createdAt: 3, updatedAt: 3 },
  ];
  const events = [
    { id: 'e1', title: '今天的事', date: '2026-12-17', startTime: '09:00', endTime: '10:00', description: '', createdAt: 1, updatedAt: 1 },
    { id: 'e2', title: '下周的事', date: '2026-12-25', description: '', createdAt: 2, updatedAt: 2 },
    { id: 'e3', title: '过去的事', date: '2026-12-01', description: '', createdAt: 3, updatedAt: 3 },
  ];

  const todosText = formatTodos(todos);
  assert.ok(todosText.indexOf('高优先逾期') < todosText.indexOf('低优先'));
  assert.doesNotMatch(todosText, /已完成/);
  assert.match(todosText, /未完成 2 \/ 共 3/);
  assert.match(formatTodos(todos, { includeDone: true }), /已完成/);

  const eventsText = formatEvents(events, '2026-12-17', { days: 7 });
  assert.match(eventsText, /今天的事/);
  assert.doesNotMatch(eventsText, /下周的事|过去的事/);

  const todayText = formatToday(todos, events, '2026-12-17');
  assert.match(todayText, /今天的事/);
  assert.match(todayText, /逾期/);
  assert.match(todayText, /高优先逾期/);

  const notesText = formatNotes([
    { id: 'n1', title: '旧笔记', content: '旧', tags: [], createdAt: 1, updatedAt: 1 },
    { id: 'n2', title: '新笔记', content: '新内容', tags: ['ai'], createdAt: 2, updatedAt: 2 },
  ]);
  assert.ok(notesText.indexOf('新笔记') < notesText.indexOf('旧笔记'));
  assert.match(notesText, /#ai/);

  const overview = formatOverview(
    [{ id: 'project:demo', slug: 'demo', name: 'Demo', description: '演示', updatedAt: 1 }],
    todos, [], events, '2026-12-17', { unread: 1, maxChars: 200 },
  );
  assert.match(overview, /收件箱未读 1/);
  assert.match(overview, /截断/);
  assert.ok(overview.length <= 260);

  const projects = [{ id: 'project:public-memory', slug: 'public-memory', name: '公共记忆' }];
  const docs = [{
    id: 'project:public-memory:readme', projectId: 'project:public-memory', kind: 'readme',
    title: '概览', content: '# 规范 v1', source: 'muse-main', tags: [], createdAt: 1, updatedAt: 1,
  }];
  assert.match(extractNorms(projects, docs), /规范 v1/);
  assert.throws(() => extractNorms([], docs), /找不到 public-memory/);
});
