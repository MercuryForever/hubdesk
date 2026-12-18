import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Copy, Library, Pencil, Plus, Search, Star, Trash2, Upload, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import Modal from '../components/Modal';
import { db, deleteAsset, uid } from '../lib/db';
import type { Asset, AssetType } from '../lib/types';
import { cn, copyText, formatTime } from '../lib/utils';

const inputCls =
  'h-9 w-full rounded-xl border border-indigo-100 bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500';

const typeMeta: Record<AssetType, { label: string; badge: string }> = {
  snippet: {
    label: '代码片段',
    badge: 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300',
  },
  prompt: {
    label: 'Prompt',
    badge: 'bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300',
  },
  template: {
    label: '模板',
    badge: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300',
  },
  command: {
    label: '命令',
    badge: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  },
  other: {
    label: '其他',
    badge: 'bg-indigo-50 text-zinc-600 dark:bg-white/10 dark:text-zinc-300',
  },
};

const TYPE_KEYS = Object.keys(typeMeta) as AssetType[];

const MAX_IMPORT_BYTES = 512 * 1024;

const EXT_LANGUAGE: Record<string, string> = {
  ts: 'typescript',
  tsx: 'tsx',
  js: 'javascript',
  jsx: 'jsx',
  mjs: 'javascript',
  cjs: 'javascript',
  json: 'json',
  md: 'markdown',
  markdown: 'markdown',
  txt: 'text',
  css: 'css',
  scss: 'scss',
  less: 'less',
  html: 'html',
  vue: 'vue',
  svelte: 'svelte',
  py: 'python',
  go: 'go',
  rs: 'rust',
  java: 'java',
  kt: 'kotlin',
  swift: 'swift',
  php: 'php',
  rb: 'ruby',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  cs: 'csharp',
  sh: 'bash',
  bash: 'bash',
  zsh: 'zsh',
  ps1: 'powershell',
  bat: 'batch',
  cmd: 'batch',
  sql: 'sql',
  yml: 'yaml',
  yaml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  ini: 'ini',
  env: 'dotenv',
  dockerfile: 'dockerfile',
  graphql: 'graphql',
  prisma: 'prisma',
  lua: 'lua',
  dart: 'dart',
};

const SPECIAL_FILES: Record<string, string> = {
  dockerfile: 'dockerfile',
  makefile: 'makefile',
  '.env': 'dotenv',
  '.gitignore': 'gitignore',
  '.editorconfig': 'editorconfig',
};

function inferLanguage(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (SPECIAL_FILES[lower]) return SPECIAL_FILES[lower];
  const dot = lower.lastIndexOf('.');
  if (dot <= 0) return '';
  return EXT_LANGUAGE[lower.slice(dot + 1)] ?? lower.slice(dot + 1);
}

function inferTitle(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0) return fileName;
  return fileName.slice(0, dot) || fileName;
}

export default function AssetsPage() {
  const assets = useLiveQuery(() => db.assets.orderBy('updatedAt').reverse().toArray(), []) ?? [];
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | AssetType>('all');
  const [favOnly, setFavOnly] = useState(false);
  const [tagFilter, setTagFilter] = useState('');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Asset | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const noticeTimer = useRef<number | undefined>(undefined);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const newParam = params.get('new');

  useEffect(() => {
    if (!newParam) return;
    setEditing(null);
    setDialogOpen(true);
    navigate('/assets', { replace: true });
  }, [newParam, navigate]);

  const tags = useMemo(() => Array.from(new Set(assets.flatMap((a) => a.tags))).sort(), [assets]);

  const q = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    return assets.filter((a) => {
      if (typeFilter !== 'all' && a.type !== typeFilter) return false;
      if (favOnly && !a.favorite) return false;
      if (tagFilter && !a.tags.includes(tagFilter)) return false;
      if (q && !`${a.title} ${a.content} ${a.language} ${a.tags.join(' ')}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [assets, typeFilter, favOnly, tagFilter, q]);

  const clearFilters = () => {
    setSearch('');
    setTypeFilter('all');
    setFavOnly(false);
    setTagFilter('');
  };
  const hasFilters = q !== '' || typeFilter !== 'all' || favOnly || tagFilter !== '';

  const toggleFavorite = async (asset: Asset) => {
    await db.assets.update(asset.id, { favorite: !asset.favorite, updatedAt: Date.now() });
  };

  const copyAsset = async (asset: Asset) => {
    const ok = await copyText(asset.content);
    if (!ok) return;
    setCopiedId(asset.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === asset.id ? null : cur)), 1500);
  };

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.clearTimeout(noticeTimer.current);
    noticeTimer.current = window.setTimeout(() => setNotice(''), 4000);
  };

  useEffect(() => () => window.clearTimeout(noticeTimer.current), []);

  const importFiles = async (selected: File[]) => {
    if (selected.length === 0) return;
    const items: Asset[] = [];
    let skipped = 0;
    for (const file of selected) {
      if (file.size > MAX_IMPORT_BYTES) {
        skipped++;
        continue;
      }
      try {
        const text = await file.text();
        if (text.includes('\u0000')) {
          skipped++;
          continue;
        }
        const now = Date.now();
        items.push({
          id: uid(),
          title: inferTitle(file.name),
          type: 'snippet',
          language: inferLanguage(file.name),
          content: text,
          tags: [],
          favorite: false,
          createdAt: now,
          updatedAt: now,
        });
      } catch {
        skipped++;
      }
    }
    if (items.length > 0) await db.assets.bulkAdd(items);
    if (items.length === 0) {
      showNotice(`未导入文件：仅支持小于 ${MAX_IMPORT_BYTES / 1024} KB 的文本/代码文件`);
    } else {
      showNotice(skipped > 0 ? `已导入 ${items.length} 个文件，跳过 ${skipped} 个（非文本或过大）` : `已导入 ${items.length} 个文件`);
    }
  };

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-6xl px-4 py-5 sm:px-5 sm:py-6 md:px-8 md:py-8">
        <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">素材库</h1>
            <p className="mt-1 text-sm text-zinc-500">
              {assets.length} 条素材 · 代码片段、Prompt、模板与常用命令
            </p>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:flex-nowrap">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                void importFiles(files);
              }}
            />
            <div className="flex min-w-[10rem] flex-1 items-center gap-2 rounded-xl border border-indigo-100 bg-white px-2.5 sm:flex-none dark:border-indigo-400/15 dark:bg-[#151b31]">
              <Search size={14} className="shrink-0 text-zinc-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索素材"
                className="h-9 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-zinc-400 sm:w-44 sm:flex-none"
              />
              {search && (
                <button onClick={() => setSearch('')} className="text-zinc-400 hover:text-zinc-600" aria-label="清空搜索">
                  <X size={13} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => fileInputRef.current?.click()}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-indigo-100 bg-white px-3 text-sm font-medium text-zinc-700 transition-colors hover:border-indigo-300 hover:text-indigo-600 dark:border-indigo-400/25 dark:bg-[#151b31] dark:text-zinc-200 dark:hover:border-indigo-500/50 dark:hover:text-indigo-400"
              >
                <Upload size={15} /> 选择文件
              </button>
              <button
                onClick={() => {
                  setEditing(null);
                  setDialogOpen(true);
                }}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3 text-sm font-medium text-white transition-colors hover:bg-indigo-500"
              >
                <Plus size={15} /> 添加素材
              </button>
            </div>
          </div>
        </header>
        {notice && <p className="-mt-2 mb-4 text-xs text-zinc-500 dark:text-zinc-400">{notice}</p>}

        <div className="mb-5 flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setTypeFilter('all')}
              className={cn(
                'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                typeFilter === 'all'
                  ? 'bg-indigo-600 text-white'
                  : 'bg-indigo-50 text-zinc-600 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-400 dark:hover:bg-zinc-700',
              )}
            >
              全部
            </button>
            {TYPE_KEYS.map((key) => (
              <button
                key={key}
                onClick={() => setTypeFilter(typeFilter === key ? 'all' : key)}
                className={cn(
                  'rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
                  typeFilter === key
                    ? 'bg-indigo-600 text-white'
                    : 'bg-indigo-50 text-zinc-600 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-400 dark:hover:bg-zinc-700',
                )}
              >
                {typeMeta[key].label}
              </button>
            ))}
          </div>
          <button
            onClick={() => setFavOnly((v) => !v)}
            className={cn(
              'flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium transition-colors',
              favOnly
                ? 'bg-amber-500 text-white'
                : 'bg-indigo-50 text-zinc-600 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-400 dark:hover:bg-zinc-700',
            )}
          >
            <Star size={12} className={favOnly ? 'fill-current' : ''} /> 收藏
          </button>
          {hasFilters && (
            <button onClick={clearFilters} className="text-xs text-zinc-500 hover:text-indigo-600 dark:hover:text-indigo-400">
              清除筛选
            </button>
          )}
        </div>

        {tags.length > 0 && (
          <div className="mb-5 flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-zinc-400">标签：</span>
            {tags.map((t) => (
              <button
                key={t}
                onClick={() => setTagFilter(tagFilter === t ? '' : t)}
                className={cn(
                  'rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors',
                  tagFilter === t
                    ? 'bg-indigo-600 text-white'
                    : 'bg-indigo-50 text-zinc-500 hover:bg-zinc-200 dark:bg-white/10 dark:text-zinc-400 dark:hover:bg-zinc-700',
                )}
              >
                #{t}
              </button>
            ))}
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-indigo-100 py-16 text-sm text-zinc-500 dark:border-indigo-400/15">
            <Library size={28} strokeWidth={1.5} className="text-zinc-400" />
            {assets.length === 0
              ? '还没有素材，点击右上角「添加素材」或「选择文件」导入代码片段、Prompt 或常用命令'
              : '没有匹配的素材'}
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((a) => (
              <AssetCard
                key={a.id}
                asset={a}
                copied={copiedId === a.id}
                onCopy={() => void copyAsset(a)}
                onToggleFavorite={() => void toggleFavorite(a)}
                onEdit={() => {
                  setEditing(a);
                  setDialogOpen(true);
                }}
                onDelete={() => void deleteAsset(a.id)}
              />
            ))}
          </div>
        )}
      </div>

      <AssetDialog open={dialogOpen} asset={editing} onClose={() => setDialogOpen(false)} />
    </div>
  );
}

function AssetCard({
  asset,
  copied,
  onCopy,
  onToggleFavorite,
  onEdit,
  onDelete,
}: {
  asset: Asset;
  copied: boolean;
  onCopy: () => void;
  onToggleFavorite: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const meta = typeMeta[asset.type];
  return (
    <article className="group flex flex-col rounded-2xl border border-indigo-100 bg-white p-4 transition-all hover:border-indigo-300 hover:shadow-md dark:border-indigo-400/15 dark:bg-[#151b31] dark:hover:border-indigo-500/50">
      <div className="mb-2 flex items-center gap-2">
        <span className={cn('rounded-md px-1.5 py-0.5 text-[11px] font-medium', meta.badge)}>{meta.label}</span>
        {asset.language && (
          <span className="rounded-full bg-indigo-50 px-1.5 py-0.5 font-mono text-[11px] text-zinc-500 dark:bg-white/10 dark:text-zinc-400">
            {asset.language}
          </span>
        )}
        <span className="flex-1" />
        <button
          onClick={onToggleFavorite}
          title={asset.favorite ? '取消收藏' : '收藏'}
          className={cn(
            'rounded-md p-1 transition-colors',
            asset.favorite
              ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-500/10'
              : 'text-zinc-300 hover:text-amber-500 dark:text-zinc-600',
          )}
        >
          <Star size={14} className={asset.favorite ? 'fill-current' : ''} />
        </button>
      </div>

      <h3 className="text-sm font-semibold break-words text-zinc-800 dark:text-zinc-100">{asset.title}</h3>
      <pre className="mt-2 line-clamp-4 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-zinc-500 dark:text-zinc-400">
        {asset.content}
      </pre>

      {asset.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1">
          {asset.tags.map((t) => (
            <span key={t} className="rounded bg-indigo-50 px-1.5 py-0.5 text-[11px] text-zinc-500 dark:bg-white/10 dark:text-zinc-400">
              #{t}
            </span>
          ))}
        </div>
      )}

      <div className="mt-4 flex items-center gap-1.5 border-t border-zinc-100 pt-3 dark:border-indigo-400/15">
        <button
          onClick={onCopy}
          className={cn(
            'inline-flex items-center gap-1 rounded-xl px-2 py-1 text-xs font-medium transition-colors',
            copied
              ? 'bg-sky-50 text-sky-600 dark:bg-sky-500/10 dark:text-sky-400'
              : 'bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:hover:bg-indigo-500/25',
          )}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? '已复制' : '复制内容'}
        </button>
        <span className="flex-1" />
        <span className="text-[11px] text-zinc-400">{formatTime(asset.updatedAt)}</span>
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
    </article>
  );
}

function AssetDialog({
  open,
  asset,
  onClose,
}: {
  open: boolean;
  asset: Asset | null;
  onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [type, setType] = useState<AssetType>('snippet');
  const [language, setLanguage] = useState('');
  const [content, setContent] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setTitle(asset?.title ?? '');
    setType(asset?.type ?? 'snippet');
    setLanguage(asset?.language ?? '');
    setContent(asset?.content ?? '');
    setTagsInput(asset?.tags.join(', ') ?? '');
    setFavorite(asset?.favorite ?? false);
    setError('');
  }, [open, asset]);

  const save = async () => {
    if (!title.trim()) {
      setError('请填写标题');
      return;
    }
    if (!content.trim()) {
      setError('请填写内容');
      return;
    }
    const now = Date.now();
    const data = {
      title: title.trim(),
      type,
      language: language.trim(),
      content,
      tags: Array.from(
        new Set(
          tagsInput
            .split(/[,，]/)
            .map((t) => t.trim().replace(/^#/, ''))
            .filter(Boolean),
        ),
      ),
      favorite,
      updatedAt: now,
    };
    if (asset) {
      await db.assets.update(asset.id, data);
    } else {
      await db.assets.add({ id: uid(), ...data, createdAt: now });
    }
    onClose();
  };

  return (
    <Modal open={open} onClose={onClose} title={asset ? '编辑素材' : '添加素材'}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="space-y-3.5"
      >
        <Field label="标题">
          <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="例如：Git 撤销最近一次提交" className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3.5">
          <Field label="类型">
            <select value={type} onChange={(e) => setType(e.target.value as AssetType)} className={inputCls}>
              {TYPE_KEYS.map((key) => (
                <option key={key} value={key}>
                  {typeMeta[key].label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="语言 / 标识（可选）">
            <input
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              placeholder="例如：bash / ts / sql"
              className={inputCls}
            />
          </Field>
        </div>
        <Field label="内容">
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            rows={9}
            spellCheck={false}
            placeholder="粘贴代码片段、Prompt 或命令…"
            className={cn(inputCls, 'h-auto resize-y py-2 font-mono text-xs leading-relaxed')}
          />
        </Field>
        <Field label="标签">
          <input
            value={tagsInput}
            onChange={(e) => setTagsInput(e.target.value)}
            placeholder="用逗号分隔，例如：git, 版本控制"
            className={inputCls}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
          <input
            type="checkbox"
            checked={favorite}
            onChange={(e) => setFavorite(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 accent-indigo-600"
          />
          收藏此素材
        </label>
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
