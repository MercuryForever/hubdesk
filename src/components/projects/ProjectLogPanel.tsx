import { Plus, Send, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { deleteProjectDoc } from '../../lib/db';
import { renderMarkdown } from '../../lib/markdown';
import { addProjectLog } from '../../lib/projects';
import type { ProjectDoc } from '../../lib/types';
import { formatTime } from '../../lib/utils';

interface Props {
  projectId: string;
  logs: ProjectDoc[];
}

export default function ProjectLogPanel({ projectId, logs }: Props) {
  const [content, setContent] = useState('');
  const [source, setSource] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const sorted = useMemo(() => [...logs].sort((a, b) => b.createdAt - a.createdAt), [logs]);

  const submit = async () => {
    if (!content.trim()) {
      setError('请填写进展内容');
      return;
    }
    setAdding(true);
    setError('');
    try {
      await addProjectLog(projectId, content, source);
      setContent('');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setAdding(false);
    }
  };

  const remove = async (id: string) => {
    await deleteProjectDoc(id);
    setConfirmDeleteId(null);
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-3xl space-y-4 px-3 py-4 sm:px-5 md:px-8">
        <section className="rounded-2xl border border-indigo-100 bg-white p-3 sm:p-4 dark:border-indigo-400/15 dark:bg-[#151b31]/60">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <Plus size={15} className="text-indigo-500" />
            添加进展
          </div>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={3}
            placeholder="记录阶段性进展、结论或下一步，例如：完成登录模块，待补充异常提示"
            className="w-full resize-y rounded-xl border border-indigo-100 bg-transparent px-3 py-2 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="来源（可选，如 claude-code / 人工）"
              className="h-8 min-w-0 flex-1 rounded-xl border border-indigo-100 bg-transparent px-2.5 text-xs outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500"
            />
            <button
              type="button"
              onClick={() => void submit()}
              disabled={adding}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 text-xs font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Send size={13} /> {adding ? '添加中…' : '添加进展'}
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-red-600 dark:text-red-400">{error}</p>}
          <p className="mt-2 text-[11px] text-zinc-400">
            每条进展独立保存、只追加不覆盖，适合多个 agent 通过 <code className="font-mono">workdesk log</code> 写入。
          </p>
        </section>

        {sorted.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-indigo-100 py-12 text-center text-sm text-zinc-500 dark:border-indigo-400/15">
            还没有进展记录
          </div>
        ) : (
          <ol className="space-y-3">
            {sorted.map((item) => (
              <LogEntry
                key={item.id}
                item={item}
                confirming={confirmDeleteId === item.id}
                onAskDelete={() => setConfirmDeleteId(item.id)}
                onCancelDelete={() => setConfirmDeleteId(null)}
                onDelete={() => void remove(item.id)}
              />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}

function LogEntry({
  item,
  confirming,
  onAskDelete,
  onCancelDelete,
  onDelete,
}: {
  item: ProjectDoc;
  confirming: boolean;
  onAskDelete: () => void;
  onCancelDelete: () => void;
  onDelete: () => void;
}) {
  const html = useMemo(() => renderMarkdown(item.content), [item.content]);
  return (
    <li className="rounded-2xl border border-indigo-100 bg-white p-3.5 sm:p-4 dark:border-indigo-400/15 dark:bg-[#151b31]/60">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
        <span className="font-medium text-zinc-700 dark:text-zinc-200">{formatTime(item.createdAt)}</span>
        {item.source && (
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
            {item.source}
          </span>
        )}
        <span className="flex-1" />
        {confirming ? (
          <span className="flex items-center gap-1">
            <button
              type="button"
              onClick={onDelete}
              className="rounded-md bg-red-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-red-500"
            >
              确认删除
            </button>
            <button
              type="button"
              onClick={onCancelDelete}
              className="rounded-md px-2 py-1 text-[11px] font-medium text-zinc-500 hover:bg-indigo-50 dark:hover:bg-white/5"
            >
              取消
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={onAskDelete}
            title="删除进展"
            className="rounded-md p-1 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          >
            <Trash2 size={14} />
          </button>
        )}
      </div>
      <div
        className="prose prose-sm prose-zinc mt-2 max-w-none break-words dark:prose-invert"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </li>
  );
}
