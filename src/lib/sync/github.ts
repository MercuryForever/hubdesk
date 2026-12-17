import {
  emptySnapshot,
  SyncConflictError,
  SyncError,
  type DataSnapshot,
  type PullResult,
  type RepoInfo,
  type SyncAdapter,
  type SyncConfig,
} from './adapter';
import { ALL_DATA_PATHS, DATA_FILES, deserializeSnapshot, serializeSnapshot } from './merge';

interface GitRef {
  object: { sha: string };
}

interface GitCommit {
  tree: { sha: string };
}

interface GitTree {
  tree: { path: string; sha: string; type: string }[];
  truncated?: boolean;
}

interface GitBlob {
  content: string;
  encoding: string;
}

interface GitObject {
  sha: string;
}

interface RepoResponse {
  full_name: string;
  private: boolean;
  default_branch: string;
  permissions?: { push?: boolean };
}

class ApiError extends SyncError {
  status: number;

  constructor(status: number, apiMessage: string) {
    super(apiMessage);
    this.name = 'ApiError';
    this.status = status;
  }
}

function friendlyMessage(status: number, apiMessage: string): string {
  if (status === 401) return 'GitHub 令牌无效或已过期，请重新生成并保存';
  if (status === 403) {
    return /rate limit/i.test(apiMessage)
      ? 'GitHub API 请求过于频繁，请稍后再试'
      : '令牌权限不足：请为数据仓库授予 Contents 读写权限';
  }
  if (status === 404) return '找不到仓库或分支：请检查仓库名、分支名以及令牌是否已授权访问该仓库';
  if (status === 422) return `GitHub 拒绝了请求：${apiMessage || '数据校验失败'}`;
  return `GitHub API 错误（${status}）：${apiMessage || '未知错误'}`;
}

function encodeRef(ref: string): string {
  return ref
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
}

function base64ToUtf8(base64: string): string {
  const binary = atob(base64.replace(/\s/g, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

// 会话内缓存：文件内容按 blob SHA 复用，拉取只下变化文件、推送只传变化文件，
// 缩短单次同步窗口，也降低多端同时写时的冲突概率。
const blobCache = new Map<string, { sha: string; content: string }>();
const lastKnownRevision = new Map<string, string>();

export class GitHubAdapter implements SyncAdapter {
  readonly id = 'github';
  private readonly owner: string;
  private readonly repo: string;
  private readonly branch: string;
  private readonly token: string;

  constructor(config: SyncConfig) {
    this.owner = config.owner;
    this.repo = config.repo;
    this.branch = config.branch;
    this.token = config.token;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const url = `https://api.github.com/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}${path}`;
    const headers: Record<string, string> = {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${this.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...((init.headers as Record<string, string> | undefined) ?? {}),
    };

    let res: Response;
    try {
      res = await fetch(url, { ...init, headers, signal: AbortSignal.timeout(20000) });
    } catch (err) {
      if (err instanceof DOMException && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw new SyncError('连接 GitHub 超时，请检查网络或代理设置');
      }
      throw new SyncError('无法连接 GitHub API，请检查网络或代理设置');
    }

    const text = await res.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
    }

    if (!res.ok) {
      const apiMessage = typeof data === 'object' && data !== null ? String((data as { message?: unknown }).message ?? '') : '';
      throw new ApiError(res.status, apiMessage);
    }
    return data as T;
  }

  private async requestOrThrow<T>(path: string, init: RequestInit = {}): Promise<T> {
    try {
      return await this.request<T>(path, init);
    } catch (err) {
      if (err instanceof ApiError) throw new SyncError(friendlyMessage(err.status, err.message));
      throw err;
    }
  }

  private async fetchRepo(): Promise<RepoResponse> {
    try {
      return await this.request<RepoResponse>('');
    } catch (err) {
      if (err instanceof ApiError) throw new SyncError(friendlyMessage(err.status, err.message));
      throw err;
    }
  }

  async verify(): Promise<RepoInfo> {
    const repo = await this.fetchRepo();
    if (repo.permissions && repo.permissions.push === false) {
      throw new SyncError('当前令牌没有该仓库的写入权限，请授予 Contents 读写权限');
    }
    return { fullName: repo.full_name, private: repo.private, defaultBranch: repo.default_branch };
  }

  private cacheKey(path: string): string {
    return `${this.owner}/${this.repo}@${this.branch}:${path}`;
  }

  /** ETag 条件请求探活远端 ref：无变化时 304 返回，不占 API 配额。 */
  async probe(): Promise<boolean> {
    const key = this.cacheKey('__ref_etag__');
    const etag = (() => {
      try { return localStorage.getItem(key); } catch { return null; }
    })();
    let res: Response;
    try {
      res = await fetch(
        `https://api.github.com/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}/git/ref/heads/${encodeRef(this.branch)}`,
        {
          headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${this.token}`,
            'X-GitHub-Api-Version': '2022-11-28',
            ...(etag ? { 'If-None-Match': etag } : {}),
          },
          signal: AbortSignal.timeout(15000),
        },
      );
    } catch {
      return true; // 探活失败时走完整同步，由同步流程报错
    }
    if (res.status === 304) return false;
    if (!res.ok) return true;
    const newEtag = res.headers.get('etag');
    if (newEtag) {
      try { localStorage.setItem(key, newEtag); } catch { /* ignore */ }
    }
    const data = (await res.json().catch(() => null)) as GitRef | null;
    const sha = data?.object?.sha;
    if (!sha) return true;
    return lastKnownRevision.get(this.cacheKey('__revision__')) !== sha;
  }

  async pull(): Promise<PullResult> {
    let ref: GitRef;
    try {
      ref = await this.request<GitRef>(`/git/ref/heads/${encodeRef(this.branch)}`);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 409)) {
        await this.fetchRepo();
        return { revision: null, snapshot: emptySnapshot() };
      }
      if (err instanceof ApiError) throw new SyncError(friendlyMessage(err.status, err.message));
      throw err;
    }

    const revision = ref.object.sha;
    const commit = await this.requestOrThrow<GitCommit>(`/git/commits/${revision}`);
    const tree = await this.requestOrThrow<GitTree>(`/git/trees/${commit.tree.sha}?recursive=1`);
    const entryByPath = new Map(tree.tree.map((entry) => [entry.path, entry.sha]));

    const files: Record<string, string | null> = {};
    await Promise.all(
      ALL_DATA_PATHS.map(async (path) => {
        const sha = entryByPath.get(path);
        if (!sha) {
          blobCache.delete(this.cacheKey(path));
          files[path] = null;
          return;
        }
        const cached = blobCache.get(this.cacheKey(path));
        if (cached && cached.sha === sha) {
          files[path] = cached.content;
          return;
        }
        const blob = await this.requestOrThrow<GitBlob>(`/git/blobs/${sha}`);
        const content = blob.encoding === 'base64' ? base64ToUtf8(blob.content) : blob.content;
        blobCache.set(this.cacheKey(path), { sha, content });
        files[path] = content;
      }),
    );

    lastKnownRevision.set(this.cacheKey('__revision__'), revision);
    return { revision, snapshot: deserializeSnapshot(files) };
  }

  private async initializeEmptyRepo(todosContent: string): Promise<string> {
    const repo = await this.fetchRepo();
    const contentPath = DATA_FILES.todos
      .split('/')
      .map((part) => encodeURIComponent(part))
      .join('/');
    let result: { commit: { sha: string } };
    try {
      result = await this.request<{ commit: { sha: string } }>(`/contents/${contentPath}`, {
        method: 'PUT',
        body: JSON.stringify({
          message: 'sync: initialize data repository',
          content: utf8ToBase64(todosContent),
        }),
      });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 409 || err.status === 422)) {
        throw new SyncConflictError('远程分支已更新');
      }
      if (err instanceof ApiError) throw new SyncError(friendlyMessage(err.status, err.message));
      throw err;
    }

    if (repo.default_branch !== this.branch) {
      try {
        await this.request('/git/refs', {
          method: 'POST',
          body: JSON.stringify({ ref: `refs/heads/${this.branch}`, sha: result.commit.sha }),
        });
      } catch (err) {
        if (err instanceof ApiError && (err.status === 422 || err.status === 409)) {
          throw new SyncConflictError('远程分支已存在');
        }
        if (err instanceof ApiError) throw new SyncError(friendlyMessage(err.status, err.message));
        throw err;
      }
    }
    return result.commit.sha;
  }

  async push(snapshot: DataSnapshot, baseRevision: string | null): Promise<{ revision: string }> {
    const files = serializeSnapshot(snapshot);
    // 空仓库无法直接使用 Git Data API（创建 blob 会返回 409），先用 Contents API 创建首个提交
    const currentBase = baseRevision ?? (await this.initializeEmptyRepo(files[DATA_FILES.todos]));
    // 只上传内容变化的文件；未变化的由 base_tree 保留
    const changed = Object.entries(files).filter(
      ([path, content]) => blobCache.get(this.cacheKey(path))?.content !== content,
    );
    if (changed.length === 0) return { revision: currentBase };
    const treeEntries = await Promise.all(
      changed.map(async ([path, content]) => {
        const blob = await this.requestOrThrow<GitObject>('/git/blobs', {
          method: 'POST',
          body: JSON.stringify({ content, encoding: 'utf-8' }),
        });
        return { path, mode: '100644', type: 'blob', sha: blob.sha, content };
      }),
    );

    const baseCommit = await this.requestOrThrow<GitCommit>(`/git/commits/${currentBase}`);
    const tree = await this.requestOrThrow<GitObject>('/git/trees', {
      method: 'POST',
      // GitHub 要求 tree 条目只能带 sha 或 content 之一；content 仅本地缓存用，发送前剥掉
      body: JSON.stringify({
        base_tree: baseCommit.tree.sha,
        tree: treeEntries.map(({ content: _content, ...entry }) => entry),
      }),
    });

    const commit = await this.requestOrThrow<GitObject>('/git/commits', {
      method: 'POST',
      body: JSON.stringify({
        message: `sync: ${new Date().toISOString()}`,
        tree: tree.sha,
        parents: [currentBase],
      }),
    });

    try {
      await this.request(`/git/refs/heads/${encodeRef(this.branch)}`, {
        method: 'PATCH',
        body: JSON.stringify({ sha: commit.sha, force: false }),
      });
    } catch (err) {
      if (err instanceof ApiError && (err.status === 422 || err.status === 409)) {
        throw new SyncConflictError('远程分支已更新');
      }
      if (err instanceof ApiError) throw new SyncError(friendlyMessage(err.status, err.message));
      throw err;
    }

    for (const entry of treeEntries) {
      blobCache.set(this.cacheKey(entry.path), { sha: entry.sha, content: entry.content });
    }
    lastKnownRevision.set(this.cacheKey('__revision__'), commit.sha);
    return { revision: commit.sha };
  }
}
