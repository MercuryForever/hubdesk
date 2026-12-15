import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';

export const PROJECTS_PATH = 'data/projects.json';
export const DOCS_PATH = 'data/projectDocs.json';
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
  for (const key of ['owner', 'repo', 'branch']) {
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
  return { owner, repo, branch, token, tokenSource: source, apiBase };
}

export function describeConfig() {
  const file = readConfigFile();
  const owner = process.env.WORKDESK_OWNER || file.owner || '';
  const repo = process.env.WORKDESK_REPO || file.repo || '';
  const branch = process.env.WORKDESK_BRANCH || file.branch || 'main';
  const { source } = resolveToken(file);
  return { configPath: configPath(), owner, repo, branch, tokenSource: source || '未配置' };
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
