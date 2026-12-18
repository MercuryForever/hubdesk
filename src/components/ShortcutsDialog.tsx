import { useUI } from '../store/ui';
import Modal from './Modal';

const shortcuts: { keys: string[]; desc: string }[] = [
  { keys: ['Ctrl/⌘', 'K'], desc: '打开 / 关闭命令面板' },
  { keys: ['Ctrl/⌘', 'Shift', 'K'], desc: '打开 / 关闭快速记录（待办 / 笔记 / 书签 / 日程）' },
  { keys: ['G', 'T'], desc: '前往待办' },
  { keys: ['G', 'P'], desc: '前往项目' },
  { keys: ['G', 'N'], desc: '前往笔记' },
  { keys: ['G', 'B'], desc: '前往书签导航' },
  { keys: ['G', 'C'], desc: '前往日历' },
  { keys: ['G', 'K'], desc: '前往工具箱' },
  { keys: ['G', 'A'], desc: '前往素材库' },
  { keys: ['G', 'E'], desc: '前往 Agents' },
  { keys: ['G', 'S'], desc: '前往设置' },
  { keys: ['Enter'], desc: '在待办输入框快速创建' },
  { keys: ['Esc'], desc: '关闭弹窗 / 命令面板' },
];

export default function ShortcutsDialog() {
  const open = useUI((s) => s.shortcutsOpen);
  const setOpen = useUI((s) => s.setShortcutsOpen);

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="快捷键">
      <ul className="space-y-2.5">
        {shortcuts.map((s) => (
          <li key={s.desc} className="flex items-center justify-between gap-4 text-sm">
            <span className="text-zinc-600 dark:text-zinc-300">{s.desc}</span>
            <span className="flex items-center gap-1.5">
              {s.keys.map((k, i) => (
                <span key={i} className="flex items-center gap-1.5">
                  {i > 0 && <span className="text-xs text-zinc-400">然后</span>}
                  <kbd className="rounded-md border border-zinc-300 bg-indigo-50 px-1.5 py-0.5 font-mono text-xs dark:border-indigo-400/25 dark:bg-white/10">
                    {k}
                  </kbd>
                </span>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
