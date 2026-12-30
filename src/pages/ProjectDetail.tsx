import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, Check, Copy, FileText, FolderKanban, Pencil, Plus, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import ProjectBoard from '../components/projects/ProjectBoard';
import { isMemory } from '../lib/projectBoard';
import ProjectDocEditor from '../components/projects/ProjectDocEditor';
import ProjectFormModal from '../components/projects/ProjectFormModal';
import ProjectLogPanel from '../components/projects/ProjectLogPanel';
import { db, deleteProject } from '../lib/db';
import { addProjectNote, buildProjectContext, DOC_KIND_META } from '../lib/projects';
import type { ProjectDoc } from '../lib/types';
import { cn, copyText, formatTime } from '../lib/utils';

type Tab = 'board' | 'readme' | 'plan' | 'status' | 'log' | 'note';
const TAB_ORDER: Tab[] = ['readme', 'plan', 'status', 'log', 'note'];

export default function ProjectDetailPage() {
  const { id = '' } = useParams();
  return <ProjectDetail key={id} id={id} />;
}

function ProjectDetail({ id }: { id: string }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  // Mount the editor only after its document has loaded, never with a temporary template.
  const data = useLiveQuery(async () => {
    const [project, docs] = await Promise.all([
      db.projects.get(id), db.projectDocs.where('projectId').equals(id).toArray(),
    ]);
    return { project: project ?? null, docs };
  }, [id]);
  const project = data?.project;
  const docs = data?.docs ?? [];

  const memory = !!project && isMemory(project.slug);
  const tabs: Tab[] = memory ? TAB_ORDER : ['board', ...TAB_ORDER];
  const rawTab = params.get('tab');
  const tab: Tab = tabs.includes(rawTab as Tab) ? (rawTab as Tab) : 'readme';
  const setTab = (next: Tab) => {
    const query = new URLSearchParams(params);
    if (next === 'readme') query.delete('tab');
    else query.set('tab', next);
    setParams(query, { replace: true });
  };

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [copied, setCopied] = useState(false);

  const logs = useMemo(() => docs.filter((d) => d.kind === 'log'), [docs]);
  const notes = useMemo(() => docs.filter((d) => d.kind === 'note'), [docs]);

  if (project === undefined) {
    return <div className="flex h-full items-center justify-center text-sm text-zinc-400">加载中…</div>;
  }

  if (project === null) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-400">
        <FolderKanban size={32} strokeWidth={1.5} />
        <p className="text-sm">项目不存在或已被删除</p>
        <button
          onClick={() => navigate('/projects')}
          className="rounded-xl border border-indigo-100 px-3 py-1.5 text-xs font-medium text-zinc-600 hover:bg-indigo-50 dark:border-indigo-400/25 dark:text-zinc-300 dark:hover:bg-white/5"
        >
          返回项目列表
        </button>
      </div>
    );
  }

  const handleCopyContext = async () => {
    const ok = await copyText(buildProjectContext(project, docs));
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    }
  };

  const handleDelete = async () => {
    await deleteProject(project.id);
    navigate(memory ? '/memories' : '/projects', { replace: true });
  };

  const countFor = (t: Tab) => (t === 'log' ? logs.length : t === 'note' ? notes.length : 0);

  return (
    <div className="flex h-full flex-col">
      <div className="max-h-[45%] shrink-0 overflow-y-auto border-b [overflow-wrap:anywhere] border-indigo-100 dark:border-indigo-400/15">
        <div className="px-3 pt-3 sm:px-5 md:px-8">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => navigate(memory ? '/memories' : '/projects')}
              title={memory ? '返回记忆中心' : '返回项目列表'}
              aria-label={memory ? '返回记忆中心' : '返回项目列表'}
              className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 dark:hover:bg-white/5 dark:hover:text-zinc-100"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
              <FolderKanban size={17} />
            </div>
            <div className="min-w-32 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <h1 className="truncate text-lg font-semibold">{project.name}</h1>
                <span className="truncate font-mono text-[11px] text-zinc-400">{project.slug}</span>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyContext()}
                title="复制供 agent 读取的精简上下文"
                className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-100 px-2.5 py-1.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-indigo-50 dark:border-indigo-400/25 dark:text-zinc-300 dark:hover:bg-white/5"
              >
                {copied ? <Check size={13} className="text-sky-500" /> : <Copy size={13} />}
                {copied ? '已复制' : '复制上下文'}
              </button>
              <button
                type="button"
                onClick={() => setEditOpen(true)}
                title="编辑项目信息"
                className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-indigo-50 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
              >
                <Pencil size={15} />
              </button>
              {confirmDelete ? (
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleDelete()}
                    className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-500"
                  >
                    确认删除项目
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-md px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-indigo-50 dark:hover:bg-white/5"
                  >
                    取消
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title="删除项目"
                  className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>

          {(project.description || project.tags.length > 0 || project.repoUrl) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 pl-8 text-xs text-zinc-500">
              {project.description && <span className="min-w-0">{project.description}</span>}
              {project.repoUrl && (
                <a
                  href={project.repoUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {project.repoUrl.replace(/^https?:\/\//, '')}
                </a>
              )}
              {project.tags.map((tag) => (
                <span key={tag} className="text-zinc-400">
                  #{tag}
                </span>
              ))}
              <span className="ml-auto text-zinc-400">更新于 {formatTime(project.updatedAt)}</span>
            </div>
          )}

          <nav className="mt-2.5 flex gap-1 overflow-x-auto">
            {tabs.map((t) => {
              const count = countFor(t);
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className={cn(
                    'flex shrink-0 items-center gap-1.5 border-b-2 px-2.5 py-2 text-sm font-medium transition-colors',
                    tab === t
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200',
                  )}
                >
                  {t === 'board' ? '推进面板' : DOC_KIND_META[t].label}
                  {count > 0 && (
                    <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 text-[10px] text-zinc-500 dark:bg-white/10 dark:text-zinc-400">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      <div className="min-h-0 flex-1">
        {tab === 'board' && <ProjectBoard key={id} project={project} onEdit={() => setEditOpen(true)} />}
        {(tab === 'readme' || tab === 'plan' || tab === 'status') && (
          <ProjectDocEditor
            key={`${project.id}:${tab}`}
            projectId={project.id}
            kind={tab}
            doc={docs.find((d) => d.kind === tab)}
          />
        )}
        {tab === 'log' && <ProjectLogPanel projectId={project.id} logs={logs} />}
        {tab === 'note' && <ProjectNotesPanel projectId={project.id} notes={notes} />}
      </div>

      <ProjectFormModal
        open={editOpen}
        project={project}
        onClose={() => setEditOpen(false)}
        onSaved={() => undefined}
      />
    </div>
  );
}

function ProjectNotesPanel({ projectId, notes }: { projectId: string; notes: ProjectDoc[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const sorted = useMemo(() => [...notes].sort((a, b) => b.updatedAt - a.updatedAt), [notes]);
  const selected = sorted.find((d) => d.id === selectedId) ?? null;
  const [creating, setCreating] = useState(false);

  const create = async () => {
    if (creating) return;
    setCreating(true);
    try {
      const doc = await addProjectNote(projectId);
      setSelectedId(doc.id);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="flex h-full min-h-0">
      <aside
        className={cn(
          'flex w-full shrink-0 flex-col border-r border-indigo-100 bg-indigo-50/60 md:flex md:w-64 dark:border-indigo-400/15 dark:bg-[#151b31]/30',
          selected && 'max-md:hidden',
        )}
      >
        <div className="flex items-center justify-between border-b border-indigo-100 p-3 dark:border-indigo-400/15">
          <span className="px-1 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            项目资料 <span className="font-normal text-zinc-400">{notes.length}</span>
          </span>
          <button
            type="button"
            onClick={() => void create()}
            disabled={creating}
            className="flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:opacity-50"
          >
            <Plus size={13} /> 新建资料
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {sorted.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-zinc-500">还没有补充资料，点击「新建资料」添加文档</p>
          ) : (
            <ul className="space-y-0.5">
              {sorted.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(d.id)}
                    className={cn(
                      'w-full rounded-xl px-2.5 py-2 text-left transition-colors',
                      selected?.id === d.id
                        ? 'bg-indigo-50 dark:bg-indigo-500/15'
                        : 'hover:bg-zinc-200/50 dark:hover:bg-white/5/60',
                    )}
                  >
                    <div
                      className={cn(
                        'truncate text-sm font-medium',
                        selected?.id === d.id
                          ? 'text-indigo-700 dark:text-indigo-300'
                          : 'text-zinc-800 dark:text-zinc-200',
                      )}
                    >
                      {d.title || '未命名资料'}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-zinc-500">
                      {d.content.replace(/[#>*`\-[\]]/g, '').replace(/\s+/g, ' ').trim() || '空白资料'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">{formatTime(d.updatedAt)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <section className={cn('min-w-0 flex-1 md:flex', !selected && 'max-md:hidden')}>
        {selected ? (
          <div className="flex h-full min-h-0 flex-1 flex-col">
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="flex items-center gap-1.5 border-b border-indigo-100 px-3 py-2 text-xs font-medium text-zinc-500 md:hidden dark:border-indigo-400/15"
            >
              <ArrowLeft size={14} /> 返回资料列表
            </button>
            <div className="min-h-0 flex-1">
              <ProjectDocEditor
                key={selected.id}
                projectId={projectId}
                kind="note"
                doc={selected}
                onDeleted={() => setSelectedId(null)}
              />
            </div>
          </div>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 text-zinc-400">
            <FileText size={30} strokeWidth={1.5} />
            <p className="text-sm">选择一份资料，或新建资料</p>
          </div>
        )}
      </section>
    </div>
  );
}
