import { useLiveQuery } from 'dexie-react-hooks';
import { Brain, FolderKanban, Plus, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import ProjectFormModal from '../components/projects/ProjectFormModal';
import ProjectSummary from '../components/projects/ProjectSummary';
import { db } from '../lib/db';
import { isMemory, phases, phaseOf } from '../lib/projectBoard';
import { DOC_KIND_META } from '../lib/projects';
import { cn, formatTime } from '../lib/utils';

export default function ProjectsPage({ memory = false }: { memory?: boolean }) {
  const [search, setSearch] = useState('');
  const [phase, setPhase] = useState('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const newParam = params.get('new');
  const q = search.trim().toLowerCase();
  const projects = useLiveQuery(async () => {
    const list = await db.projects.orderBy('updatedAt').reverse()
      .filter((p) => isMemory(p.slug) === memory).toArray();
    if (!q) return list;
    const docs = await db.projectDocs.where('projectId').anyOf(list.map((p) => p.id)).toArray();
    const hits = new Set(docs.filter((d) =>
      [DOC_KIND_META[d.kind].label, d.title, d.content, ...d.tags].join(' ').toLowerCase().includes(q),
    ).map((d) => d.projectId));
    return list.filter((p) => hits.has(p.id) || [
      p.name, p.slug, p.description, p.repoUrl, ...p.tags, ...Object.values(p.tracking ?? {}),
      ...(p.milestones ?? []).map((m) => m.title),
    ].join(' ').toLowerCase().includes(q));
  }, [memory, q]);

  useEffect(() => {
    if (!newParam || memory) return;
    setDialogOpen(true);
    navigate('/projects', { replace: true });
  }, [newParam, navigate, memory]);

  const visible = projects?.filter((p) => phase === 'all' || phaseOf(p) === phase);
  const Icon = memory ? Brain : FolderKanban;
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-7xl space-y-6 px-4 py-6 md:p-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{memory ? '记忆中心' : '项目中心'}</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
              {memory ? '按项目标识归类，访问权限沿用原数据仓库。' : '查看当前目标、下一步与里程碑验收进度。'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-sm">
            <Link className="flex items-center gap-2 hover:underline" to={memory ? '/projects' : '/memories'}>
              {memory ? <FolderKanban size={16} /> : <Brain size={16} />}
              {memory ? '项目中心' : '记忆中心'}
            </Link>
            {!memory && (
              <button onClick={() => setDialogOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 font-medium text-white hover:bg-indigo-500">
                <Plus size={16} />新建项目
              </button>
            )}
          </div>
        </header>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-indigo-100 pb-4 dark:border-white/10">
          {!memory && (
            <div className="flex flex-wrap gap-1">
              {Object.entries({ all: '全部', ...phases }).map(([key, label]) => (
                <button key={key} aria-pressed={phase === key} onClick={() => setPhase(key)}
                  className={cn('rounded-lg px-2.5 py-2 text-xs font-medium transition-colors',
                    phase === key ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-400/20 dark:text-indigo-200'
                      : 'text-zinc-600 hover:bg-indigo-50 dark:text-zinc-300 dark:hover:bg-white/10')}>
                  {label} <span className="ml-1 tabular-nums">{projects?.filter((p) => key === 'all' || phaseOf(p) === key).length}</span>
                </button>
              ))}
            </div>
          )}
          <label className="flex w-full items-center gap-2 rounded-xl border border-indigo-100 px-3 focus-within:border-indigo-500 sm:w-64 dark:border-white/15">
            <Search size={16} className="text-zinc-500" />
            <input type="search" aria-label={memory ? '搜索记忆' : '搜索项目'} value={search}
              onChange={(e) => setSearch(e.target.value)} placeholder={memory ? '搜索记忆与文档' : '搜索项目、负责人或文档'}
              className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
        </div>
        {!visible?.length ? (
          <div role="status" className="flex flex-col items-center gap-3 py-16 text-sm text-zinc-500 dark:text-zinc-400">
            <Icon size={36} strokeWidth={1.4} />
            {!visible ? '加载中…' : q || phase !== 'all' ? (
              <><p>没有匹配结果</p><button className="underline" onClick={() => { setSearch(''); setPhase('all'); }}>清除筛选</button></>
            ) : memory ? '暂无已识别的记忆' : '还没有项目，点击「新建项目」开始推进。'}
          </div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-4">
            {visible.map((p) => (
              <Link key={p.id} to={(memory ? '/memories/' : '/projects/') + encodeURIComponent(p.id) + (memory ? '' : '?tab=board')}
                className="flex min-w-0 flex-col rounded-2xl border border-indigo-100 bg-white p-5 shadow-sm transition hover:border-indigo-400 hover:shadow-md focus-visible:outline-2 focus-visible:outline-indigo-500 dark:border-white/10 dark:bg-[#151b31] dark:hover:border-indigo-400">
                {memory ? (
                  <div className="flex items-center gap-3">
                    <Brain size={20} className="shrink-0 text-indigo-500" />
                    <div className="min-w-0">
                      <h2 className="truncate font-semibold">{p.name}</h2>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{p.slug} · {formatTime(p.updatedAt)}</p>
                    </div>
                  </div>
                ) : <ProjectSummary project={p} compact />}
              </Link>
            ))}
          </div>
        )}
      </div>
      <ProjectFormModal open={dialogOpen} onClose={() => setDialogOpen(false)}
        onSaved={(p) => navigate('/projects/' + encodeURIComponent(p.id) + '?tab=board')} />
    </div>
  );
}
