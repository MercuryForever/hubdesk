import { useLiveQuery } from 'dexie-react-hooks';
import { FolderKanban, Plus, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import ProjectFormModal from '../components/projects/ProjectFormModal';
import { db } from '../lib/db';
import { DOC_KIND_META } from '../lib/projects';
import type { Project, ProjectDoc } from '../lib/types';
import { formatTime } from '../lib/utils';

function plainPreview(content: string): string {
  return content
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line && !/^#{1,6}\s/.test(line) && !/^[-*]\s*$/.test(line))
    .join(' ')
    .replace(/[*`>#[\]]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function statusSnippet(docs: ProjectDoc[]): string {
  const status = docs.find((d) => d.kind === 'status');
  const text = status ? plainPreview(status.content) : '';
  if (text) return text;
  const log = docs
    .filter((d) => d.kind === 'log')
    .sort((a, b) => b.createdAt - a.createdAt)[0];
  return log ? plainPreview(log.content) : '';
}

export default function ProjectsPage() {
  const projects = useLiveQuery(() => db.projects.orderBy('updatedAt').reverse().toArray(), []);
  const docs = useLiveQuery(() => db.projectDocs.toArray(), []);
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const newParam = params.get('new');

  useEffect(() => {
    if (!newParam) return;
    setDialogOpen(true);
    navigate('/projects', { replace: true });
  }, [newParam, navigate]);

  const docsByProject = useMemo(() => {
    const map = new Map<string, ProjectDoc[]>();
    for (const doc of docs ?? []) {
      const list = map.get(doc.projectId) ?? [];
      list.push(doc);
      map.set(doc.projectId, list);
    }
    return map;
  }, [docs]);

  const filtered = useMemo(() => {
    if (!projects) return [];
    const q = search.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => {
      const projectDocs = docsByProject.get(p.id) ?? [];
      const haystack = [
        p.name,
        p.slug,
        p.description,
        p.repoUrl,
        p.tags.join(' '),
        ...projectDocs.map((d) => `${DOC_KIND_META[d.kind].label} ${d.title} ${d.content} ${d.tags.join(' ')}`),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [projects, search, docsByProject]);

  const openProject = (project: Project) => {
    navigate(`/projects/${encodeURIComponent(project.id)}`);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">项目</h1>
            <p className="mt-1 text-sm text-zinc-500">
              {projects?.length ?? 0} 个项目 · 沉淀计划、进度与 agent 共享记忆
            </p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-indigo-100 bg-white px-2.5 sm:flex-none dark:border-indigo-400/15 dark:bg-[#151b31]">
              <Search size={14} className="shrink-0 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索项目与资料"
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400 sm:w-56 sm:flex-none"
              />
              {search && (
                <button onClick={() => setSearch('')} className="text-zinc-400 hover:text-zinc-600" aria-label="清空搜索">
                  <X size={13} />
                </button>
              )}
            </div>
            <button
              onClick={() => setDialogOpen(true)}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Plus size={15} /> 新建项目
            </button>
          </div>
        </header>

        {projects && projects.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-indigo-100 py-16 text-sm text-zinc-500 dark:border-indigo-400/15">
            <FolderKanban size={30} strokeWidth={1.5} className="text-zinc-400" />
            <p>还没有项目，新建一个项目来集中管理 README、计划和进度</p>
            <button
              onClick={() => setDialogOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Plus size={14} /> 新建项目
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-indigo-100 py-16 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
            没有匹配的项目
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((p) => {
              const projectDocs = docsByProject.get(p.id) ?? [];
              const logs = projectDocs.filter((d) => d.kind === 'log').length;
              const notes = projectDocs.filter((d) => d.kind === 'note').length;
              const snippet = statusSnippet(projectDocs);
              return (
                <button
                  key={p.id}
                  onClick={() => openProject(p)}
                  className="flex min-h-40 flex-col rounded-2xl border border-indigo-100 bg-white p-4 text-left transition-all hover:border-indigo-300 hover:shadow-sm dark:border-indigo-400/15 dark:bg-[#151b31]/60 dark:hover:border-indigo-500/50"
                >
                  <div className="flex items-start gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-300">
                      <FolderKanban size={18} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{p.name}</div>
                      <div className="truncate font-mono text-[11px] text-zinc-400">{p.slug}</div>
                    </div>
                  </div>

                  {p.description && (
                    <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-zinc-500">{p.description}</p>
                  )}

                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300">
                    {snippet || '还没有进度记录'}
                  </p>

                  {p.tags.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {p.tags.slice(0, 4).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-zinc-500 dark:bg-white/10 dark:text-zinc-400"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-auto flex items-center gap-3 pt-3 text-[11px] text-zinc-400">
                    <span>{logs} 条进展</span>
                    {notes > 0 && <span>{notes} 份资料</span>}
                    <span className="ml-auto">{formatTime(p.updatedAt)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <ProjectFormModal
        open={dialogOpen}
        project={null}
        onClose={() => setDialogOpen(false)}
        onSaved={(p) => navigate(`/projects/${encodeURIComponent(p.id)}`)}
      />
    </div>
  );
}
