import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowLeft, FileText, Hash, Plus, Search, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { MarkdownModeSwitch, VimToggle, type MarkdownMode } from '../components/MarkdownView';
import MarkdownView from '../components/MarkdownView';
import { db, deleteNote, uid } from '../lib/db';
import type { Note } from '../lib/types';
import { cn, formatTime } from '../lib/utils';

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
          'flex w-full shrink-0 flex-col border-r border-indigo-100 bg-indigo-50/60 md:flex md:w-72 dark:border-indigo-400/15 dark:bg-[#151b31]/30',
          hasSelected && 'max-md:hidden',
        )}
      >
        <div className="space-y-3 border-b border-indigo-100 p-3 dark:border-indigo-400/15">
          <div className="flex items-center justify-between">
            <h1 className="px-1 text-sm font-semibold">
              笔记 <span className="ml-1 text-xs font-normal text-zinc-400">{notes?.length ?? 0}</span>
            </h1>
            <button
              onClick={() => void createNote()}
              className="flex items-center gap-1 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-2.5 py-1.5 text-xs font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Plus size={14} /> 新建
            </button>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-white px-2.5 dark:border-indigo-400/25 dark:bg-[#151b31]">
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
                      'w-full rounded-xl px-2.5 py-2 text-left transition-colors',
                      selected?.id === n.id
                        ? 'bg-indigo-50 dark:bg-indigo-500/15'
                        : 'hover:bg-zinc-200/50 dark:hover:bg-white/5/60',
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
          <div className="flex h-full w-full flex-1 flex-col items-center justify-center gap-3 px-6 text-center text-zinc-400">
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
  const [mode, setMode] = useState<MarkdownMode>('edit');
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

  const remove = async () => {
    window.clearTimeout(timer.current);
    pending.current = {};
    await deleteNote(note.id);
    navigate('/notes', { replace: true });
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-indigo-100 px-3 py-3 sm:px-4 md:px-6 dark:border-indigo-400/15">
        <button
          onClick={() => navigate('/notes')}
          title="返回列表"
          aria-label="返回笔记列表"
          className="-ml-0.5 rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-indigo-50 hover:text-zinc-800 md:hidden dark:hover:bg-white/5 dark:hover:text-zinc-100"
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
          <VimToggle />
          <MarkdownModeSwitch mode={mode} onChange={setMode} />
          <button
            onClick={() => void remove()}
            title="删除笔记"
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-indigo-100 px-3 py-2 text-xs text-zinc-500 sm:px-4 md:px-6 dark:border-indigo-400/15">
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
        <MarkdownView value={content} onChange={onContentChange(setContent, schedule)} mode={mode} />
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
