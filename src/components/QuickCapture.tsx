import {
  Bookmark as BookmarkIcon,
  CalendarDays,
  CheckCircle2,
  FileText,
  ListTodo,
  Plus,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatDateLabel, formatDue } from '../lib/date';
import { db, uid } from '../lib/db';
import {
  parseBookmarkCapture,
  parseEventCapture,
  parseNoteCapture,
  parseQuickAdd,
} from '../lib/quickAdd';
import type { Bookmark, CalendarEvent, Note, Priority, Todo } from '../lib/types';
import { useUI } from '../store/ui';
import Modal from './Modal';

type CaptureType = 'todo' | 'note' | 'bookmark' | 'event';

const TYPES: {
  key: CaptureType;
  label: string;
  icon: typeof ListTodo;
  placeholder: string;
}[] = [
  {
    key: 'todo',
    label: '待办',
    icon: ListTodo,
    placeholder: '写周报 @工作 !high 明天（支持多行批量添加）',
  },
  {
    key: 'note',
    label: '笔记',
    icon: FileText,
    placeholder: '第一行为标题，其余为正文，可用 #标签 标记',
  },
  {
    key: 'bookmark',
    label: '书签',
    icon: BookmarkIcon,
    placeholder: '标题 github.com @开发（链接可省略标题）',
  },
  {
    key: 'event',
    label: '日程',
    icon: CalendarDays,
    placeholder: '需求评审 明天 14:30（支持 14:00-15:30 / 14点半）',
  },
];

const priorityText: Record<Exclude<Priority, 'none'>, string> = {
  high: '!high',
  medium: '!medium',
  low: '!low',
};

function isValidHttpUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export default function QuickCapture() {
  const open = useUI((s) => s.quickCaptureOpen);
  const setOpen = useUI((s) => s.setQuickCaptureOpen);
  const [type, setType] = useState<CaptureType>('todo');
  const [text, setText] = useState('');
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setText('');
    setFeedback('');
    setError('');
    const t = window.setTimeout(() => textareaRef.current?.focus(), 30);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setFeedback('');
    setError('');
    textareaRef.current?.focus();
  }, [type, open]);

  const lines = useMemo(
    () =>
      text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean),
    [text],
  );
  const parsedTodos = useMemo(
    () => lines.map((l) => parseQuickAdd(l)).filter((p) => p.title),
    [lines],
  );
  const parsedNote = useMemo(() => parseNoteCapture(text), [text]);
  const parsedBookmark = useMemo(() => parseBookmarkCapture(text), [text]);
  const parsedEvent = useMemo(() => parseEventCapture(text), [text]);

  const hasInput = text.trim() !== '';

  const finish = (message: string) => {
    setText('');
    setError('');
    setFeedback(message);
    setSaving(false);
    textareaRef.current?.focus();
  };

  const submit = async () => {
    if (!hasInput || saving) return;
    setError('');
    setSaving(true);
    const now = Date.now();
    try {
      if (type === 'todo') {
        if (parsedTodos.length === 0) {
          setError('请输入待办内容');
          setSaving(false);
          return;
        }
        const items: Todo[] = parsedTodos.map((p) => {
          const todo: Todo = {
            id: uid(),
            title: p.title,
            done: false,
            priority: p.priority,
            project: p.project,
            createdAt: now,
            updatedAt: now,
          };
          if (p.dueDate) todo.dueDate = p.dueDate;
          return todo;
        });
        await db.todos.bulkAdd(items);
        finish(`已添加 ${items.length} 条待办`);
      } else if (type === 'note') {
        if (!parsedNote.title) {
          setError('请输入笔记标题');
          setSaving(false);
          return;
        }
        const note: Note = {
          id: uid(),
          title: parsedNote.title,
          content: parsedNote.content,
          tags: parsedNote.tags,
          createdAt: now,
          updatedAt: now,
        };
        await db.notes.add(note);
        finish(`已添加笔记「${note.title}」`);
      } else if (type === 'bookmark') {
        if (!parsedBookmark.url) {
          setError('请输入链接，例如 github.com');
          setSaving(false);
          return;
        }
        if (!isValidHttpUrl(parsedBookmark.url)) {
          setError('链接格式无效，请检查后重试');
          setSaving(false);
          return;
        }
        const bookmark: Bookmark = {
          id: uid(),
          title: parsedBookmark.title || hostnameOf(parsedBookmark.url),
          url: parsedBookmark.url,
          category: parsedBookmark.category,
          description: '',
          createdAt: now,
          updatedAt: now,
        };
        await db.bookmarks.add(bookmark);
        finish(`已添加书签「${bookmark.title}」`);
      } else {
        if (!parsedEvent.title) {
          setError('请输入日程标题');
          setSaving(false);
          return;
        }
        const event: CalendarEvent = {
          id: uid(),
          title: parsedEvent.title,
          date: parsedEvent.date,
          description: '',
          color: 'indigo',
          createdAt: now,
          updatedAt: now,
        };
        if (parsedEvent.startTime) event.startTime = parsedEvent.startTime;
        if (parsedEvent.endTime) event.endTime = parsedEvent.endTime;
        await db.events.add(event);
        finish(`已添加日程「${event.title}」`);
      }
    } catch (err) {
      setSaving(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const activeType = TYPES.find((t) => t.key === type) ?? TYPES[0];

  return (
    <Modal open={open} onClose={() => setOpen(false)} title="快速记录">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-indigo-50 p-1 dark:bg-white/10/70">
          {TYPES.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setType(t.key)}
              className={`flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-medium transition-colors ${
                type === t.key
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-[#151b31] dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
              }`}
            >
              <t.icon size={14} className="shrink-0" />
              {t.label}
            </button>
          ))}
        </div>

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setFeedback('');
            setError('');
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            const mod = e.metaKey || e.ctrlKey;
            if (type === 'note') {
              if (mod) {
                e.preventDefault();
                void submit();
              }
              return;
            }
            if (!mod && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          rows={type === 'note' ? 5 : 2}
          placeholder={activeType.placeholder}
          className="w-full resize-none rounded-xl border border-indigo-100 bg-transparent px-3 py-2.5 text-sm leading-relaxed outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500"
        />

        {hasInput && (
          <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2.5 text-xs dark:border-indigo-400/15 dark:bg-[#151b31]/60">
            <div className="mb-1.5 text-[11px] font-medium text-zinc-400">解析预览</div>
            {type === 'todo' && (
              <div className="space-y-1.5">
                {parsedTodos.length === 0 ? (
                  <span className="text-zinc-400">请输入待办内容</span>
                ) : (
                  <>
                    {parsedTodos.slice(0, 4).map((p, i) => (
                      <div key={i} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-zinc-700 dark:text-zinc-200">{p.title}</span>
                        {p.project && (
                          <span className="text-indigo-600 dark:text-indigo-400">@{p.project}</span>
                        )}
                        {p.priority !== 'none' && (
                          <span
                            className={
                              p.priority === 'high'
                                ? 'text-red-500'
                                : p.priority === 'medium'
                                  ? 'text-amber-500'
                                  : 'text-sky-500'
                            }
                          >
                            {priorityText[p.priority]}
                          </span>
                        )}
                        {p.dueDate && (
                          <span className="text-sky-600 dark:text-sky-400">
                            {formatDue(p.dueDate)}
                          </span>
                        )}
                      </div>
                    ))}
                    {parsedTodos.length > 4 && (
                      <div className="text-zinc-400">…共 {parsedTodos.length} 条</div>
                    )}
                  </>
                )}
              </div>
            )}
            {type === 'note' && parsedNote.title && (
              <div className="space-y-1">
                <div className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{parsedNote.title}</div>
                {parsedNote.content && (
                  <div className="line-clamp-2 whitespace-pre-wrap text-zinc-500">{parsedNote.content}</div>
                )}
                {parsedNote.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {parsedNote.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}
            {type === 'bookmark' && (
              <div className="space-y-1">
                {parsedBookmark.url ? (
                  <>
                    <div className="font-medium text-zinc-800 dark:text-zinc-100">{parsedBookmark.title}</div>
                    <div className="truncate text-zinc-500">{parsedBookmark.url}</div>
                    {parsedBookmark.category && (
                      <span className="inline-block rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-indigo-600 dark:bg-indigo-500/10 dark:text-indigo-300">
                        {parsedBookmark.category}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="text-zinc-400">未识别到链接</span>
                )}
              </div>
            )}
            {type === 'event' && parsedEvent.title && (
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-sm font-medium text-zinc-800 dark:text-zinc-100">{parsedEvent.title}</span>
                <span className="text-sky-600 dark:text-sky-400">{formatDateLabel(parsedEvent.date)}</span>
                {parsedEvent.startTime && (
                  <span className="text-indigo-600 dark:text-indigo-400">
                    {parsedEvent.startTime}
                    {parsedEvent.endTime ? `-${parsedEvent.endTime}` : ''}
                  </span>
                )}
              </div>
            )}
          </div>
        )}

        {error && <p className="text-xs text-red-500">{error}</p>}
        {feedback && (
          <p className="flex items-center gap-1.5 text-xs text-sky-600 dark:text-sky-400">
            <CheckCircle2 size={14} className="shrink-0" /> {feedback}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-zinc-400">
            {type === 'note' ? 'Ctrl/⌘ + Enter 保存 · Enter 换行' : 'Enter 保存 · Shift + Enter 换行'}
            <span className="hidden sm:inline"> · Esc 关闭</span>
          </span>
          <button
            type="submit"
            disabled={!hasInput || saving}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Plus size={15} /> 记录
          </button>
        </div>
      </form>
    </Modal>
  );
}
