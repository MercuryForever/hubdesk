import { useEffect, useRef, useState } from 'react';
import Modal from '../Modal';
import { createProject, parseTags, slugifyProject, updateProject } from '../../lib/projects';
import { isMemory, phases, type Phase } from '../../lib/projectBoard';
import type { Project, ProjectTracking } from '../../lib/types';

const inputCls =
  'h-9 w-full rounded-xl border border-indigo-100 bg-transparent px-3 text-sm outline-none transition-colors placeholder:text-zinc-400 focus:border-indigo-400 dark:border-indigo-400/25 dark:focus:border-indigo-500';

interface Props {
  open: boolean;
  project?: Project | null;
  onClose: () => void;
  onSaved: (project: Project) => void;
}

export default function ProjectFormModal({ open, project, onClose, onSaved }: Props) {
  const memory = !!project && isMemory(project.slug);
  const original = useRef<Project | null>(null);
  const [tracking, setTracking] = useState<ProjectTracking>({});
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState('');
  const [repoUrl, setRepoUrl] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) {
      original.current = null;
      return;
    }
    // Keep the draft and its baseline if live sync refreshes this project mid-edit.
    if (project && original.current?.id === project.id) return;
    original.current = project ?? null;
    setTracking(project?.tracking ?? {});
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
      if (memory !== isMemory(slug) || (memory && slug.trim() !== project?.slug)) {
        throw new Error('记忆标识已保留，请使用其他项目标识');
      }
      const input = {
        ...(!memory && { tracking }),
        name: name.trim() || slug.trim(),
        slug: slug.trim().toLowerCase(),
        description,
        repoUrl,
        tags: parseTags(tagsInput),
      };
      if (project) {
        onSaved(await updateProject(project.id, input, original.current ?? project));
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
            readOnly={memory}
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

        {!memory && (
          <fieldset className="grid min-w-0 grid-cols-2 gap-3 border-t border-indigo-100 pt-3 dark:border-white/10">
            <label className="text-xs">
              项目状态
              <select className={inputCls} value={tracking.phase ?? 'unset'}
                onChange={(e) => {
                  const phase = e.target.value as Phase;
                  setTracking((current) => ({ ...current, phase }));
                }}>
                {Object.entries(phases).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {([['owner', '负责人'], ['goal', '当前目标'], ['nextStep', '下一步'], ['blocker', '阻塞原因']] as const)
              .map(([key, label]) => (
                <label key={key} className={key === 'owner' ? 'text-xs' : 'col-span-2 text-xs'}>
                  {label}
                  <input className={inputCls} value={tracking[key] ?? ''}
                    onChange={(e) => {
                      const value = e.target.value;
                      setTracking((current) => ({ ...current, [key]: value }));
                    }} />
                </label>
              ))}
          </fieldset>
        )}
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
