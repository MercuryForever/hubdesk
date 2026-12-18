import { Hash, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { db, deleteProjectDoc } from '../../lib/db';
import {
  DEFAULT_TEMPLATES,
  DOC_KIND_META,
  parseTags,
  projectDocId,
  type SingletonDocKind,
} from '../../lib/projects';
import type { ProjectDoc } from '../../lib/types';
import MarkdownView, { MarkdownModeSwitch, VimToggle, type MarkdownMode } from '../MarkdownView';

interface Props {
  projectId: string;
  kind: SingletonDocKind | 'note';
  doc?: ProjectDoc;
  onDeleted?: () => void;
}

export default function ProjectDocEditor({ projectId, kind, doc, onDeleted }: Props) {
  const isNote = kind === 'note';
  const meta = DOC_KIND_META[kind];
  const initialContent = doc?.content ?? (isNote ? '' : DEFAULT_TEMPLATES[kind]);
  const [title, setTitle] = useState(doc?.title ?? (isNote ? '' : meta.label));
  const [content, setContent] = useState(initialContent);
  const [tagsInput, setTagsInput] = useState(doc?.tags.join(', ') ?? '');
  const [mode, setMode] = useState<MarkdownMode>('edit');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [confirmDelete, setConfirmDelete] = useState(false);

  const docId = doc?.id ?? projectDocId(projectId, kind as SingletonDocKind);
  const source = doc?.source ?? '';
  const currentRef = useRef({
    title: doc?.title ?? (isNote ? '' : meta.label),
    content: initialContent,
    tags: doc?.tags ?? [],
  });
  const pendingRef = useRef<Partial<ProjectDoc>>({});
  const timerRef = useRef<number | undefined>(undefined);

  const persist = () => {
    const patch = pendingRef.current;
    if (Object.keys(patch).length === 0) return;
    pendingRef.current = {};
    const now = Date.now();
    setSaveState('saving');
    void (async () => {
      try {
        const existing = await db.projectDocs.get(docId);
        if (existing) {
          await db.projectDocs.update(docId, { ...patch, updatedAt: now });
        } else {
          await db.projectDocs.put({
            id: docId,
            projectId,
            kind,
            title: currentRef.current.title,
            content: currentRef.current.content,
            source,
            tags: currentRef.current.tags,
            createdAt: now,
            updatedAt: now,
            ...patch,
          });
        }
        await db.projects.update(projectId, { updatedAt: now });
        setSaveState('saved');
      } catch {
        setSaveState('idle');
      }
    })();
  };

  const schedule = (patch: Partial<ProjectDoc>) => {
    pendingRef.current = { ...pendingRef.current, ...patch };
    setSaveState('saving');
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(persist, 400);
  };

  useEffect(
    () => () => {
      window.clearTimeout(timerRef.current);
      const patch = pendingRef.current;
      if (Object.keys(patch).length === 0) return;
      pendingRef.current = {};
      const now = Date.now();
      void (async () => {
        const existing = await db.projectDocs.get(docId);
        if (existing) {
          await db.projectDocs.update(docId, { ...patch, updatedAt: now });
        } else {
          await db.projectDocs.put({
            id: docId,
            projectId,
            kind,
            title: currentRef.current.title,
            content: currentRef.current.content,
            source,
            tags: currentRef.current.tags,
            createdAt: now,
            updatedAt: now,
            ...patch,
          });
        }
        await db.projects.update(projectId, { updatedAt: now });
      })();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [docId],
  );

  const remove = async () => {
    if (!doc) return;
    window.clearTimeout(timerRef.current);
    pendingRef.current = {};
    await deleteProjectDoc(doc.id);
    onDeleted?.();
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-indigo-100 px-3 py-2.5 sm:px-4 md:px-6 dark:border-indigo-400/15">
        {isNote ? (
          <input
            value={title}
            onChange={(e) => {
              const value = e.target.value;
              setTitle(value);
              currentRef.current.title = value;
              schedule({ title: value });
            }}
            placeholder="未命名资料"
            className="min-w-[8rem] flex-1 bg-transparent text-base font-semibold outline-none placeholder:text-zinc-400"
          />
        ) : (
          <span className="min-w-0 flex-1 truncate text-xs text-zinc-500">{meta.hint}</span>
        )}
        <div className="flex items-center gap-2">
          <VimToggle />
          <MarkdownModeSwitch mode={mode} onChange={setMode} />
          {onDeleted && doc && (
            confirmDelete ? (
              <span className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void remove()}
                  className="rounded-md bg-red-600 px-2 py-1 text-xs font-medium text-white hover:bg-red-500"
                >
                  确认删除
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md px-2 py-1 text-xs font-medium text-zinc-500 hover:bg-indigo-50 dark:hover:bg-white/5"
                >
                  取消
                </button>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                title="删除资料"
                className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
              >
                <Trash2 size={16} />
              </button>
            )
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 border-b border-indigo-100 px-3 py-2 text-xs text-zinc-500 sm:px-4 md:px-6 dark:border-indigo-400/15">
        <Hash size={13} className="shrink-0 text-zinc-400" />
        <input
          value={tagsInput}
          onChange={(e) => {
            const value = e.target.value;
            setTagsInput(value);
            const tags = parseTags(value);
            currentRef.current.tags = tags;
            schedule({ tags });
          }}
          placeholder="添加标签，用逗号分隔"
          className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-zinc-400"
        />
        <span className="shrink-0 text-[11px] text-zinc-400">
          {saveState === 'saving' ? '保存中…' : saveState === 'saved' ? '已保存' : ''}
        </span>
        <span className="shrink-0 text-[11px] text-zinc-400">{content.length} 字符</span>
      </div>

      <div className="min-h-0 flex-1">
        <MarkdownView
          value={content}
          onChange={(value) => {
            setContent(value);
            currentRef.current.content = value;
            schedule({ content: value });
          }}
          mode={mode}
        />
      </div>
    </div>
  );
}
