import { AlertTriangle, Bot, Inbox, RefreshCw, Settings } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { fetchAgentsData, type AgentsData } from '../lib/agents';
import { isConfigComplete, loadConfig } from '../lib/sync/config';
import type { AgentMessage, AgentRecord } from '../lib/types';
import { cn, formatTime } from '../lib/utils';

const KIND_LABELS: Record<AgentMessage['kind'], string> = {
  message: '消息',
  question: '问题',
  task: '任务',
  handoff: '交接',
};

const STATUS_META: Record<AgentMessage['status'], { label: string; cls: string }> = {
  unread: {
    label: '未读',
    cls: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
  ack: {
    label: '已确认',
    cls: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  done: {
    label: '已完成',
    cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
};

type StatusFilter = 'all' | AgentMessage['status'];

const STATUS_FILTERS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: '全部' },
  { value: 'unread', label: '未读' },
  { value: 'ack', label: '已确认' },
  { value: 'done', label: '已完成' },
];

const PAGE_SIZE = 50;
const ACTIVE_WINDOW_MS = 30 * 60 * 1000;

function relativeTime(ts: number, now: number): string {
  if (!ts) return '从未在线';
  const diff = now - ts;
  if (diff < 60 * 1000) return '刚刚';
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`;
  if (diff < 30 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`;
  return formatTime(ts);
}

function presence(agent: AgentRecord, now: number): { label: string; dotCls: string } {
  const diff = now - agent.lastSeenAt;
  if (agent.lastSeenAt && diff <= ACTIVE_WINDOW_MS) {
    return { label: '活跃', dotCls: 'bg-sky-500' };
  }
  if (agent.lastSeenAt && diff <= 24 * 60 * 60 * 1000) {
    return { label: '今日活跃', dotCls: 'bg-amber-500' };
  }
  return { label: '离线', dotCls: 'bg-zinc-300 dark:bg-zinc-600' };
}

export default function AgentsPage() {
  const navigate = useNavigate();
  const [configured] = useState(() => isConfigComplete(loadConfig()));
  const [data, setData] = useState<AgentsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [agentFilter, setAgentFilter] = useState('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const requestRef = useRef(0);

  const refresh = useCallback(async () => {
    const config = loadConfig();
    if (!isConfigComplete(config)) return;
    const requestId = ++requestRef.current;
    setLoading(true);
    try {
      const next = await fetchAgentsData(config);
      if (requestRef.current !== requestId) return;
      setData(next);
      setError(null);
      setFetchedAt(Date.now());
      setNow(Date.now());
    } catch (err) {
      if (requestRef.current !== requestId) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setError(err instanceof Error ? err.message : '拉取失败，请稍后重试');
    } finally {
      if (requestRef.current === requestId) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [statusFilter, agentFilter]);

  const agentName = useCallback(
    (id: string) => {
      if (id === '*') return '所有 agent';
      return data?.agents.find((a) => a.id === id)?.name ?? id;
    },
    [data],
  );

  const stats = useMemo(() => {
    const messages = data?.messages ?? [];
    return {
      agents: data?.agents.length ?? 0,
      unread: messages.filter((m) => m.status === 'unread').length,
      pendingTasks: messages.filter(
        (m) => (m.kind === 'task' || m.kind === 'handoff') && m.status !== 'done',
      ).length,
    };
  }, [data]);

  const filtered = useMemo(() => {
    const messages = data?.messages ?? [];
    return messages.filter((m) => {
      if (statusFilter !== 'all' && m.status !== statusFilter) return false;
      if (agentFilter !== 'all' && m.from !== agentFilter && m.to !== agentFilter && m.to !== '*') {
        return false;
      }
      return true;
    });
  }, [data, statusFilter, agentFilter]);

  const toggleExpanded = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Agents</h1>
            <p className="mt-1 text-sm text-zinc-500">
              {stats.agents} 个 agent · {stats.unread} 条未读 · {stats.pendingTasks} 个待处理任务
              {fetchedAt ? ` · 更新于 ${formatTime(fetchedAt)}` : ''}
            </p>
          </div>
          {configured && (
            <button
              onClick={() => void refresh()}
              disabled={loading}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-indigo-100 bg-white px-3 text-sm font-medium text-zinc-700 transition-colors hover:border-zinc-300 disabled:opacity-50 dark:border-indigo-400/15 dark:bg-[#151b31] dark:text-zinc-200 dark:hover:border-zinc-700"
            >
              <RefreshCw size={15} className={cn(loading && 'animate-spin')} />
              {loading ? '刷新中…' : '刷新'}
            </button>
          )}
        </header>

        {!configured ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-indigo-100 py-16 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
            <Bot size={30} strokeWidth={1.5} className="text-zinc-400" />
            <p className="max-w-sm px-4">
              Agents 视图从数据仓库只读拉取 agent 名册与收件箱，需要先配置 GitHub 数据仓库同步。
            </p>
            <button
              onClick={() => navigate('/settings')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Settings size={14} /> 去设置页配置
            </button>
          </div>
        ) : error && !data ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-red-200 py-16 text-center text-sm text-zinc-500 dark:border-red-500/30">
            <AlertTriangle size={30} strokeWidth={1.5} className="text-red-400" />
            <p className="max-w-md px-4">{error}</p>
            <button
              onClick={() => void refresh()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
            >
              <RefreshCw size={14} className={cn(loading && 'animate-spin')} /> 重试
            </button>
          </div>
        ) : !data ? (
          <div className="rounded-2xl border border-dashed border-indigo-100 py-16 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
            正在拉取 agent 名册与收件箱…
          </div>
        ) : (
          <>
            {error && (
              <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                <AlertTriangle size={14} className="shrink-0" />
                <span className="min-w-0 flex-1">刷新失败：{error}（下方为上次拉取的数据）</span>
                <button
                  onClick={() => void refresh()}
                  disabled={loading}
                  className="shrink-0 font-medium underline underline-offset-2 disabled:opacity-50"
                >
                  重试
                </button>
              </div>
            )}

            <section>
              <h2 className="mb-3 text-sm font-semibold text-zinc-700 dark:text-zinc-200">名册</h2>
              {data.agents.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-indigo-100 py-10 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
                  还没有 agent 注册。agent 通过 helper 或 CLI 的 agent register 注册后会出现在这里。
                </div>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {data.agents.map((agent) => {
                    const state = presence(agent, now);
                    return (
                      <div
                        key={agent.id}
                        className="flex flex-col rounded-2xl border border-indigo-100 bg-white p-4 dark:border-indigo-400/15 dark:bg-[#151b31]/60"
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                            <Bot size={18} />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-semibold">{agent.name}</div>
                            <div className="truncate font-mono text-[11px] text-zinc-400">{agent.id}</div>
                          </div>
                          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-500">
                            <span className={cn('h-2 w-2 rounded-full', state.dotCls)} />
                            {state.label}
                          </span>
                        </div>
                        {agent.kind && (
                          <p className="mt-3 text-xs text-zinc-500">
                            类型 <span className="font-mono">{agent.kind}</span>
                          </p>
                        )}
                        {agent.capabilities.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {agent.capabilities.map((cap) => (
                              <span
                                key={cap}
                                className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-zinc-500 dark:bg-white/10 dark:text-zinc-400"
                              >
                                {cap}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="mt-auto pt-3 text-[11px] text-zinc-400">
                          最后在线 {relativeTime(agent.lastSeenAt, now)}
                          {agent.lastSeenAt ? ` · ${formatTime(agent.lastSeenAt)}` : ''}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="mt-8">
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <h2 className="mr-auto flex items-center gap-1.5 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                  <Inbox size={15} /> 收件箱
                  <span className="font-normal text-zinc-400">（{filtered.length} 条）</span>
                </h2>
                <div className="flex rounded-xl border border-indigo-100 bg-white p-0.5 dark:border-indigo-400/15 dark:bg-[#151b31]">
                  {STATUS_FILTERS.map((filter) => (
                    <button
                      key={filter.value}
                      onClick={() => setStatusFilter(filter.value)}
                      className={cn(
                        'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                        statusFilter === filter.value
                          ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                          : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200',
                      )}
                    >
                      {filter.label}
                    </button>
                  ))}
                </div>
                <select
                  value={agentFilter}
                  onChange={(e) => setAgentFilter(e.target.value)}
                  aria-label="按 agent 过滤"
                  className="h-8 rounded-xl border border-indigo-100 bg-white px-2 text-xs text-zinc-700 outline-none dark:border-indigo-400/15 dark:bg-[#151b31] dark:text-zinc-200"
                >
                  <option value="all">全部 agent</option>
                  {data.agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name}（{agent.id}）
                    </option>
                  ))}
                </select>
              </div>

              {data.messages.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-indigo-100 py-10 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
                  收件箱是空的，还没有 agent 互相留言。
                </div>
              ) : filtered.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-indigo-100 py-10 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
                  没有符合过滤条件的消息
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filtered.slice(0, visibleCount).map((message) => {
                    const status = STATUS_META[message.status];
                    const isExpanded = expanded.has(message.id);
                    const longBody = message.body.length > 180;
                    const leaseActive =
                      message.claimedBy && message.leaseExpiresAt > now && message.status !== 'done';
                    return (
                      <article
                        key={message.id}
                        className="rounded-2xl border border-indigo-100 bg-white p-4 dark:border-indigo-400/15 dark:bg-[#151b31]/60"
                      >
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-xs">
                          <span className="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-zinc-600 dark:bg-white/10 dark:text-zinc-300">
                            {KIND_LABELS[message.kind]}
                          </span>
                          <span className={cn('rounded-full px-2 py-0.5 font-medium', status.cls)}>
                            {status.label}
                          </span>
                          <span className="min-w-0 truncate text-zinc-500">
                            {agentName(message.from)}
                            <span className="mx-1 text-zinc-300 dark:text-zinc-600">→</span>
                            {agentName(message.to)}
                          </span>
                          <span className="ml-auto shrink-0 text-zinc-400">
                            {relativeTime(message.createdAt, now)} · {formatTime(message.createdAt)}
                          </span>
                        </div>
                        {message.subject && (
                          <h3 className="mt-2 text-sm font-semibold break-words">{message.subject}</h3>
                        )}
                        {message.body && (
                          <p
                            className={cn(
                              'mt-1.5 text-sm leading-relaxed break-words whitespace-pre-wrap text-zinc-600 dark:text-zinc-300',
                              !isExpanded && 'line-clamp-3',
                            )}
                          >
                            {message.body}
                          </p>
                        )}
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-400">
                          {message.project && <span>项目 {message.project}</span>}
                          {message.replyTo && <span>回复 {message.replyTo.slice(0, 8)}</span>}
                          {leaseActive && (
                            <span>
                              {agentName(message.claimedBy)} 认领中 · 租约至{' '}
                              {formatTime(message.leaseExpiresAt)}
                            </span>
                          )}
                          {longBody && (
                            <button
                              onClick={() => toggleExpanded(message.id)}
                              className="font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400"
                            >
                              {isExpanded ? '收起' : '展开全文'}
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                  {filtered.length > visibleCount && (
                    <button
                      onClick={() => setVisibleCount((count) => count + PAGE_SIZE)}
                      className="rounded-xl border border-indigo-100 bg-white py-2 text-sm font-medium text-zinc-600 transition-colors hover:border-zinc-300 dark:border-indigo-400/15 dark:bg-[#151b31] dark:text-zinc-300 dark:hover:border-zinc-700"
                    >
                      显示更多（还剩 {filtered.length - visibleCount} 条）
                    </button>
                  )}
                </div>
              )}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
