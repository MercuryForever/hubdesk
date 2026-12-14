import {
  AlertTriangle,
  Bookmark,
  Calendar,
  Cloud,
  CloudOff,
  Command,
  FileText,
  Keyboard,
  Library,
  ListTodo,
  Moon,
  RefreshCw,
  Settings,
  Sun,
  Wrench,
} from 'lucide-react';
import { useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { cn, formatTime } from '../lib/utils';
import { syncStatusLabel, useSyncStore } from '../store/sync';
import { useUI } from '../store/ui';

const navItems = [
  { to: '/todos', label: '待办', icon: ListTodo },
  { to: '/notes', label: '笔记', icon: FileText },
  { to: '/bookmarks', label: '书签导航', icon: Bookmark },
  { to: '/calendar', label: '日历', icon: Calendar },
  { to: '/toolbox', label: '工具箱', icon: Wrench },
  { to: '/assets', label: '素材库', icon: Library },
  { to: '/settings', label: '设置', icon: Settings },
];

const sideBtnCls =
  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100';

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || el.closest('.cm-editor') !== null;
}

export default function Layout() {
  const navigate = useNavigate();
  const theme = useUI((s) => s.theme);
  const toggleTheme = useUI((s) => s.toggleTheme);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);
  const setShortcutsOpen = useUI((s) => s.setShortcutsOpen);

  useEffect(() => {
    let pendingG: number | null = null;
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const ui = useUI.getState();
        ui.setPaletteOpen(!ui.paletteOpen);
        return;
      }
      if (isEditable(e.target) || mod || e.altKey) return;
      if (e.key === 'g') {
        pendingG = Date.now();
        return;
      }
      if (pendingG !== null && Date.now() - pendingG < 1200) {
        const map: Record<string, string> = {
          t: '/todos',
          n: '/notes',
          b: '/bookmarks',
          c: '/calendar',
          k: '/toolbox',
          a: '/assets',
          s: '/settings',
        };
        const dest = map[e.key.toLowerCase()];
        pendingG = null;
        if (dest) {
          e.preventDefault();
          navigate(dest);
        }
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [navigate]);

  return (
    <div className="flex h-dvh bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
      <aside className="flex w-14 shrink-0 flex-col border-r border-zinc-200 bg-zinc-50/80 dark:border-zinc-800 dark:bg-zinc-900/40 md:w-56">
        <div className="flex h-14 items-center gap-2.5 px-3 md:px-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white shadow-sm">
            W
          </div>
          <div className="hidden min-w-0 md:block">
            <div className="text-sm leading-tight font-semibold">WorkDesk</div>
            <div className="truncate text-[11px] text-zinc-500">个人工作台</div>
          </div>
        </div>

        <nav className="mt-2 flex flex-1 flex-col gap-1 px-2 md:px-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              title={item.label}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-colors',
                  'text-zinc-600 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800/60 dark:hover:text-zinc-100',
                  isActive &&
                    'bg-indigo-50 text-indigo-700 hover:bg-indigo-50 hover:text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/15 dark:hover:text-indigo-300',
                )
              }
            >
              <item.icon size={18} className="shrink-0" />
              <span className="hidden md:inline">{item.label}</span>
            </NavLink>
          ))}

          <button
            onClick={() => setPaletteOpen(true)}
            className="mt-4 hidden items-center justify-between rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs text-zinc-500 transition-colors hover:border-zinc-300 hover:text-zinc-700 md:flex dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:text-zinc-200"
          >
            <span className="flex items-center gap-1.5">
              <Command size={13} /> 命令面板
            </span>
            <kbd className="rounded bg-zinc-100 px-1 font-mono text-[10px] dark:bg-zinc-800">⌘K</kbd>
          </button>
        </nav>

        <div className="flex flex-col gap-1 border-t border-zinc-200 p-2 md:p-3 dark:border-zinc-800">
          <SyncIndicator />
          <button onClick={() => setShortcutsOpen(true)} title="快捷键" className={sideBtnCls}>
            <Keyboard size={18} className="shrink-0" />
            <span className="hidden md:inline">快捷键</span>
          </button>
          <button onClick={toggleTheme} title="切换主题" className={sideBtnCls}>
            {theme === 'dark' ? <Sun size={18} className="shrink-0" /> : <Moon size={18} className="shrink-0" />}
            <span className="hidden md:inline">{theme === 'dark' ? '浅色模式' : '深色模式'}</span>
          </button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-hidden">
        <Outlet />
      </main>
    </div>
  );
}

function SyncIndicator() {
  const navigate = useNavigate();
  const configured = useSyncStore((s) => s.configured);
  const status = useSyncStore((s) => s.status);
  const lastSyncAt = useSyncStore((s) => s.lastSyncAt);
  const lastError = useSyncStore((s) => s.lastError);
  const syncNow = useSyncStore((s) => s.syncNow);

  const label = configured ? syncStatusLabel(status) : '未配置同步';
  const tone =
    status === 'ok'
      ? 'text-emerald-600 dark:text-emerald-400'
      : status === 'syncing'
        ? 'text-indigo-600 dark:text-indigo-400'
        : status === 'error'
          ? 'text-red-600 dark:text-red-400'
          : status === 'offline'
            ? 'text-amber-600 dark:text-amber-400'
            : '';

  const title = !configured
    ? '点击前往设置同步'
    : status === 'error'
      ? `同步失败：${lastError ?? '未知错误'}（点击重试）`
      : status === 'offline'
        ? '当前离线，联网后会自动同步'
        : lastSyncAt
          ? `上次同步：${formatTime(lastSyncAt)}（点击立即同步）`
          : '点击立即同步';

  const Icon =
    status === 'syncing' ? RefreshCw : status === 'ok' ? Cloud : status === 'error' ? AlertTriangle : CloudOff;

  return (
    <button
      onClick={() => {
        if (!configured) {
          navigate('/settings');
          return;
        }
        if (status !== 'syncing') void syncNow();
      }}
      title={title}
      className={cn(sideBtnCls, tone)}
    >
      <Icon size={18} className={cn('shrink-0', status === 'syncing' && 'animate-spin')} />
      <span className="hidden truncate text-xs md:inline">{label}</span>
    </button>
  );
}
