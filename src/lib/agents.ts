import type { SyncConfig } from './sync/adapter';
import type { AgentMessage, AgentRecord } from './types';

// 只读拉取 agent 注册表与收件箱。刻意不走同步引擎：
// agents/messages 不在同步集合里，网页端永不回写这两份文件。

export interface AgentsData {
  agents: AgentRecord[];
  messages: AgentMessage[];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function asNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

function parseAgents(raw: unknown): AgentRecord[] {
  const items = asRecord(raw).items;
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      const a = asRecord(item);
      return {
        id: asString(a.id),
        name: asString(a.name) || asString(a.id),
        kind: asString(a.kind),
        capabilities: Array.isArray(a.capabilities)
          ? a.capabilities.filter((c): c is string => typeof c === 'string')
          : [],
        lastSeenAt: asNumber(a.lastSeenAt),
        createdAt: asNumber(a.createdAt),
        updatedAt: asNumber(a.updatedAt),
      };
    })
    .filter((a) => a.id)
    .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
}

const MESSAGE_KINDS = new Set(['message', 'question', 'task', 'handoff']);
const MESSAGE_STATUSES = new Set(['unread', 'ack', 'done']);

function parseMessages(raw: unknown): AgentMessage[] {
  const items = asRecord(raw).items;
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      const m = asRecord(item);
      const kind = asString(m.kind);
      const status = asString(m.status);
      return {
        id: asString(m.id),
        from: asString(m.from),
        to: asString(m.to),
        kind: (MESSAGE_KINDS.has(kind) ? kind : 'message') as AgentMessage['kind'],
        subject: asString(m.subject),
        body: asString(m.body),
        status: (MESSAGE_STATUSES.has(status) ? status : 'unread') as AgentMessage['status'],
        project: asString(m.project),
        createdAt: asNumber(m.createdAt),
        updatedAt: asNumber(m.updatedAt),
        claimedBy: asString(m.claimedBy),
        leaseExpiresAt: asNumber(m.leaseExpiresAt),
        replyTo: asString(m.replyTo),
      };
    })
    .filter((m) => m.id)
    .sort((a, b) => b.createdAt - a.createdAt);
}

function friendlyMessage(status: number, apiMessage: string): string {
  if (status === 401) return 'GitHub 令牌无效或已过期，请到设置页重新生成并保存';
  if (status === 403) {
    return /rate limit/i.test(apiMessage)
      ? 'GitHub API 请求过于频繁，请稍后再试'
      : '令牌权限不足：请为数据仓库授予 Contents 读取权限';
  }
  if (status === 404) return '找不到数据仓库或分支：请检查设置页的仓库名、分支名与令牌授权范围';
  return `GitHub API 错误（${status}）：${apiMessage || '未知错误'}`;
}

async function fetchJsonFile(
  config: SyncConfig,
  path: string,
  signal: AbortSignal,
): Promise<unknown> {
  const encodedPath = path.split('/').map(encodeURIComponent).join('/');
  const url =
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}` +
    `/contents/${encodedPath}?ref=${encodeURIComponent(config.branch)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Accept: 'application/vnd.github.raw+json',
        Authorization: `Bearer ${config.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new Error('连接 GitHub 超时，请检查网络或代理设置');
    }
    throw new Error('无法连接 GitHub API，请检查网络或代理设置');
  }
  if (res.status === 404) {
    // 文件尚不存在（还没有 agent 注册/发消息）视为空数据；
    // 仓库或分支配错同样是 404，由另一份文件的错误或空状态提示兜底。
    return { version: 1, items: [] };
  }
  if (!res.ok) {
    let apiMessage = '';
    try {
      const data: unknown = await res.json();
      apiMessage = asString(asRecord(data).message);
    } catch {
      // 非 JSON 错误响应，忽略
    }
    throw new Error(friendlyMessage(res.status, apiMessage));
  }
  try {
    return await res.json();
  } catch {
    throw new Error(`远程文件 ${path} 不是有效的 JSON`);
  }
}

export async function fetchAgentsData(config: SyncConfig): Promise<AgentsData> {
  const signal = AbortSignal.timeout(20000);
  // 先确认仓库可达：文件缺失与仓库/分支配错都是 404，
  // 不先验仓库的话配错时会误报「暂无数据」。
  const repoUrl =
    `https://api.github.com/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}`;
  let repoRes: Response;
  try {
    repoRes = await fetch(repoUrl, {
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${config.token}`,
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    if (err instanceof DOMException && err.name === 'TimeoutError') {
      throw new Error('连接 GitHub 超时，请检查网络或代理设置');
    }
    throw new Error('无法连接 GitHub API，请检查网络或代理设置');
  }
  if (!repoRes.ok) {
    let apiMessage = '';
    try {
      const data: unknown = await repoRes.json();
      apiMessage = asString(asRecord(data).message);
    } catch {
      // 非 JSON 错误响应，忽略
    }
    throw new Error(friendlyMessage(repoRes.status, apiMessage));
  }
  const [agentsRaw, messagesRaw] = await Promise.all([
    fetchJsonFile(config, 'data/agents.json', signal),
    fetchJsonFile(config, 'data/messages.json', signal),
  ]);
  return { agents: parseAgents(agentsRaw), messages: parseMessages(messagesRaw) };
}
