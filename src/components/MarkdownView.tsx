import { useMemo } from 'react';
import MarkdownEditor from './MarkdownEditor';
import { renderMarkdown } from '../lib/markdown';
import { cn } from '../lib/utils';
import { useUI } from '../store/ui';

export type MarkdownMode = 'edit' | 'split' | 'preview';

export function MarkdownModeSwitch({
  mode,
  onChange,
}: {
  mode: MarkdownMode;
  onChange: (mode: MarkdownMode) => void;
}) {
  return (
    <div className="flex items-center gap-0.5 rounded-xl bg-indigo-50 p-0.5 dark:bg-white/10">
      {(['edit', 'split', 'preview'] as const).map((m) => (
        <button
          key={m}
          type="button"
          onClick={() => onChange(m)}
          className={cn(
            'rounded-md px-2 py-1 text-xs font-medium transition-colors',
            mode === m
              ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200',
          )}
        >
          {m === 'edit' ? '编辑' : m === 'split' ? '分栏' : '预览'}
        </button>
      ))}
    </div>
  );
}

export function VimToggle() {
  const vimMode = useUI((s) => s.vimMode);
  const setVimMode = useUI((s) => s.setVimMode);
  return (
    <button
      type="button"
      onClick={() => setVimMode(!vimMode)}
      title="切换 Vim 键位"
      className={cn(
        'rounded-md border px-2 py-1 font-mono text-[11px] transition-colors',
        vimMode
          ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-300'
          : 'border-indigo-100 text-zinc-500 hover:text-zinc-700 dark:border-indigo-400/25 dark:hover:text-zinc-200',
      )}
    >
      VIM
    </button>
  );
}

interface MarkdownViewProps {
  value: string;
  onChange: (value: string) => void;
  mode: MarkdownMode;
}

export default function MarkdownView({ value, onChange, mode }: MarkdownViewProps) {
  const dark = useUI((s) => s.theme) === 'dark';
  const vimMode = useUI((s) => s.vimMode);
  const html = useMemo(() => renderMarkdown(value), [value]);

  if (mode === 'edit') {
    return <MarkdownEditor value={value} onChange={onChange} dark={dark} vimMode={vimMode} />;
  }

  if (mode === 'split') {
    return (
      <div className="flex h-full flex-col md:grid md:grid-cols-2">
        <div className="min-h-0 flex-1 border-b border-indigo-100 dark:border-indigo-400/15 md:border-r md:border-b-0">
          <MarkdownEditor value={value} onChange={onChange} dark={dark} vimMode={vimMode} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div
            className="prose prose-sm prose-zinc max-w-none dark:prose-invert"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 md:px-10">
      <div className="prose prose-zinc max-w-none dark:prose-invert" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
