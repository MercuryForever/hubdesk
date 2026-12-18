import { useLiveQuery } from 'dexie-react-hooks';
import { Globe, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Modal from '../components/Modal';
import { db, deleteBookmark, uid } from '../lib/db';
import type { Bookmark } from '../lib/types';
import { cn } from '../lib/utils';

const inputCls =
  'h-9 w-full rounded-xl border border-indigo-100 bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500';

function normalizeUrl(input: string): string {
  const v = input.trim();
  if (!v) return '';
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

function hostnameOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export default function BookmarksPage() {
  const bookmarks = useLiveQuery(() => db.bookmarks.orderBy('createdAt').toArray(), []) ?? [];
  const [search, setSearch] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Bookmark | null>(null);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const newParam = params.get('new');

  useEffect(() => {
    if (!newParam) return;
    setEditing(null);
    setDialogOpen(true);
    navigate('/bookmarks', { replace: true });
  }, [newParam, navigate]);

  const categories = useMemo(() => {
    const map = new Map<string, Bookmark[]>();
    for (const b of bookmarks) {
      const key = b.category.trim() || '未分类';
      const list = map.get(key) ?? [];
      list.push(b);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [bookmarks]);

  const q = search.trim().toLowerCase();
  const visibleGroups = categories
    .map(([cat, list]) => {
      const filtered = q
        ? list.filter((b) => `${b.title} ${b.url} ${b.description} ${cat}`.toLowerCase().includes(q))
        : list;
      return [cat, filtered] as const;
    })
    .filter(([, list]) => list.length > 0);

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-6">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">书签导航</h1>
            <p className="mt-1 text-sm text-zinc-500">{bookmarks.length} 个书签</p>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div className="flex min-w-0 flex-1 items-center gap-2 rounded-xl border border-indigo-100 bg-white px-2.5 sm:flex-none dark:border-indigo-400/15 dark:bg-[#151b31]">
              <Search size={14} className="shrink-0 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索书签"
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400 sm:w-56 sm:flex-none"
              />
            </div>
            <button
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
              className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
            >
              <Plus size={15} /> 添加书签
            </button>
          </div>
        </header>

        {visibleGroups.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-indigo-100 py-16 text-sm text-zinc-500 dark:border-indigo-400/15">
            <Globe size={28} strokeWidth={1.5} className="text-zinc-400" />
            {bookmarks.length === 0 ? '还没有书签，点击右上角「添加书签」' : '没有匹配的书签'}
          </div>
        ) : (
          <div className="space-y-8">
            {visibleGroups.map(([cat, list]) => (
              <section key={cat}>
                <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-700 dark:text-zinc-200">
                  {cat}
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-normal text-zinc-500 dark:bg-white/10">
                    {list.length}
                  </span>
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {list.map((b) => (
                    <BookmarkCard
                      key={b.id}
                      bookmark={b}
                      onEdit={() => {
                        setEditing(b);
                        setDialogOpen(true);
                      }}
                      onDelete={() => void deleteBookmark(b.id)}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      <BookmarkDialog
        open={dialogOpen}
        bookmark={editing}
        categories={categories.map(([c]) => c).filter((c) => c !== '未分类')}
        onClose={() => setDialogOpen(false)}
      />
    </div>
  );
}

function BookmarkCard({
  bookmark,
  onEdit,
  onDelete,
}: {
  bookmark: Bookmark;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [iconFailed, setIconFailed] = useState(false);
  const host = hostnameOf(bookmark.url);

  return (
    <div className="group relative rounded-2xl border border-indigo-100 bg-white p-4 transition-all hover:-translate-y-0.5 hover:border-indigo-300 hover:shadow-md dark:border-indigo-400/15 dark:bg-[#151b31] dark:hover:border-indigo-500/50">
      <a href={bookmark.url} target="_blank" rel="noreferrer" className="flex items-start gap-3">
        {iconFailed ? (
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-500 text-sm font-semibold text-white">
            {(bookmark.title || host || '?').charAt(0).toUpperCase()}
          </div>
        ) : (
          <img
            src={`https://www.google.com/s2/favicons?sz=64&domain=${encodeURIComponent(host)}`}
            alt=""
            loading="lazy"
            onError={() => setIconFailed(true)}
            className="h-9 w-9 shrink-0 rounded-xl border border-indigo-100 bg-indigo-50/60 object-contain p-1 dark:border-indigo-400/25 dark:bg-white/10"
          />
        )}
        <div className="min-w-0 flex-1 pr-12">
          <div className="truncate text-sm font-medium text-zinc-800 dark:text-zinc-100">
            {bookmark.title || host}
          </div>
          <div className="truncate text-xs text-zinc-500">{host}</div>
          {bookmark.description && (
            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-500">{bookmark.description}</p>
          )}
        </div>
      </a>
      <div className="absolute top-2.5 right-2.5 flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 max-md:opacity-100">
        <button
          onClick={onEdit}
          title="编辑"
          className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-indigo-50 hover:text-zinc-700 dark:hover:bg-white/5 dark:hover:text-zinc-200"
        >
          <Pencil size={13} />
        </button>
        <button
          onClick={onDelete}
          title="删除"
          className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
        >
          <Trash2 size={13} />
        </button>
      </div>
    </div>
  );
}

function BookmarkDialog({
  open,
  bookmark,
  categories,
  onClose,
}: {
  open: boolean;
  bookmark: Bookmark | null;
  categories: string[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(bookmark?.title ?? '');
    setUrl(bookmark?.url ?? '');
    setCategory(bookmark?.category ?? '');
    setDescription(bookmark?.description ?? '');
    setError('');
  }, [open, bookmark]);

  const save = async () => {
    const normalized = normalizeUrl(url);
    if (!title.trim()) {
      setError('请填写标题');
      return;
    }
    if (!normalized) {
      setError('请填写链接');
      return;
    }
    const now = Date.now();
    const data = {
      title: title.trim(),
      url: normalized,
      category: category.trim(),
      description: description.trim(),
      updatedAt: now,
    };
    if (bookmark) {
      await db.bookmarks.update(bookmark.id, data);
    } else {
      await db.bookmarks.add({ id: uid(), ...data, createdAt: now });
    }
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={bookmark ? '编辑书签' : '添加书签'}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-3.5"
      >
        <Field label="标题">
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：GitHub" className={inputCls} />
        </Field>
        <Field label="链接">
          <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://github.com" className={inputCls} />
        </Field>
        <Field label="分类">
          <input
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            list="bookmark-categories"
            placeholder="例如：开发工具（留空为未分类）"
            className={inputCls}
          />
          <datalist id="bookmark-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="描述">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            placeholder="可选"
            className={cn(inputCls, 'h-auto resize-none py-2')}
          />
        </Field>
        {error && <p className="text-xs text-red-500">{error}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3.5 py-2 text-sm font-medium text-zinc-500 transition-colors hover:bg-indigo-50 dark:hover:bg-white/5"
          >
            取消
          </button>
          <button
            type="submit"
            className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
          >
            保存
          </button>
        </div>
      </form>
    </Modal>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium text-zinc-500">{label}</span>
      {children}
    </label>
  );
}
