import { Command } from 'cmdk';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bookmark,
  Bot,
  CalendarDays,
  CalendarPlus,
  FilePlus2,
  FileText,
  FolderKanban,
  FolderPlus,
  Keyboard,
  Library,
  ListPlus,
  ListTodo,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  SquarePen,
  Sun,
  Terminal,
  Wrench,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../lib/db';
import { isMemory } from '../lib/projectBoard';
import { DOC_KIND_META } from '../lib/projects';
import { copyText } from '../lib/utils';
import { useSyncStore } from '../store/sync';
import { useUI } from '../store/ui';

const itemCls =
  'flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm text-zinc-700 outline-none sm:py-2 data-[selected=true]:bg-indigo-50 dark:text-zinc-200 dark:data-[selected=true]:bg-zinc-800';

export default function CommandPalette() {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPaletteOpen);
  const theme = useUI((s) => s.theme);
  const toggleTheme = useUI((s) => s.toggleTheme);
  const vimMode = useUI((s) => s.vimMode);
  const setVimMode = useUI((s) => s.setVimMode);
  const setShortcutsOpen = useUI((s) => s.setShortcutsOpen);
  const setQuickCaptureOpen = useUI((s) => s.setQuickCaptureOpen);
  const syncConfigured = useSyncStore((s) => s.configured);
  const navigate = useNavigate();
  const [search, setSearch] = useState('');

  const todos = useLiveQuery(() => db.todos.toArray(), [], []);
  const projects = useLiveQuery(() => db.projects.orderBy('updatedAt').reverse().filter((p) => !isMemory(p.slug)).toArray(), [], []);
  const projectDocs = useLiveQuery(async () => {
    if (!open || !search.trim()) return [];
    const docs = await db.projectDocs.where('projectId').anyOf(projects.map((p) => p.id)).sortBy('updatedAt');
    return docs.reverse();
  }, [open, !!search.trim(), projects], []);
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), [], []);
  const bookmarks = useLiveQuery(() => db.bookmarks.toArray(), [], []);
  const events = useLiveQuery(() => db.events.toArray(), [], []);
  const assets = useLiveQuery(() => db.assets.orderBy('updatedAt').reverse().toArray(), [], []);

  useEffect(() => {
    if (open) setSearch('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, setOpen]);

  const commands = useMemo(
    () => [
      { id: 'nav-todos', label: '前往：待办', icon: ListTodo, run: () => navigate('/todos') },
      { id: 'nav-memories', label: '前往：记忆中心', icon: FolderKanban, run: () => navigate('/memories') },
      { id: 'nav-projects', label: '前往：项目', icon: FolderKanban, run: () => navigate('/projects') },
      { id: 'nav-notes', label: '前往：笔记', icon: FileText, run: () => navigate('/notes') },
      { id: 'nav-bookmarks', label: '前往：书签导航', icon: Bookmark, run: () => navigate('/bookmarks') },
      { id: 'nav-calendar', label: '前往：日历', icon: CalendarDays, run: () => navigate('/calendar') },
      { id: 'nav-toolbox', label: '前往：工具箱', icon: Wrench, run: () => navigate('/toolbox') },
      { id: 'nav-assets', label: '前往：素材库', icon: Library, run: () => navigate('/assets') },
      { id: 'nav-agents', label: '前往：Agents', icon: Bot, run: () => navigate('/agents') },
      { id: 'nav-settings', label: '前往：设置', icon: Settings, run: () => navigate('/settings') },
      { id: 'quick-capture', label: '快速记录（待办 / 笔记 / 书签 / 日程）', icon: SquarePen, run: () => setQuickCaptureOpen(true) },
      { id: 'new-todo', label: '新建待办', icon: ListPlus, run: () => navigate(`/todos?new=${Date.now()}`) },
      { id: 'new-project', label: '新建项目', icon: FolderPlus, run: () => navigate(`/projects?new=${Date.now()}`) },
      { id: 'new-note', label: '新建笔记', icon: FilePlus2, run: () => navigate(`/notes?new=${Date.now()}`) },
      { id: 'new-bookmark', label: '新建书签', icon: Plus, run: () => navigate(`/bookmarks?new=${Date.now()}`) },
      { id: 'new-event', label: '新建日程', icon: CalendarPlus, run: () => navigate(`/calendar?new=${Date.now()}`) },
      { id: 'new-asset', label: '新建素材', icon: Plus, run: () => navigate(`/assets?new=${Date.now()}`) },
      {
        id: 'toggle-theme',
        label: theme === 'dark' ? '切换到浅色模式' : '切换到深色模式',
        icon: theme === 'dark' ? Sun : Moon,
        run: toggleTheme,
      },
      {
        id: 'toggle-vim',
        label: vimMode ? '关闭 Vim 键位' : '开启 Vim 键位',
        icon: Terminal,
        run: () => setVimMode(!vimMode),
      },
      { id: 'shortcuts', label: '查看快捷键', icon: Keyboard, run: () => setShortcutsOpen(true) },
      ...(syncConfigured
        ? [
            {
              id: 'sync-now',
              label: '立即同步',
              icon: RefreshCw,
              run: () => {
                void useSyncStore.getState().syncNow();
              },
            },
          ]
        : []),
    ],
    [navigate, theme, toggleTheme, vimMode, setVimMode, setShortcutsOpen, setQuickCaptureOpen, syncConfigured],
  );

  const q = search.trim().toLowerCase();
  const filteredCommands = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
  const projectById = new Map(projects.map((p) => [p.id, p]));
  const matchProjects = q
    ? projects
        .filter((p) => `${p.name} ${p.slug} ${p.description} ${p.tags.join(' ')}`.toLowerCase().includes(q))
        .slice(0, 5)
    : projects.slice(0, 5);
  const matchProjectDocs = q
    ? projectDocs
        .filter((d) => {
          const project = projectById.get(d.projectId);
          if (!project) return false;
          return `${project.name} ${project.slug} ${DOC_KIND_META[d.kind].label} ${d.title} ${d.content} ${d.tags.join(' ')}`
            .toLowerCase()
            .includes(q);
        })
        .slice(0, 5)
    : [];
  const matchTodos = q ? todos.filter((t) => !t.done && t.title.toLowerCase().includes(q)).slice(0, 5) : [];
  const matchNotes = q
    ? notes.filter((n) => `${n.title} ${n.content}`.toLowerCase().includes(q)).slice(0, 5)
    : notes.slice(0, 5);
  const matchBookmarks = q
    ? bookmarks
        .filter((b) => `${b.title} ${b.url} ${b.description}`.toLowerCase().includes(q))
        .slice(0, 5)
    : [];
  const matchEvents = q
    ? events
        .filter((e) => `${e.title} ${e.description} ${e.date}`.toLowerCase().includes(q))
        .slice(0, 5)
    : [];
  const matchAssets = q
    ? assets
        .filter((a) => `${a.title} ${a.content} ${a.language} ${a.tags.join(' ')}`.toLowerCase().includes(q))
        .slice(0, 5)
    : [];

  if (!open) return null;

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-3 pt-[8vh] backdrop-blur-sm sm:p-4 sm:pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-indigo-100 bg-white shadow-2xl dark:border-indigo-400/25 dark:bg-[#151b31]">
        <Command shouldFilter={false} loop label="命令面板">
          <Command.Input
            autoFocus
            value={search}
            onValueChange={setSearch}
            placeholder="搜索或输入命令…"
            className="w-full border-b border-indigo-100 bg-transparent px-4 py-3 text-sm outline-none placeholder:text-zinc-400 dark:border-indigo-400/15"
          />
          <Command.List className="max-h-[55dvh] overflow-y-auto p-2 sm:max-h-[50vh]">
            <Command.Empty className="py-8 text-center text-sm text-zinc-500">没有匹配结果</Command.Empty>

            {filteredCommands.length > 0 && (
              <Command.Group heading="命令">
                {filteredCommands.map((c) => (
                  <Command.Item key={c.id} value={c.id} onSelect={() => run(c.run)} className={itemCls}>
                    <c.icon size={15} className="shrink-0 text-zinc-500" />
                    {c.label}
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {matchProjects.length > 0 && (
              <Command.Group heading={q ? '项目' : '最近项目'}>
                {matchProjects.map((p) => (
                  <Command.Item
                    key={p.id}
                    value={`project-${p.id}`}
                    onSelect={() => run(() => navigate(`/projects/${encodeURIComponent(p.id)}?tab=board`))}
                    className={itemCls}
                  >
                    <FolderKanban size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate">{p.name}</span>
                    <span className="ml-auto shrink-0 font-mono text-[11px] text-zinc-400">{p.slug}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {matchProjectDocs.length > 0 && (
              <Command.Group heading="项目资料">
                {matchProjectDocs.map((d) => {
                  const project = projectById.get(d.projectId);
                  const tab = d.kind === 'readme' ? '' : `?tab=${d.kind === 'note' ? 'note' : d.kind}`;
                  return (
                    <Command.Item
                      key={d.id}
                      value={`project-doc-${d.id}`}
                      onSelect={() =>
                        run(() => navigate(`/projects/${encodeURIComponent(d.projectId)}${tab}`))
                      }
                      className={itemCls}
                    >
                      <FileText size={15} className="shrink-0 text-zinc-500" />
                      <span className="truncate">
                        {project?.name ?? '项目'} · {DOC_KIND_META[d.kind].label}
                        {d.title && d.kind !== 'readme' && d.kind !== 'plan' && d.kind !== 'status' ? ` · ${d.title}` : ''}
                      </span>
                    </Command.Item>
                  );
                })}
              </Command.Group>
            )}

            {matchNotes.length > 0 && (
              <Command.Group heading={q ? '笔记' : '最近笔记'}>
                {matchNotes.map((n) => (
                  <Command.Item
                    key={n.id}
                    value={`note-${n.id}`}
                    onSelect={() => run(() => navigate(`/notes?id=${n.id}`))}
                    className={itemCls}
                  >
                    <FileText size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate">{n.title || '未命名笔记'}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {matchTodos.length > 0 && (
              <Command.Group heading="待办">
                {matchTodos.map((t) => (
                  <Command.Item
                    key={t.id}
                    value={`todo-${t.id}`}
                    onSelect={() => run(() => navigate(`/todos?id=${t.id}`))}
                    className={itemCls}
                  >
                    <ListTodo size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate">{t.title}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {matchBookmarks.length > 0 && (
              <Command.Group heading="书签">
                {matchBookmarks.map((b) => (
                  <Command.Item
                    key={b.id}
                    value={`bookmark-${b.id}`}
                    onSelect={() => run(() => window.open(b.url, '_blank', 'noopener'))}
                    className={itemCls}
                  >
                    <Bookmark size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate">{b.title}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {matchEvents.length > 0 && (
              <Command.Group heading="日程">
                {matchEvents.map((e) => (
                  <Command.Item
                    key={e.id}
                    value={`event-${e.id}`}
                    onSelect={() => run(() => navigate(`/calendar?date=${e.date}`))}
                    className={itemCls}
                  >
                    <CalendarDays size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate">{e.title}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-zinc-400">{e.date}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            {matchAssets.length > 0 && (
              <Command.Group heading="素材">
                {matchAssets.map((a) => (
                  <Command.Item
                    key={a.id}
                    value={`asset-${a.id}`}
                    onSelect={() => run(() => void copyText(a.content))}
                    className={itemCls}
                  >
                    <Library size={15} className="shrink-0 text-zinc-500" />
                    <span className="truncate">{a.title}</span>
                    <span className="ml-auto shrink-0 text-[11px] text-zinc-400">复制</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}
          </Command.List>
        </Command>
        <div className="hidden items-center gap-3 border-t border-indigo-100 px-4 py-2 text-[11px] text-zinc-400 sm:flex dark:border-indigo-400/15">
          <span>↑↓ 选择</span>
          <span>Enter 确认</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
}
