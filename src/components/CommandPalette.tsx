import { Command } from 'cmdk';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bookmark,
  FilePlus2,
  FileText,
  Keyboard,
  ListPlus,
  ListTodo,
  Moon,
  Plus,
  RefreshCw,
  Settings,
  Sun,
  Terminal,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { db } from '../lib/db';
import { useSyncStore } from '../store/sync';
import { useUI } from '../store/ui';

const itemCls =
  'flex cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-zinc-700 outline-none data-[selected=true]:bg-zinc-100 dark:text-zinc-200 dark:data-[selected=true]:bg-zinc-800';

export default function CommandPalette() {
  const open = useUI((s) => s.paletteOpen);
  const setOpen = useUI((s) => s.setPaletteOpen);
  const theme = useUI((s) => s.theme);
  const toggleTheme = useUI((s) => s.toggleTheme);
  const vimMode = useUI((s) => s.vimMode);
  const setVimMode = useUI((s) => s.setVimMode);
  const setShortcutsOpen = useUI((s) => s.setShortcutsOpen);
  const syncConfigured = useSyncStore((s) => s.configured);
  const navigate = useNavigate();
  const [search, setSearch] = useState('');

  const todos = useLiveQuery(() => db.todos.toArray(), [], []);
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), [], []);
  const bookmarks = useLiveQuery(() => db.bookmarks.toArray(), [], []);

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
      { id: 'nav-notes', label: '前往：笔记', icon: FileText, run: () => navigate('/notes') },
      { id: 'nav-bookmarks', label: '前往：书签导航', icon: Bookmark, run: () => navigate('/bookmarks') },
      { id: 'nav-settings', label: '前往：设置', icon: Settings, run: () => navigate('/settings') },
      { id: 'new-todo', label: '新建待办', icon: ListPlus, run: () => navigate(`/todos?new=${Date.now()}`) },
      { id: 'new-note', label: '新建笔记', icon: FilePlus2, run: () => navigate(`/notes?new=${Date.now()}`) },
      { id: 'new-bookmark', label: '新建书签', icon: Plus, run: () => navigate(`/bookmarks?new=${Date.now()}`) },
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
    [navigate, theme, toggleTheme, vimMode, setVimMode, setShortcutsOpen, syncConfigured],
  );

  const q = search.trim().toLowerCase();
  const filteredCommands = q ? commands.filter((c) => c.label.toLowerCase().includes(q)) : commands;
  const matchTodos = q ? todos.filter((t) => !t.done && t.title.toLowerCase().includes(q)).slice(0, 5) : [];
  const matchNotes = q
    ? notes.filter((n) => `${n.title} ${n.content}`.toLowerCase().includes(q)).slice(0, 5)
    : notes.slice(0, 5);
  const matchBookmarks = q
    ? bookmarks
        .filter((b) => `${b.title} ${b.url} ${b.description}`.toLowerCase().includes(q))
        .slice(0, 5)
    : [];

  if (!open) return null;

  const run = (fn: () => void) => {
    setOpen(false);
    fn();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh] backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-700 dark:bg-zinc-900">
        <Command shouldFilter={false} loop label="命令面板">
          <Command.Input
            autoFocus
            value={search}
            onValueChange={setSearch}
            placeholder="搜索或输入命令…"
            className="w-full border-b border-zinc-200 bg-transparent px-4 py-3 text-sm outline-none placeholder:text-zinc-400 dark:border-zinc-800"
          />
          <Command.List className="max-h-[50vh] overflow-y-auto p-2">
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
          </Command.List>
        </Command>
        <div className="flex items-center gap-3 border-t border-zinc-200 px-4 py-2 text-[11px] text-zinc-400 dark:border-zinc-800">
          <span>↑↓ 选择</span>
          <span>Enter 确认</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </div>
  );
}
