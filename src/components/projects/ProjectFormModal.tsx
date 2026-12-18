import { useEffect, useState } from 'react';
import Modal from '../Modal';
import { createProject, parseTags, slugifyProject, updateProject } from '../../lib/projects';
import type { Project } from '../../lib/types';

const inputCls =
  'h-9 w-full rounded-xl border border-indigo-100 bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500';

interface Props {
  open: boolean;
  project?: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}

export default function ProjectFormModal({ open, project, onClose, onSaved }: Props) {
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(project?.name ?? '');
    setSlug(project?.slug ?? '');
    setSlugTouched(Boolean(project));
    setDescription(project?.description ?? '');
    setRepoUrl(project?.repoUrl ?? '');
    setTagsInput(project?.tags.join(', ') ?? '');
    setError('');
    setSaving(false);
  }, [open, project]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      const input = {
        name: name.trim() || slug.trim(),
        slug: slug.trim().toLowerCase(),
        description,
        repoUrl,
        tags: parseTags(tagsInput),
      };
      if (project) {
        await updateProject(project.id, input);
        onSaved({ ...project, ...input, updatedAt: Date.now() });
      } else {
        const created = await createProject(input);
        onSaved(created);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={project ? '编辑项目' : '新建项目'}>
      <form onSubmit={(e) => void submit(e)} className="space-y-3.5">
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-zinc-500">项目名称</span>
          <input
            value={name}
            onChange={(e) => {
              const value = e.target.value;
              setName(value);
              if (!slugTouched) setSlug(slugifyProject(value));
            }}
            placeholder="例如：Hubdesk"
            className={inputCls}
            autoFocus
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-zinc-500">
            项目标识 <span className="font-normal text-zinc-400">（agent 命令使用，小写字母 / 数字 / 连字符）</span>
          </span>
          <input
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugTouched(true);
            }}
            placeholder="例如：workdesk"
            spellCheck={false}
            className={`${inputCls} font-mono`}
          />
        </label>
        <label className="block">
          <span className="mb-1.5 block text-xs font-medium text-zinc-500">简介</span>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="一句话说明项目目标和范围"
            rows={2}
            className="w-full resize-y rounded-xl border border-indigo-100 bg-transparent px-3 py-2 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500"
          />
        </label>
        <div className="grid gap-3.5 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-zinc-500">代码仓库链接</span>
            <input
              value={repoUrl}
              onChange={(e) => setRepoUrl(e.target.value)}
              placeholder="https://github.com/..."
              spellCheck={false}
              className={inputCls}
            />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-medium text-zinc-500">标签</span>
            <input
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="用逗号分隔"
              className={inputCls}
            />
          </label>
        </div>

        {error && (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-600 dark:bg-red-500/10 dark:text-red-400">{error}</p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3 py-2 text-sm font-medium text-zinc-500 transition-colors hover:bg-indigo-50 dark:hover:bg-white/5"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-xl bg-gradient-to-r from-indigo-600 to-violet-500 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? '保存中…' : project ? '保存修改' : '创建项目'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
