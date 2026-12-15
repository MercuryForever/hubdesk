import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import test from 'node:test';
import {
  GitHubStore,
  addLog,
  buildContextText,
  getContext,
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
      name: 'WorkDesk',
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
      content: '# WorkDesk\n\n本地优先的个人工作台。',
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
    assert.equal(loaded.name, 'WorkDesk');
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
    for (const expected of ['workdesk_context', 'workdesk_search', 'workdesk_update', 'workdesk_log']) {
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
