import {
  AlertTriangle,
  Bookmark,
  Bot,
  Brain,
  Calendar,
  Cloud,
  CloudOff,
  Command,
  FileText,
  Flame,
  FolderKanban,
  Keyboard,
  Library,
  ListTodo,
  MoreHorizontal,
  Moon,
  RefreshCw,
  Settings,
  SquarePen,
  Sun,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import Modal from './Modal';
import { cn, formatTime } from '../lib/utils';
import { syncStatusLabel, useSyncStore } from '../store/sync';
import { useUI } from '../store/ui';

function LogoMark({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
    >
      <g transform="rotate(-24 256 256)">
        <ellipse cx="256" cy="256" rx="190" ry="72" fill="none" stroke="currentColor" strokeWidth={34} opacity={0.9} />
      </g>
      <circle cx="256" cy="256" r="72" fill="currentColor" />
      <circle cx="430" cy="168" r="42" fill="currentColor" />
    </svg>
  );
}

const navItems = [
  { to: '/todos', label: '待办', short: '待办', icon: ListTodo },
  { to: '/projects', label: '项目', short: '项目', icon: FolderKanban },
  { to: '/notes', label: '笔记', short: '笔记', icon: FileText },
  { to: '/bookmarks', label: '书签导航', short: '书签', icon: Bookmark },
  { to: '/calendar', label: '日历', short: '日历', icon: Calendar },
  { to: '/toolbox', label: '工具箱', short: '工具', icon: Wrench },
  { to: '/assets', label: '素材库', short: '素材', icon: Library },
  { to: '/memories', label: '记忆中心', short: '记忆', icon: Brain },
  { to: '/agents', label: 'Agents', short: 'Agents', icon: Bot },
  { to: '/ephemeral', label: '临时信息', short: '临时', icon: Flame },
  { to: '/settings', label: '设置', short: '设置', icon: Settings },
];

const MOBILE_PRIMARY_PATHS = new Set(['/todos', '/projects', '/notes', '/calendar']);
const mobilePrimaryItems = navItems.filter((item) => MOBILE_PRIMARY_PATHS.has(item.to));
const mobileMoreItems = navItems.filter((item) => !MOBILE_PRIMARY_PATHS.has(item.to));

const sideBtnCls =
  'flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-white/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100';

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable || el.closest('.cm-editor') !== null;
}

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const theme = useUI((s) => s.theme);
  const toggleTheme = useUI((s) => s.toggleTheme);
  const setPaletteOpen = useUI((s) => s.setPaletteOpen);
  const setShortcutsOpen = useUI((s) => s.setShortcutsOpen);
  const setQuickCaptureOpen = useUI((s) => s.setQuickCaptureOpen);

  useEffect(() => {
    let pendingG: number | null = null;
    const handler = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        const ui = useUI.getState();
        if (e.shiftKey) {
          ui.setPaletteOpen(false);
          ui.setQuickCaptureOpen(!ui.quickCaptureOpen);
        } else {
          ui.setQuickCaptureOpen(false);
          ui.setPaletteOpen(!ui.paletteOpen);
        }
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
          p: '/projects',
          n: '/notes',
          b: '/bookmarks',
          c: '/calendar',
          k: '/toolbox',
          a: '/assets',
          e: '/agents',
          f: '/ephemeral',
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
    <div className="flex h-dvh flex-col bg-[#f6f7fc] text-zinc-900 md:flex-row dark:bg-[#0b0e1a] dark:text-zinc-100">
      <header className="flex min-h-12 shrink-0 items-center justify-between border-b border-indigo-100 bg-[#eef0fa]/90 px-4 pt-[env(safe-area-inset-top)] backdrop-blur md:hidden dark:border-indigo-400/10 dark:bg-[#11162a]/90">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-500 text-white shadow-md shadow-indigo-500/25">
            <LogoMark size={15} />
          </div>
          <span className="text-sm font-semibold">Hubdesk</span>
        </div>
        <div className="flex items-center gap-1">
          <MobileSyncButton />
          <button
            onClick={toggleTheme}
            title={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            className="rounded-xl p-2 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
          <button
            onClick={() => setQuickCaptureOpen(true)}
            title="快速记录"
            aria-label="快速记录"
            className="rounded-xl p-2 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
          >
            <SquarePen size={18} />
          </button>
          <button
            onClick={() => setPaletteOpen(true)}
            title="命令面板"
            aria-label="打开命令面板"
            className="rounded-xl p-2 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100"
          >
            <Command size={18} />
          </button>
        </div>
      </header>

      <aside className="hidden w-14 shrink-0 flex-col border-r border-indigo-100 bg-[#eef0fa] md:flex md:w-56 dark:border-indigo-400/10 dark:bg-[#11162a]">
        <div className="flex h-14 items-center gap-2.5 px-3 md:px-4">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-500 text-white shadow-md shadow-indigo-500/25">
            <LogoMark size={17} />
          </div>
          <div className="hidden min-w-0 md:block">
            <div className="text-sm leading-tight font-semibold">Hubdesk</div>
            <div className="truncate text-[11px] text-zinc-500">个人工作中枢</div>
          </div>
        </div>

        <nav className="mt-2 flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-2 md:px-3">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              title={item.label}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors',
                  'text-zinc-600 hover:bg-white/70 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-100',
                  isActive &&
                    'bg-white text-indigo-700 shadow-sm shadow-indigo-500/10 before:absolute before:top-1/2 before:left-0 before:h-5 before:w-[3px] before:-translate-y-1/2 before:rounded-full before:bg-gradient-to-b before:from-indigo-600 before:to-violet-500 hover:bg-white hover:text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-200 dark:shadow-none dark:hover:bg-indigo-500/15 dark:hover:text-indigo-200',
                )
              }
            >
              <item.icon size={18} className="shrink-0" />
              <span className="hidden md:inline">{item.label}</span>
            </NavLink>
          ))}

          <button
            onClick={() => setPaletteOpen(true)}
            className="mt-4 hidden items-center justify-between rounded-2xl border border-indigo-100 bg-white/70 px-2.5 py-1.5 text-xs text-zinc-500 transition-colors hover:border-indigo-200 hover:text-zinc-700 md:flex dark:border-indigo-400/10 dark:bg-white/5 dark:text-zinc-400 dark:hover:border-indigo-400/25 dark:hover:text-zinc-200"
          >
            <span className="flex items-center gap-1.5">
              <Command size={13} /> 命令面板
            </span>
            <kbd className="rounded bg-indigo-50 px-1 font-mono text-[10px] dark:bg-white/10">⌘K</kbd>
          </button>
          <button
            onClick={() => setQuickCaptureOpen(true)}
            className="mt-1.5 hidden items-center justify-between rounded-2xl border border-indigo-100 bg-white/70 px-2.5 py-1.5 text-xs text-zinc-500 transition-colors hover:border-indigo-200 hover:text-zinc-700 md:flex dark:border-indigo-400/10 dark:bg-white/5 dark:text-zinc-400 dark:hover:border-indigo-400/25 dark:hover:text-zinc-200"
          >
            <span className="flex items-center gap-1.5">
              <SquarePen size={13} /> 快速记录
            </span>
            <kbd className="rounded bg-indigo-50 px-1 font-mono text-[10px] dark:bg-white/10">⇧⌘K</kbd>
          </button>
        </nav>

        <div className="flex flex-col gap-1 border-t border-indigo-100 p-2 md:p-3 dark:border-indigo-400/10">
          <SyncIndicator />
          <button onClick={() => setShortcutsOpen(true)} title="快捷键" className={sideBtnCls}>
            <Keyboard size={18} className="shrink-0" />
            <span className="hidden md:inline">快捷键</span>
          </button>
          <button onClick={toggleTheme} title="切换主题" className={sideBtnCls}>
            {theme === 'dark' ? <Sun size={18} className="shrink-0" /> : <Moon size={18} className="shrink-0" />}
            <span className="hidden md:inline">{theme === 'dark' ? '浅色模式' : '深色模式'}</span>
          </button>
          <a
            href="https://github.com/MercuryForever/hubdesk"
            target="_blank"
            rel="noreferrer"
            title="Hubdesk 原创仓库（Mercury）· Apache-2.0"
            className="hidden px-2.5 pt-1 text-[11px] text-zinc-400 transition-colors hover:text-indigo-600 md:block dark:text-zinc-500 dark:hover:text-indigo-300"
          >
            Hubdesk © Mercury · Apache-2.0
          </a>
        </div>
      </aside>

      <main className="min-h-0 min-w-0 flex-1 overflow-hidden">
        <Outlet />
      </main>

      <nav className="flex shrink-0 items-stretch border-t border-indigo-100 bg-[#eef0fa]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-indigo-400/10 dark:bg-[#11162a]/95">
        {mobilePrimaryItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={item.label}
            className={({ isActive }) =>
              cn(
                'relative flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 py-1.5 text-[10px] font-medium transition-colors',
                isActive
                  ? 'text-indigo-600 after:absolute after:bottom-0.5 after:left-1/2 after:h-1 after:w-1 after:-translate-x-1/2 after:rounded-full after:bg-gradient-to-r after:from-indigo-600 after:to-violet-500 dark:text-indigo-300'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200',
              )
            }
          >
            <item.icon size={19} className="shrink-0" />
            <span className="max-w-full truncate">{item.short}</span>
          </NavLink>
        ))}
        <button
          type="button"
          onClick={() => setMoreOpen(true)}
          title="更多"
          className={cn(
            'flex min-w-0 flex-1 flex-col items-center gap-0.5 px-0.5 py-1.5 text-[10px] font-medium transition-colors',
            mobileMoreItems.some((item) => location.pathname.startsWith(item.to))
              ? 'text-indigo-600 dark:text-indigo-400'
              : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200',
          )}
        >
          <MoreHorizontal size={19} className="shrink-0" />
          <span className="max-w-full truncate">更多</span>
        </button>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="更多">
        <div className="grid grid-cols-2 gap-2">
          {mobileMoreItems.map((item) => {
            const active = location.pathname.startsWith(item.to);
            return (
              <button
                key={item.to}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  navigate(item.to);
                }}
                className={cn(
                  'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-sm font-medium transition-colors',
                  active
                    ? 'border-indigo-200 bg-indigo-50 text-indigo-700 dark:border-indigo-500/40 dark:bg-indigo-500/15 dark:text-indigo-300'
                    : 'border-indigo-100 text-zinc-700 hover:bg-indigo-50 dark:border-indigo-400/25 dark:text-zinc-200 dark:hover:bg-white/5',
                )}
              >
                <item.icon size={17} className="shrink-0" />
                {item.label}
              </button>
            );
          })}
        </div>
      </Modal>
    </div>
  );
}

function useSyncIndicator() {
  const navigate = useNavigate();
  const configured = useSyncStore((s) => s.configured);
  const status = useSyncStore((s) => s.status);
  const lastSyncAt = useSyncStore((s) => s.lastSyncAt);
  const lastError = useSyncStore((s) => s.lastError);
  const syncNow = useSyncStore((s) => s.syncNow);

  const label = configured ? syncStatusLabel(status) : '未配置同步';
  const tone =
    status === 'ok'
      ? 'text-sky-600 dark:text-sky-400'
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

  const onClick = () => {
    if (!configured) {
      navigate('/settings');
      return;
    }
    if (status !== 'syncing') void syncNow();
  };

  return { label, tone, title, Icon, onClick, syncing: status === 'syncing' };
}

function SyncIndicator() {
  const { label, tone, title, Icon, onClick, syncing } = useSyncIndicator();
  return (
    <button onClick={onClick} title={title} className={cn(sideBtnCls, tone)}>
      <Icon size={18} className={cn('shrink-0', syncing && 'animate-spin')} />
      <span className="hidden truncate text-xs md:inline">{label}</span>
    </button>
  );
}

function MobileSyncButton() {
  const { label, tone, title, Icon, onClick, syncing } = useSyncIndicator();
  return (
    <button
      onClick={onClick}
      title={title}
      aria-label={label}
      className={cn('rounded-xl p-2 transition-colors hover:bg-indigo-50 dark:hover:bg-white/5', tone || 'text-zinc-500 dark:text-zinc-400')}
    >
      <Icon size={18} className={cn(syncing && 'animate-spin')} />
    </button>
  );
}
