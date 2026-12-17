import { spawnSync } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export const PROJECTS_PATH = 'data/projects.json';
export const DOCS_PATH = 'data/projectDocs.json';
export const AGENTS_PATH = 'data/agents.json';
export const MESSAGES_PATH = 'data/messages.json';
export const EPHEMERAL_PATH = 'data/ephemeral.json';
export const COLLECTION_PATHS = {
  todos: 'data/todos.json',
  notes: 'data/notes.json',
  bookmarks: 'data/bookmarks.json',
  events: 'data/events.json',
  assets: 'data/assets.json',
};
export const MESSAGE_KINDS = ['message', 'question', 'task', 'handoff'];
export const MAX_MESSAGE_BYTES = 64 * 1024;
export const DEFAULT_TIMEZONE = 'Asia/Shanghai';
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2, none: 3 };
const PRIORITY_LABELS = { high: '高', medium: '中', low: '低', none: '' };
export const SINGLETON_KINDS = ['readme', 'plan', 'status'];
export const DOC_KINDS = ['readme', 'plan', 'status', 'log', 'note'];
export const DOC_LABELS = {
  readme: '概览',
  plan: '计划',
  status: '进度',
  log: '进展',
  note: '资料',
};
const DEFAULT_TEMPLATES = {
  readme: '# 项目概览\n\n- 目标：\n- 技术栈：\n- 关键入口：\n',
  plan: '# 计划\n\n## 当前目标\n\n\n## 里程碑\n\n- [ ] \n',
  status: '# 当前进度\n\n## 已完成\n\n\n## 下一步\n\n\n## 阻塞项\n\n',
};
const SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/;

export class UserError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UserError';
  }
}

export function configPath() {
  return process.env.WORKDESK_CONFIG || join(homedir(), '.workdesk', 'config.json');
}

function readConfigFile() {
  try {
    return JSON.parse(readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

export function saveConfigValues(values) {
  const file = readConfigFile();
  const next = { ...file };
  for (const key of ['owner', 'repo', 'branch', 'agentId', 'timezone', 'ephemeralKey']) {
    if (values[key] !== undefined) next[key] = values[key];
  }
  const path = configPath();
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  return next;
}

function resolveToken(file) {
  if (process.env.WORKDESK_TOKEN) return { token: process.env.WORKDESK_TOKEN, source: 'WORKDESK_TOKEN' };
  if (process.env.GITHUB_TOKEN) return { token: process.env.GITHUB_TOKEN, source: 'GITHUB_TOKEN' };
  if (file.token) return { token: file.token, source: 'config' };
  const gh = spawnSync('gh', ['auth', 'token'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
    timeout: 3000,
    shell: process.platform === 'win32',
  });
  if (gh.status === 0 && gh.stdout && gh.stdout.trim()) {
    return { token: gh.stdout.trim(), source: 'gh auth token' };
  }
  return { token: '', source: '' };
}

export function resolveConfig() {
  const file = readConfigFile();
  const owner = process.env.WORKDESK_OWNER || file.owner || '';
  const repo = process.env.WORKDESK_REPO || file.repo || '';
  const branch = process.env.WORKDESK_BRANCH || file.branch || 'main';
  const apiBase = (process.env.WORKDESK_API_BASE || 'https://api.github.com').replace(/\/+$/, '');
  const agentId = process.env.WORKDESK_AGENT_ID || file.agentId || file.agent_id || '';
  const timezone = process.env.WORKDESK_TIMEZONE || file.timezone || DEFAULT_TIMEZONE;
  if (!owner || !repo) {
    throw new UserError(
      '缺少 GitHub 数据仓库配置。请设置 WORKDESK_OWNER / WORKDESK_REPO，或运行：workdesk config set owner <owner> && workdesk config set repo <repo>',
    );
  }
  const { token, source } = resolveToken(file);
  if (!token) {
    throw new UserError(
      '缺少 GitHub 令牌。请设置 WORKDESK_TOKEN（推荐）、登录 gh CLI，或把 token 写入 ~/.workdesk/config.json',
    );
  }
  const ephemeralKey = process.env.WORKDESK_EPHEMERAL_KEY || file.ephemeralKey || '';
  return { owner, repo, branch, token, tokenSource: source, apiBase, agentId, timezone, ephemeralKey };
}

export function describeConfig() {
  const file = readConfigFile();
  const owner = process.env.WORKDESK_OWNER || file.owner || '';
  const repo = process.env.WORKDESK_REPO || file.repo || '';
  const branch = process.env.WORKDESK_BRANCH || file.branch || 'main';
  const { source } = resolveToken(file);
  const agentId = process.env.WORKDESK_AGENT_ID || file.agentId || file.agent_id || '';
  const timezone = process.env.WORKDESK_TIMEZONE || file.timezone || DEFAULT_TIMEZONE;
  return { configPath: configPath(), owner, repo, branch, tokenSource: source || '未配置', agentId, timezone };
}

function friendlyApiError(status, apiMessage) {
  if (status === 401) return new UserError('GitHub 令牌无效或已过期');
  if (status === 403) {
    return new UserError(/rate limit/i.test(apiMessage) ? 'GitHub API 请求过于频繁，请稍后再试' : '令牌权限不足：请为数据仓库授予 Contents 读写权限');
  }
  if (status === 404) return new UserError('找不到数据仓库或分支：请检查仓库名、分支和令牌授权范围');
  return new UserError(`GitHub API 错误（${status}）：${apiMessage || '未知错误'}`);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function encodePath(path) {
  return path
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function serializeJsonFile(data) {
  const items = [...(Array.isArray(data.items) ? data.items : [])].sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return `${JSON.stringify({ ...data, version: 1, items }, null, 2)}\n`;
}

export class GitHubStore {
  constructor(config) {
    this.config = config;
    const base = config.apiBase || 'https://api.github.com';
    this.repoBase = `${base}/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
  }

  async request(method, path, body) {
    let res;
    try {
      res = await fetch(`${this.repoBase}${path}`, {
        method,
        headers: {
          Accept: 'application/vnd.github+json',
          Authorization: `Bearer ${this.config.token}`,
          'X-GitHub-Api-Version': '2022-11-28',
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20000),
      });
    } catch (err) {
      throw new UserError(`无法连接 GitHub API：${err instanceof Error ? err.message : String(err)}`);
    }
    const text = await res.text();
    let data = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }
    if (!res.ok) {
      const apiMessage = data && typeof data === 'object' ? String(data.message ?? '') : '';
      const err = friendlyApiError(res.status, apiMessage);
      err.status = res.status;
      err.apiMessage = apiMessage;
      throw err;
    }
    return data;
  }

  async readFile(relPath) {
    const branch = encodeURIComponent(this.config.branch);
    try {
      const data = await this.request('GET', `/contents/${encodePath(relPath)}?ref=${branch}`);
      if (Array.isArray(data) || !data || typeof data.content !== 'string') {
        throw new UserError(`${relPath} 不是可读取的文件`);
      }
      const content = Buffer.from(data.content.replace(/\s/g, ''), 'base64').toString('utf8');
      return { content, sha: data.sha };
    } catch (err) {
      if (err.status === 404) return { content: null, sha: null };
      throw err;
    }
  }

  async writeFile(relPath, content, { message, sha }) {
    const body = {
      message,
      content: Buffer.from(content, 'utf8').toString('base64'),
      branch: this.config.branch,
      ...(sha ? { sha } : {}),
    };
    return this.request('PUT', `/contents/${encodePath(relPath)}`, body);
  }

  async readJson(relPath) {
    const { content, sha } = await this.readFile(relPath);
    if (content === null) return { data: { version: 1, items: [] }, sha: null, exists: false };
    let data;
    try {
      data = JSON.parse(content);
    } catch {
      throw new UserError(`远程文件 ${relPath} 不是有效的 JSON`);
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.items)) {
      throw new UserError(`远程文件 ${relPath} 格式无效（缺少 items 数组）`);
    }
    return { data, sha, exists: true };
  }

  async updateJson(relPath, mutate, message) {
    let lastError = null;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const { data, sha } = await this.readJson(relPath);
      const next = mutate(data);
      if (!next) return { changed: false };
      const content = serializeJsonFile(next);
      try {
        await this.writeFile(relPath, content, { message, sha });
        return { changed: true };
      } catch (err) {
        const conflict = err.status === 409 || (err.status === 422 && /sha|branch|reference/i.test(err.apiMessage || ''));
        if (!conflict) throw err;
        lastError = err;
        await sleep(150 * attempt);
      }
    }
    throw new UserError(`写入 ${relPath} 冲突，重试多次仍未成功：${lastError?.message ?? ''}`);
  }
}

export function createStore() {
  return new GitHubStore(resolveConfig());
}

async function readSnapshot(store) {
  const [projectsFile, docsFile] = await Promise.all([store.readJson(PROJECTS_PATH), store.readJson(DOCS_PATH)]);
  return { projects: projectsFile.data.items, docs: docsFile.data.items };
}

async function findProjectFromStore(store, slug) {
  const normalized = String(slug ?? '').trim().toLowerCase();
  if (!normalized) throw new UserError('请提供项目标识（slug）');
  const { data } = await store.readJson(PROJECTS_PATH);
  const project = data.items.find((p) => p.slug === normalized || p.id === slug);
  if (!project) {
    const available = data.items.map((p) => p.slug).sort();
    throw new UserError(
      `找不到项目「${normalized}」${available.length > 0 ? `。可用项目：${available.join(', ')}` : '。可先运行 workdesk init <slug> --name <名称> 创建'}`,
    );
  }
  return project;
}

function validateSlug(slug) {
  if (!SLUG_RE.test(slug)) {
    throw new UserError('项目标识只能包含小写字母、数字、连字符和下划线，且以字母或数字开头');
  }
}

export function parseTags(input) {
  if (Array.isArray(input)) return input.map((t) => String(t).trim().replace(/^#/, '')).filter(Boolean);
  if (!input) return [];
  return Array.from(
    new Set(
      String(input)
        .split(/[,，]/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean),
    ),
  );
}

function normalizeTitle(kind, title, fallback) {
  if (typeof title === 'string' && title.trim()) return title.trim();
  return fallback ?? DOC_LABELS[kind] ?? '';
}

export async function initProject(store, { slug, name, description = '', repoUrl = '', tags = [] }) {
  const normalized = String(slug ?? '').trim().toLowerCase();
  validateSlug(normalized);
  const now = Date.now();
  const id = `project:${normalized}`;
  const project = {
    id,
    slug: normalized,
    name: String(name ?? '').trim() || normalized,
    description: String(description ?? '').trim(),
    repoUrl: String(repoUrl ?? '').trim(),
    tags: parseTags(tags),
    createdAt: now,
    updatedAt: now,
  };

  const existingProjects = await store.readJson(PROJECTS_PATH);
  const existing = existingProjects.data.items.find((p) => p.slug === normalized || p.id === id);
  if (existing) throw new UserError(`项目「${normalized}」已存在`);

  const docs = SINGLETON_KINDS.map((kind) => ({
    id: `${id}:${kind}`,
    projectId: id,
    kind,
    title: DOC_LABELS[kind],
    content: DEFAULT_TEMPLATES[kind],
    source: '',
    tags: [],
    createdAt: now,
    updatedAt: now,
  }));

  await store.updateJson(
    DOCS_PATH,
    (file) => {
      const items = [...file.items];
      let changed = false;
      for (const doc of docs) {
        if (!items.some((d) => d.id === doc.id)) {
          items.push(doc);
          changed = true;
        }
      }
      return changed ? { ...file, items } : null;
    },
    `workdesk: init docs for ${normalized}`,
  );

  await store.updateJson(
    PROJECTS_PATH,
    (file) => {
      if (file.items.some((p) => p.slug === normalized || p.id === id)) {
        throw new UserError(`项目「${normalized}」已存在`);
      }
      return { ...file, items: [...file.items, project] };
    },
    `workdesk: init project ${normalized}`,
  );
  return project;
}

async function bumpProjectUpdatedAt(store, projectId, updatedAt) {
  await store.updateJson(
    PROJECTS_PATH,
    (file) => {
      const index = file.items.findIndex((p) => p.id === projectId);
      if (index === -1) return null;
      const items = [...file.items];
      items[index] = { ...items[index], updatedAt };
      return { ...file, items };
    },
    'workdesk: touch project',
  );
}

export async function updateDoc(
  store,
  slug,
  { kind, content, title, tags, source, noteId } = {},
) {
  if (!SINGLETON_KINDS.includes(kind) && kind !== 'note') {
    throw new UserError('文档类型必须是 readme / plan / status / note（进展记录请使用 workdesk log）');
  }
  if (typeof content !== 'string') throw new UserError('请通过 --file 或 --content 提供文档内容');
  const project = await findProjectFromStore(store, slug);
  const now = Date.now();
  const isNote = kind === 'note';
  let docId = isNote ? noteId || randomUUID() : `${project.id}:${kind}`;
  let createdDoc = null;

  await store.updateJson(
    DOCS_PATH,
    (file) => {
      const items = [...file.items];
      const index = items.findIndex((d) => d.id === docId);
      if (index === -1) {
        if (noteId) throw new UserError(`找不到资料「${noteId}」`);
        createdDoc = {
          id: docId,
          projectId: project.id,
          kind,
          title: normalizeTitle(kind, title, isNote ? '未命名资料' : DOC_LABELS[kind]),
          content,
          source: String(source ?? '').trim(),
          tags: parseTags(tags),
          createdAt: now,
          updatedAt: now,
        };
        items.push(createdDoc);
        return { ...file, items };
      }
      const existing = items[index];
      if (existing.projectId !== project.id) {
        throw new UserError(`文档「${docId}」不属于项目「${project.slug}」`);
      }
      const next = {
        ...existing,
        content,
        updatedAt: Math.max(now, existing.updatedAt),
      };
      if (!isNote) {
        next.title = normalizeTitle(kind, title, existing.title || DOC_LABELS[kind]);
      } else if (title !== undefined) {
        next.title = String(title).trim();
      }
      if (tags !== undefined) next.tags = parseTags(tags);
      if (source !== undefined) next.source = String(source).trim();
      items[index] = next;
      docId = next.id;
      return { ...file, items };
    },
    `workdesk: update ${project.slug}/${kind}`,
  );

  await bumpProjectUpdatedAt(store, project.id, now);
  return createdDoc ?? { id: docId, projectId: project.id, kind };
}

export async function addLog(store, slug, { content, source = '', title = '' } = {}) {
  if (typeof content !== 'string' || !content.trim()) throw new UserError('请提供进展内容');
  const project = await findProjectFromStore(store, slug);
  const now = Date.now();
  const doc = {
    id: randomUUID(),
    projectId: project.id,
    kind: 'log',
    title: String(title ?? '').trim(),
    content: content.trim(),
    source: String(source ?? '').trim(),
    tags: [],
    createdAt: now,
    updatedAt: now,
  };
  await store.updateJson(
    DOCS_PATH,
    (file) => ({ ...file, items: [...file.items, doc] }),
    `workdesk: log progress for ${project.slug}`,
  );
  await bumpProjectUpdatedAt(store, project.id, now);
  return doc;
}

export async function listProjects(store) {
  const { projects } = await readSnapshot(store);
  return [...projects].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getContext(store, slug, { recentLogs = 8 } = {}) {
  const project = await findProjectFromStore(store, slug);
  const { data } = await store.readJson(DOCS_PATH);
  const docs = data.items.filter((d) => d.projectId === project.id);
  return { project, docs, recentLogs };
}

export function buildContextText(project, docs, recentLogs = 8) {
  const byKind = (kind) =>
    docs
      .filter((d) => d.kind === kind)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  const lines = [`# 项目：${project.name} (${project.slug})`];
  const meta = [];
  if (project.description && project.description.trim()) meta.push(project.description.trim());
  if (project.repoUrl && project.repoUrl.trim()) meta.push(`仓库：${project.repoUrl.trim()}`);
  if (Array.isArray(project.tags) && project.tags.length > 0) {
    meta.push(`标签：${project.tags.map((t) => `#${t}`).join(' ')}`);
  }
  if (meta.length > 0) lines.push(meta.join('\n'));

  for (const kind of SINGLETON_KINDS) {
    const doc = byKind(kind)[0];
    const text = doc?.content?.trim();
    lines.push(`## ${DOC_LABELS[kind]}\n\n${text || '（暂无）'}`);
  }

  const logs = byKind('log').slice(0, recentLogs);
  if (logs.length > 0) {
    const logLines = logs
      .slice()
      .reverse()
      .map((d) => {
        const time = new Date(d.createdAt).toISOString();
        const source = d.source ? ` · ${d.source}` : '';
        const body = String(d.content ?? '').trim().replace(/\n/g, '\n  ');
        return `- [${time}${source}] ${body}`;
      });
    lines.push(`## 最近进展\n\n${logLines.join('\n')}`);
  }

  const notes = byKind('note');
  if (notes.length > 0) {
    lines.push(`## 其他资料\n\n${notes.map((n) => `- ${n.title || '未命名资料'}`).join('\n')}`);
  }
  return `${lines.join('\n\n')}\n`;
}

function makeSnippet(text, query, length = 180) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const index = flat.toLowerCase().indexOf(query.toLowerCase());
  if (index === -1) return flat.slice(0, length) + (flat.length > length ? '…' : '');
  const start = Math.max(0, index - Math.floor(length / 3));
  const end = Math.min(flat.length, start + length);
  return `${start > 0 ? '…' : ''}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
}

export async function searchWorkbench(store, { query, project: projectSlug, limit = 20 } = {}) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) throw new UserError('请提供搜索关键词');
  const { projects, docs } = await readSnapshot(store);
  const projectById = new Map(projects.map((p) => [p.id, p]));
  let scopedProject = null;
  if (projectSlug) {
    scopedProject = projects.find((p) => p.slug === String(projectSlug).toLowerCase() || p.id === projectSlug);
    if (!scopedProject) throw new UserError(`找不到项目「${projectSlug}」`);
  }

  const results = [];
  if (!scopedProject) {
    for (const p of projects) {
      if (`${p.name} ${p.slug} ${p.description} ${(p.tags || []).join(' ')} ${p.repoUrl ?? ''}`.toLowerCase().includes(q)) {
        results.push({
          type: 'project',
          projectSlug: p.slug,
          projectName: p.name,
          title: p.name,
          snippet: makeSnippet(p.description || p.slug, q),
          updatedAt: p.updatedAt,
        });
      }
    }
  }

  for (const d of docs) {
    if (scopedProject && d.projectId !== scopedProject.id) continue;
    const p = projectById.get(d.projectId);
    if (!p) continue;
    const haystack = `${p.name} ${p.slug} ${DOC_LABELS[d.kind] ?? d.kind} ${d.title ?? ''} ${d.content ?? ''} ${(d.tags || []).join(' ')} ${d.source ?? ''}`.toLowerCase();
    if (!haystack.includes(q)) continue;
    results.push({
      type: 'doc',
      projectSlug: p.slug,
      projectName: p.name,
      kind: d.kind,
      kindLabel: DOC_LABELS[d.kind] ?? d.kind,
      id: d.id,
      title: d.title || DOC_LABELS[d.kind] || '资料',
      source: d.source || '',
      snippet: makeSnippet(`${d.title ? `${d.title} ` : ''}${d.content ?? ''}`, q),
      updatedAt: d.updatedAt ?? d.createdAt ?? 0,
    });
  }

  results.sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
  return results.slice(0, Math.max(1, Number(limit) || 20));
}

export function inferKindFromFilename(filePath) {
  const name = basename(filePath).toLowerCase();
  if (/^readme(\.[a-z0-9]+)?$/.test(name)) return 'readme';
  if (/^plan(\.[a-z0-9]+)?$/.test(name)) return 'plan';
  if (/^status(\.[a-z0-9]+)?$/.test(name)) return 'status';
  return 'note';
}

export function readTextFile(filePath, { maxBytes = 2 * 1024 * 1024 } = {}) {
  const stats = statSync(filePath);
  if (stats.size > maxBytes) throw new UserError(`文件过大（超过 ${Math.round(maxBytes / 1024 / 1024)} MB）`);
  return readFileSync(filePath, 'utf8');
}

export function formatProjectList(projects) {
  if (projects.length === 0) return '还没有项目。运行 workdesk init <slug> --name <名称> 创建。';
  return projects
    .map((p) => {
      const when = new Date(p.updatedAt).toISOString().slice(0, 16).replace('T', ' ');
      const desc = p.description ? ` — ${p.description}` : '';
      return `${p.slug.padEnd(20)} ${p.name}${desc}  [${when}]`;
    })
    .join('\n');
}

export function formatSearchResults(results, query) {
  if (results.length === 0) return `没有找到与「${query}」匹配的项目资料。`;
  return results
    .map((r) => {
      if (r.type === 'project') {
        return `[项目] ${r.projectName} (${r.projectSlug})${r.snippet ? `\n  ${r.snippet}` : ''}`;
      }
      return `[${r.kindLabel}] ${r.projectName} (${r.projectSlug})${r.title ? ` · ${r.title}` : ''}${r.source ? ` · ${r.source}` : ''}\n  ${r.snippet}`;
    })
    .join('\n\n');
}

// --- P2 inbox: agents + messages (pure helpers, unit-tested; mirrors Python helper) ---

export function requireAgentId(config) {
  const agentId = String((typeof config === 'string' ? config : config?.agentId) ?? '').trim();
  if (!agentId) {
    throw new UserError('缺少 agent_id：设置 WORKDESK_AGENT_ID 或运行 workdesk config set agentId <id>（如 muse-main）');
  }
  return agentId;
}

export function applyRegisterAgent(agentsFile, agentId, { name = '', kind = 'muse', capabilities, ts } = {}) {
  const now = ts ?? Date.now();
  const items = agentsFile.items.map((a) => ({ ...a }));
  const existing = items.find((a) => a.id === agentId);
  if (existing) {
    if (String(name).trim()) existing.name = String(name).trim();
    if (kind) existing.kind = kind;
    if (capabilities !== undefined && capabilities !== null) existing.capabilities = parseTags(capabilities);
    existing.lastSeenAt = now;
    existing.updatedAt = Math.max(now, existing.updatedAt || 0);
    return { file: { ...agentsFile, items }, agent: existing };
  }
  const agent = {
    id: agentId,
    name: String(name).trim() || agentId,
    kind: kind || 'muse',
    capabilities: parseTags(capabilities),
    lastSeenAt: now,
    createdAt: now,
    updatedAt: now,
  };
  items.push(agent);
  return { file: { ...agentsFile, items }, agent };
}

export function applyHeartbeat(agentsFile, agentId, { ts } = {}) {
  const now = ts ?? Date.now();
  const items = agentsFile.items.map((a) => ({ ...a }));
  const agent = items.find((a) => a.id === agentId);
  if (!agent) throw new UserError(`agent「${agentId}」尚未注册，先运行 workdesk agent register`);
  agent.lastSeenAt = now;
  agent.updatedAt = Math.max(now, agent.updatedAt || 0);
  return { file: { ...agentsFile, items }, agent };
}

export function applySendMessage(messagesFile, { sender, to, kind = 'message', subject = '', body, projectSlug = '', replyTo = '', ts, id } = {}) {
  if (!MESSAGE_KINDS.includes(kind)) {
    throw new UserError(`消息类型必须是 ${MESSAGE_KINDS.join(' / ')}`);
  }
  const recipient = String(to ?? '').trim();
  if (recipient !== '*' && !SLUG_RE.test(recipient)) {
    throw new UserError('收件人必须是 agent_id（如 muse-alt）或 *（广播）');
  }
  const text = String(body ?? '');
  if (!text.trim()) throw new UserError('消息正文不能为空');
  if (Buffer.byteLength(text, 'utf8') > MAX_MESSAGE_BYTES) {
    throw new UserError('消息正文超过 64 KB 上限，长内容请存为项目资料后在消息中引用');
  }
  const now = ts ?? Date.now();
  const msg = {
    id: id || randomUUID(),
    from: sender,
    to: recipient,
    kind,
    projectSlug: String(projectSlug ?? '').trim(),
    subject: String(subject ?? '').trim(),
    body: text.trim(),
    status: 'unread',
    replyTo: String(replyTo ?? '').trim(),
    claimedBy: '',
    leaseExpiresAt: 0,
    createdAt: now,
    updatedAt: now,
  };
  return { file: { ...messagesFile, items: [...messagesFile.items, msg] }, msg };
}

export function findMessage(messages, msgId) {
  const exact = messages.filter((m) => m.id === msgId);
  if (exact.length > 0) return exact[0];
  const prefix = messages.filter((m) => String(m.id ?? '').startsWith(msgId));
  if (prefix.length === 1) return prefix[0];
  if (prefix.length > 1) throw new UserError(`消息 id 前缀「${msgId}」不唯一，请提供更长的 id`);
  throw new UserError(`找不到消息「${msgId}」`);
}

export function isRecipient(msg, agentId) {
  return msg.to === agentId || msg.to === '*';
}

function mutateMessage(messagesFile, msgId, fn) {
  const target = findMessage(messagesFile.items, msgId);
  let result = null;
  const items = messagesFile.items.map((raw) => {
    const msg = { ...raw };
    if (msg.id === target.id) result = fn(msg);
    return msg;
  });
  return { file: { ...messagesFile, items }, msg: result };
}

export function applyAck(messagesFile, msgId, agentId, { ts } = {}) {
  const now = ts ?? Date.now();
  return mutateMessage(messagesFile, msgId, (msg) => {
    if (!isRecipient(msg, agentId)) throw new UserError('只能确认发给自己的消息');
    if (msg.status === 'done') throw new UserError('该消息已完成');
    msg.status = 'ack';
    msg.updatedAt = Math.max(now, msg.updatedAt || 0);
    return msg;
  });
}

export function applyClaim(messagesFile, msgId, agentId, { leaseMinutes = 120, ts } = {}) {
  const now = ts ?? Date.now();
  return mutateMessage(messagesFile, msgId, (msg) => {
    if (!isRecipient(msg, agentId)) throw new UserError('只能认领发给自己的任务');
    if (msg.status === 'done') throw new UserError('该消息已完成');
    const holder = msg.claimedBy || '';
    const lease = msg.leaseExpiresAt || 0;
    if (holder && holder !== agentId && lease > now) {
      throw new UserError(`任务已被 ${holder} 认领，租约未过期`);
    }
    msg.claimedBy = agentId;
    msg.leaseExpiresAt = now + Math.max(1, Number(leaseMinutes) || 120) * 60_000;
    msg.status = 'ack';
    msg.updatedAt = Math.max(now, msg.updatedAt || 0);
    return msg;
  });
}

export function applyDone(messagesFile, msgId, agentId, { ts } = {}) {
  const now = ts ?? Date.now();
  return mutateMessage(messagesFile, msgId, (msg) => {
    if (!isRecipient(msg, agentId) && msg.claimedBy !== agentId) {
      throw new UserError('只能完成发给自己或自己认领的消息');
    }
    msg.status = 'done';
    msg.leaseExpiresAt = 0;
    msg.updatedAt = Math.max(now, msg.updatedAt || 0);
    return msg;
  });
}

export function inboxMessages(messages, agentId, { unreadOnly = false, includeDone = false } = {}) {
  let mine = messages.filter((m) => isRecipient(m, agentId));
  if (unreadOnly) mine = mine.filter((m) => m.status === 'unread');
  else if (!includeDone) mine = mine.filter((m) => m.status !== 'done');
  return mine.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
}

export function formatDateTime(ts, timezone = DEFAULT_TIMEZONE) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || DEFAULT_TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ts || 0));
  const get = (type) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`;
}

export function formatMessage(msg, timezone = DEFAULT_TIMEZONE) {
  const claim = msg.claimedBy ? ` · 认领:${msg.claimedBy}` : '';
  const project = msg.projectSlug ? ` · 项目:${msg.projectSlug}` : '';
  const head = `[${String(msg.id).slice(0, 8)}] ${formatDateTime(msg.createdAt, timezone)} ${msg.from} → ${msg.to} (${msg.kind}/${msg.status}${claim}${project}) ${msg.subject || ''}`;
  const body = String(msg.body ?? '').split('\n').map((line) => `  ${line}`).join('\n');
  return `${head}\n${body}`;
}

export function formatAgentList(agents, timezone = DEFAULT_TIMEZONE) {
  if (agents.length === 0) return '暂无已注册 agent';
  return [...agents]
    .sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0))
    .map((a) => `${a.id}\t${a.name}\t${a.kind}\t最后在线 ${formatDateTime(a.lastSeenAt, timezone)}\t${(a.capabilities || []).join(',')}`)
    .join('\n');
}

// --- inbox store operations ---

export async function registerAgent(store, config, options = {}) {
  const agentId = requireAgentId(config);
  let agent = null;
  await store.updateJson(AGENTS_PATH, (file) => {
    const result = applyRegisterAgent(file, agentId, options);
    agent = result.agent;
    return result.file;
  }, `workdesk: register agent ${agentId}`);
  return agent;
}

export async function heartbeatAgent(store, config) {
  const agentId = requireAgentId(config);
  let agent = null;
  await store.updateJson(AGENTS_PATH, (file) => {
    const result = applyHeartbeat(file, agentId);
    agent = result.agent;
    return result.file;
  }, `workdesk: heartbeat ${agentId}`);
  return agent;
}

export async function listAgents(store) {
  const { data } = await store.readJson(AGENTS_PATH);
  return data.items;
}

export async function sendMessage(store, config, { to, kind = 'message', subject = '', body, projectSlug = '' } = {}) {
  const sender = requireAgentId(config);
  const id = randomUUID();
  let msg = null;
  await store.updateJson(MESSAGES_PATH, (file) => {
    const result = applySendMessage(file, { sender, to, kind, subject, body, projectSlug, id });
    msg = result.msg;
    return result.file;
  }, `workdesk: message ${sender} -> ${to}`);
  return msg;
}

export async function getInbox(store, config, { unreadOnly = false, includeDone = false } = {}) {
  const agentId = requireAgentId(config);
  const { data } = await store.readJson(MESSAGES_PATH);
  return inboxMessages(data.items, agentId, { unreadOnly, includeDone });
}

async function messageAction(store, config, msgId, applyFn, verb, options = {}) {
  const agentId = requireAgentId(config);
  let msg = null;
  await store.updateJson(MESSAGES_PATH, (file) => {
    const result = applyFn(file, msgId, agentId, options);
    msg = result.msg;
    return result.file;
  }, `workdesk: ${verb} message`);
  return msg;
}

export function ackMessage(store, config, msgId) {
  return messageAction(store, config, msgId, applyAck, 'ack');
}

export function claimMessage(store, config, msgId, { leaseMinutes = 120 } = {}) {
  return messageAction(store, config, msgId, applyClaim, 'claim', { leaseMinutes });
}

export function doneMessage(store, config, msgId) {
  return messageAction(store, config, msgId, applyDone, 'done');
}

export async function replyMessage(store, config, msgId, { body, kind = 'message', subject } = {}) {
  const sender = requireAgentId(config);
  if (!String(body ?? '').trim()) throw new UserError('请提供回复内容');
  const { data } = await store.readJson(MESSAGES_PATH);
  const original = findMessage(data.items, msgId);
  const finalSubject = subject || (original.subject ? `Re: ${original.subject}` : 'Re:');
  const id = randomUUID();
  let msg = null;
  await store.updateJson(MESSAGES_PATH, (file) => {
    const result = applySendMessage(file, {
      sender,
      to: original.from || '',
      kind,
      subject: finalSubject,
      body,
      projectSlug: original.projectSlug || '',
      replyTo: original.id || '',
      id,
    });
    msg = result.msg;
    return result.file;
  }, `workdesk: reply ${sender}`);
  return msg;
}

// --- workbench readable views (pure formatters, unit-tested; mirrors Python helper) ---

export function todayString(timezone = DEFAULT_TIMEZONE, now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone || DEFAULT_TIMEZONE,
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

function snippet(text, limit = 80) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  return flat.length <= limit ? flat : `${flat.slice(0, limit)}…`;
}

export function sortTodos(todos) {
  return [...todos].sort((a, b) => {
    if (Boolean(a.done) !== Boolean(b.done)) return a.done ? 1 : -1;
    const priority = (PRIORITY_ORDER[a.priority || 'none'] ?? 3) - (PRIORITY_ORDER[b.priority || 'none'] ?? 3);
    if (priority !== 0) return priority;
    const due = String(a.dueDate || '9999-99-99').localeCompare(String(b.dueDate || '9999-99-99'));
    if (due !== 0) return due;
    return (a.createdAt || 0) - (b.createdAt || 0);
  });
}

export function formatTodos(todos, { limit = 20, includeDone = false } = {}) {
  let items = sortTodos(todos);
  if (!includeDone) items = items.filter((t) => !t.done);
  const totalOpen = todos.filter((t) => !t.done).length;
  const lines = [`待办（未完成 ${totalOpen} / 共 ${todos.length}）`];
  if (items.length === 0) lines.push('（暂无）');
  for (const todo of items.slice(0, limit)) {
    const meta = [PRIORITY_LABELS[todo.priority || 'none'] ?? ''];
    if (todo.dueDate) meta.push(`截止 ${todo.dueDate}`);
    if (todo.project) meta.push(String(todo.project));
    const suffix = meta.some(Boolean) ? `（${meta.filter(Boolean).join(' · ')}）` : '';
    lines.push(`- [${todo.done ? 'x' : ' '}] ${todo.title || '未命名待办'}${suffix}`);
  }
  if (items.length > limit) lines.push(`…另有 ${items.length - limit} 条未显示（--limit 可调）`);
  return `${lines.join('\n')}\n`;
}

export function formatNotes(notes, { limit = 10 } = {}) {
  const items = [...notes].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const lines = [`笔记（共 ${notes.length}，按最近更新）`];
  if (items.length === 0) lines.push('（暂无）');
  for (const note of items.slice(0, limit)) {
    const tags = (note.tags || []).map((t) => `#${t}`).join(' ');
    lines.push(`- ${note.title || '未命名笔记'}${tags ? ` ${tags}` : ''}`);
    const text = snippet(note.content || '');
    if (text) lines.push(`  ${text}`);
  }
  if (items.length > limit) lines.push(`…另有 ${items.length - limit} 条未显示（--limit 可调）`);
  return `${lines.join('\n')}\n`;
}

export function upcomingEvents(events, today, days = 7) {
  const start = new Date(`${today}T00:00:00Z`);
  if (Number.isNaN(start.getTime())) throw new UserError(`日期格式无效：${today}（应为 YYYY-MM-DD）`);
  const end = new Date(start.getTime() + Math.max(0, days - 1) * 86_400_000);
  const endStr = end.toISOString().slice(0, 10);
  return events
    .filter((e) => String(e.date || '') >= today && String(e.date || '') <= endStr)
    .sort((a, b) => {
      const date = String(a.date || '').localeCompare(String(b.date || ''));
      if (date !== 0) return date;
      const time = String(a.startTime || '99:99').localeCompare(String(b.startTime || '99:99'));
      if (time !== 0) return time;
      return (a.createdAt || 0) - (b.createdAt || 0);
    });
}

export function formatEvents(events, today, { days = 7, limit = 20 } = {}) {
  const items = upcomingEvents(events, today, days);
  const lines = [`日程（${today} 起 ${days} 天，共 ${items.length} 条）`];
  if (items.length === 0) lines.push('（暂无）');
  for (const event of items.slice(0, limit)) {
    let when = String(event.date || '');
    if (event.startTime) {
      when += ` ${event.startTime}`;
      if (event.endTime) when += `-${event.endTime}`;
    }
    lines.push(`- ${when} ${event.title || '未命名日程'}`);
    const text = snippet(event.description || '', 60);
    if (text) lines.push(`  ${text}`);
  }
  if (items.length > limit) lines.push(`…另有 ${items.length - limit} 条未显示（--limit 可调）`);
  return `${lines.join('\n')}\n`;
}

export function formatToday(todos, events, today, { limit = 20 } = {}) {
  const todays = upcomingEvents(events, today, 1);
  const due = sortTodos(todos).filter((t) => !t.done && String(t.dueDate || '9999') <= today);
  const lines = [`# 今日 ${today}`, '', '## 日程'];
  lines.push(todays.length > 0
    ? formatEvents(todays, today, { days: 1, limit }).split('\n').slice(1).join('\n').trimEnd()
    : '（暂无）');
  lines.push('', `## 到期/逾期未完成待办（${due.length}）`);
  if (due.length === 0) lines.push('（暂无）');
  for (const todo of due.slice(0, limit)) {
    const overdue = String(todo.dueDate || '') < today ? '逾期 ' : '';
    lines.push(`- [ ] ${todo.title || '未命名待办'}（${overdue}截止 ${todo.dueDate}）`);
  }
  return `${lines.join('\n')}\n`;
}

export function formatOverview(projects, todos, notes, events, today, { unread = null, maxChars = 4000 } = {}) {
  const openTodos = todos.filter((t) => !t.done);
  let counts = `项目 ${projects.length} · 待办未完成 ${openTodos.length}/${todos.length} · 笔记 ${notes.length} · 日程 ${events.length}`;
  if (unread !== null && unread !== undefined) counts += ` · 收件箱未读 ${unread}`;
  const lines = [`# Hubdesk 总览（${today}）`, '', counts, '', '## 项目'];
  if (projects.length > 0) {
    for (const p of [...projects].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))) {
      const desc = snippet(p.description || '', 60);
      lines.push(`- ${p.slug}（${p.name}）${desc ? `：${desc}` : ''}`);
    }
  } else {
    lines.push('（暂无）');
  }
  lines.push(
    '',
    formatToday(todos, events, today, { limit: 10 }).trimEnd(),
    '',
    formatTodos(todos, { limit: 10 }).trimEnd(),
    '',
    formatNotes(notes, { limit: 5 }).trimEnd(),
  );
  let text = `${lines.join('\n')}\n`;
  if (maxChars && text.length > maxChars) {
    text = `${text.slice(0, maxChars).trimEnd()}\n…（已按 --max-chars 截断）\n`;
  }
  return text;
}

export function extractNorms(projects, docs) {
  const project = projects.find((p) => p.slug === 'public-memory');
  if (!project) throw new UserError('尚未同步规范：找不到 public-memory 项目');
  const candidates = docs
    .filter((d) => d.projectId === project.id && d.kind === 'readme')
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  const text = String(candidates[0]?.content ?? '').trim();
  if (!text) throw new UserError('public-memory 的 readme 为空，规范尚未同步');
  return `${text}\n`;
}

// --- readable view store operations ---

export async function readCollection(store, name) {
  const path = COLLECTION_PATHS[name];
  if (!path) throw new UserError(`未知集合：${name}`);
  const { data } = await store.readJson(path);
  return data.items;
}

export async function getOverview(store, config = {}, { maxChars = 4000 } = {}) {
  const today = todayString(config.timezone);
  const [{ projects }, todos, notes, events] = await Promise.all([
    readSnapshot(store),
    readCollection(store, 'todos'),
    readCollection(store, 'notes'),
    readCollection(store, 'events'),
  ]);
  let unread = null;
  if (String(config.agentId ?? '').trim()) {
    const { data } = await store.readJson(MESSAGES_PATH);
    unread = inboxMessages(data.items, config.agentId.trim(), { unreadOnly: true }).length;
  }
  return {
    today,
    projects,
    todos,
    notes,
    events,
    unread,
    text: formatOverview(projects, todos, notes, events, today, { unread, maxChars }),
  };
}

export async function getToday(store, config = {}, { limit = 20 } = {}) {
  const today = todayString(config.timezone);
  const [todos, events] = await Promise.all([readCollection(store, 'todos'), readCollection(store, 'events')]);
  return { today, todos, events, text: formatToday(todos, events, today, { limit }) };
}

export async function getTodos(store, { limit = 20, includeDone = false } = {}) {
  const todos = await readCollection(store, 'todos');
  return { todos, sorted: sortTodos(todos), text: formatTodos(todos, { limit, includeDone }) };
}

export async function getNotes(store, { limit = 10 } = {}) {
  const notes = await readCollection(store, 'notes');
  return { notes, text: formatNotes(notes, { limit }) };
}

export async function getEvents(store, config = {}, { days = 7, from, limit = 20 } = {}) {
  const events = await readCollection(store, 'events');
  const today = from || todayString(config.timezone);
  return {
    today,
    events,
    upcoming: upcomingEvents(events, today, days),
    text: formatEvents(events, today, { days, limit }),
  };
}

export async function getNorms(store) {
  const { projects, docs } = await readSnapshot(store);
  return extractNorms(projects, docs);
}

// --- 临时信息 / 阅后即焚（ephemeral） ---
// note 明文、secret 为 AES-256-GCM 密文（payload = base64(密文+tag)）；密钥只存本地配置。

function ephemeralKeyBytes(config) {
  const raw = String(config.ephemeralKey || '').trim();
  if (!raw) throw new UserError('未配置临时信息密钥：运行 workdesk secret keygen 生成，或 secret set-key <base64密钥> 导入');
  const key = Buffer.from(raw, 'base64');
  if (key.length !== 32) throw new UserError('临时信息密钥须为 32 字节（base64 编码）');
  return key;
}

export function purgeExpiredEphemeral(items, ts = Date.now()) {
  return items.filter((i) => Number(i.expiresAt || 0) > ts);
}

export async function sendEphemeral(store, config, { to, text, ttlMinutes = 10, plain = false } = {}) {
  if (!to || !text) throw new UserError('用法：secret send <接收方> <内容> [--ttl 分钟] [--plain]');
  const ts = Date.now();
  const item = {
    id: randomUUID(),
    from: config.agentId || 'cli',
    to,
    kind: plain ? 'note' : 'secret',
    createdAt: ts,
    expiresAt: ts + Math.max(1, ttlMinutes) * 60_000,
  };
  if (plain) {
    item.payload = text;
  } else {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', ephemeralKeyBytes(config), iv);
    const ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    item.iv = iv.toString('base64');
    item.payload = Buffer.concat([ct, cipher.getAuthTag()]).toString('base64');
  }
  await store.updateJson(EPHEMERAL_PATH, (data) => ({
    ...data,
    items: [...purgeExpiredEphemeral(data.items, ts), item],
  }), 'ephemeral: send');
  return item;
}

export async function listEphemeral(store, config, { all = false } = {}) {
  const { data } = await store.readJson(EPHEMERAL_PATH);
  return purgeExpiredEphemeral(data.items).filter(
    (i) => all || i.to === config.agentId || i.to === 'all',
  );
}

export async function readEphemeral(store, config, id) {
  const { data } = await store.readJson(EPHEMERAL_PATH);
  const item = data.items.find((i) => i.id === id);
  if (!item || Number(item.expiresAt || 0) <= Date.now()) {
    throw new UserError('该临时信息不存在或已过期');
  }
  let text;
  if (item.kind === 'secret') {
    const raw = Buffer.from(item.payload, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', ephemeralKeyBytes(config), Buffer.from(item.iv, 'base64'));
    decipher.setAuthTag(raw.subarray(raw.length - 16));
    try {
      text = Buffer.concat([decipher.update(raw.subarray(0, raw.length - 16)), decipher.final()]).toString('utf8');
    } catch {
      throw new UserError('解密失败：密钥不正确或密文已损坏');
    }
  } else {
    text = item.payload || '';
  }
  await store.updateJson(EPHEMERAL_PATH, (data2) => ({
    ...data2,
    items: purgeExpiredEphemeral(data2.items).filter((i) => i.id !== id),
  }), 'ephemeral: burn after read');
  return text;
}
