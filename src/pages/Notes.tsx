import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, FileText, Hash, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import MarkdownEditor from '../components/MarkdownEditor';
import { db, deleteNote, uid } from '../lib/db';
import { renderMarkdown } from '../lib/markdown';
import type { Note } from '../lib/types';
import { cn, formatTime } from '../lib/utils';
import { useUI } from '../store/ui';

export default function NotesPage() {
  const notes = useLiveQuery(() => db.notes.orderBy('updatedAt').reverse().toArray(), []);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const selectedId = params.get('id');
  const newParam = params.get('new');
  const creating = useRef(false);

  const createNote = async () => {
    const now = Date.now();
    const id = uid();
    await db.notes.add({ id, title: '', content: '', tags: [], createdAt: now, updatedAt: now });
    navigate(`/notes?id=${id}`, { replace: true });
  };

  useEffect(() => {
    if (!newParam) {
      creating.current = false;
      return;
    }
    if (creating.current) return;
    creating.current = true;
    void createNote();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newParam]);

  const filtered = useMemo(() => {
    if (!notes) return [];
    const q = search.trim().toLowerCase();
    if (!q) return notes;
    return notes.filter((n) => `${n.title} ${n.content} ${n.tags.join(' ')}`.toLowerCase().includes(q));
  }, [notes, search]);

  const selected = notes?.find((n) => n.id === selectedId) ?? notes?.[0];
  const hasSelected = Boolean(selectedId && notes?.some((n) => n.id === selectedId));

  return (
    <div className="flex h-full">
      <aside
        className={cn(
          'flex w-full shrink-0 flex-col border-r border-zinc-200 bg-zinc-50/60 md:flex md:w-72 dark:border-zinc-800 dark:bg-zinc-900/30',
          hasSelected && 'max-md:hidden',
        )}
      >
        <div className="space-y-3 border-b border-zinc-200 p-3 dark:border-zinc-800">
          <div className="flex items-center justify-between">
            <h1 className="px-1 text-sm font-semibold">
              笔记 <span className="ml-1 text-xs font-normal text-zinc-400">{notes?.length ?? 0}</span>
            </h1>
            <button
              onClick={() => void createNote()}
              className="flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Plus size={14} /> 新建
            </button>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 dark:border-zinc-700 dark:bg-zinc-900">
            <Search size={14} className="shrink-0 text-zinc-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜索标题、内容、标签"
              className="h-8 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-zinc-400"
            />
            {search && (
              <button onClick={() => setSearch('')} className="text-zinc-400 hover:text-zinc-600" aria-label="清空搜索">
                <X size={13} />
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {notes && notes.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-zinc-500">还没有笔记，点击「新建」开始写作</p>
          ) : filtered.length === 0 ? (
            <p className="px-2 py-8 text-center text-xs text-zinc-500">没有匹配的笔记</p>
          ) : (
            <ul className="space-y-0.5">
              {filtered.map((n) => (
                <li key={n.id}>
                  <button
                    onClick={() => navigate(`/notes?id=${n.id}`)}
                    className={cn(
                      'w-full rounded-lg px-2.5 py-2 text-left transition-colors',
                      selected?.id === n.id
                        ? 'bg-indigo-50 dark:bg-indigo-500/15'
                        : 'hover:bg-zinc-200/50 dark:hover:bg-zinc-800/60',
                    )}
                  >
                    <div
                      className={cn(
                        'truncate text-sm font-medium',
                        selected?.id === n.id ? 'text-indigo-700 dark:text-indigo-300' : 'text-zinc-800 dark:text-zinc-200',
                      )}
                    >
                      {n.title || '未命名笔记'}
                    </div>
                    <div className="mt-0.5 truncate text-xs text-zinc-500">
                      {n.content.replace(/[#>*`\-[\]]/g, '').replace(/\s+/g, ' ').trim() || '空白笔记'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">{formatTime(n.updatedAt)}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <section className={cn('min-w-0 flex-1 md:flex', !hasSelected && 'max-md:hidden')}>
        {selected ? (
          <NoteEditor key={selected.id} note={selected} />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-zinc-400">
            <FileText size={32} strokeWidth={1.5} />
            <p className="text-sm">选择一篇笔记，或新建一篇</p>
          </div>
        )}
      </section>
    </div>
  );
}

function NoteEditor({ note }: { note: Note }) {
  const [title, setTitle] = useState(note.title);
  const [tagsInput, setTagsInput] = useState(note.tags.join(', '));
  const [content, setContent] = useState(note.content);
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('edit');
  const dark = useUI((s) => s.theme) === 'dark';
  const vimMode = useUI((s) => s.vimMode);
  const setVimMode = useUI((s) => s.setVimMode);
  const navigate = useNavigate();

  const pending = useRef<Partial<Note>>({});
  const timer = useRef<number | undefined>(undefined);

  const schedule = (patch: Partial<Note>) => {
    pending.current = { ...pending.current, ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const patchToSave = pending.current;
      pending.current = {};
      void db.notes.update(note.id, { ...patchToSave, updatedAt: Date.now() });
    }, 400);
  };

  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (Object.keys(pending.current).length > 0) {
        const patchToSave = pending.current;
        pending.current = {};
        void db.notes.update(note.id, { ...patchToSave, updatedAt: Date.now() });
      }
    },
    [note.id],
  );

  const html = useMemo(() => renderMarkdown(content), [content]);

  const remove = async () => {
    window.clearTimeout(timer.current);
    pending.current = {};
    await deleteNote(note.id);
    navigate('/notes', { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-zinc-200 px-3 py-3 sm:px-4 md:px-6 dark:border-zinc-800">
        <button
          onClick={() => navigate('/notes')}
          title="返回列表"
          aria-label="返回笔记列表"
          className="-ml-0.5 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-800 md:hidden dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
        >
          <ArrowLeft size={18} />
        </button>
        <input
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            schedule({ title: e.target.value });
          }}
          placeholder="未命名笔记"
          className="min-w-[8rem] flex-1 bg-transparent text-lg font-semibold outline-none placeholder:text-zinc-400"
        />
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setVimMode(!vimMode)}
            title="切换 Vim 键位"
            className={cn(
              'rounded-md border px-2 py-1 font-mono text-[11px] transition-colors',
              vimMode
                ? 'border-indigo-300 bg-indigo-50 text-indigo-700 dark:border-indigo-500/50 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'border-zinc-200 text-zinc-500 hover:text-zinc-700 dark:border-zinc-700 dark:hover:text-zinc-200',
            )}
          >
            VIM
          </button>
          <div className="flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5 dark:bg-zinc-800">
            {(['edit', 'split', 'preview'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setMode(m)}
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
          <button
            onClick={() => void remove()}
            title="删除笔记"
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2 text-xs text-zinc-500 sm:px-4 md:px-6 dark:border-zinc-800">
        <Hash size={13} className="shrink-0 text-zinc-400" />
        <input
          value={tagsInput}
          onChange={(e) => {
            setTagsInput(e.target.value);
            schedule({
              tags: e.target.value
                .split(/[,，]/)
                .map((t) => t.trim().replace(/^#/, ''))
                .filter(Boolean),
            });
          }}
          placeholder="添加标签，用逗号分隔"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-400"
        />
        <span className="shrink-0 text-[11px] text-zinc-400">{content.length} 字符</span>
      </div>

      <div className="min-h-0 flex-1">
        {mode === 'edit' && <MarkdownEditor value={content} onChange={onContentChange(setContent, schedule)} dark={dark} vimMode={vimMode} />}
        {mode === 'split' && (
          <div className="flex h-full flex-col md:grid md:grid-cols-2">
            <div className="min-h-0 flex-1 border-b border-zinc-200 dark:border-zinc-800 md:border-r md:border-b-0">
              <MarkdownEditor value={content} onChange={onContentChange(setContent, schedule)} dark={dark} vimMode={vimMode} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              <div
                className="prose prose-sm prose-zinc max-w-none dark:prose-invert"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </div>
          </div>
        )}
        {mode === 'preview' && (
          <div className="h-full overflow-y-auto px-4 py-4 sm:px-6 sm:py-5 md:px-10">
            <div
              className="prose prose-zinc max-w-none dark:prose-invert"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function onContentChange(
  setContent: (v: string) => void,
  schedule: (patch: Partial<Note>) => void,
): (value: string) => void {
  return (value: string) => {
    setContent(value);
    schedule({ content: value });
  };
}
