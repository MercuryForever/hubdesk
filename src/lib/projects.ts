import { db, deleteProject, deleteProjectDoc, uid } from './db';
import { writeTracking } from './projectState';
import type { Project, ProjectDoc, ProjectDocKind } from './types';

export const DOC_KIND_META: Record<ProjectDocKind, { label: string; hint: string }> = {
  readme: { label: '概览', hint: '项目目标、背景、入口和关键链接' },
  plan: { label: '计划', hint: '目标、里程碑与待推进事项' },
  status: { label: '进度', hint: '当前阶段、已完成与下一步' },
  log: { label: '进展', hint: '按时间追加的进展记录' },
  note: { label: '资料', hint: '项目内补充文档' },
};

export const SINGLETON_DOC_KINDS = ['readme', 'plan', 'status'] as const;
export type SingletonDocKind = (typeof SINGLETON_DOC_KINDS)[number];

export const DEFAULT_TEMPLATES: Record<SingletonDocKind, string> = {
  readme: '# 项目概览\n\n- 目标：\n- 技术栈：\n- 关键入口：\n',
  plan: '# 计划\n\n## 当前目标\n\n\n## 里程碑\n\n- [ ] \n',
  status: '# 当前进度\n\n## 已完成\n\n\n## 下一步\n\n\n## 阻塞项\n\n',
};

const SLUG_RE = /^[a-z0-9][a-z0-9_-]*$/;

export function projectDocId(projectId: string, kind: SingletonDocKind): string {
  return `${projectId}:${kind}`;
}

export function validateSlug(slug: string): string | null {
  if (!slug) return '请填写项目标识';
  if (!SLUG_RE.test(slug)) return '项目标识只能包含小写字母、数字、连字符和下划线，且以字母或数字开头';
  return null;
}

export function slugifyProject(name: string): string {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return slug || `project-${Date.now().toString(36)}`;
}

export function parseTags(input: string): string[] {
  return Array.from(
    new Set(
      input
        .split(/[,，]/)
        .map((t) => t.trim().replace(/^#/, ''))
        .filter(Boolean),
    ),
  );
}

export interface ProjectInput {
  tracking?: Project['tracking'];
  name: string;
  slug: string;
  description: string;
  repoUrl: string;
  tags: string[];
}

export async function createProject(input: ProjectInput): Promise<Project> {
  const now = Date.now();
  const slug = input.slug.trim().toLowerCase();
  const slugError = validateSlug(slug);
  if (slugError) throw new Error(slugError);
  const existing = await db.projects.where('slug').equals(slug).first();
  if (existing) throw new Error(`项目标识「${slug}」已存在`);

  const id = `project:${slug}`;
  const project: Project = {
    id,
    slug,
    name: input.name.trim() || slug,
    description: input.description.trim(),
    repoUrl: input.repoUrl.trim(),
    tags: input.tags,
    createdAt: now,
    updatedAt: now,
  };

  if (input.tracking) writeTracking(project, input.tracking, now);

  const docs: ProjectDoc[] = SINGLETON_DOC_KINDS.map((kind) => ({
    id: projectDocId(id, kind),
    projectId: id,
    kind,
    title: DOC_KIND_META[kind].label,
    content: DEFAULT_TEMPLATES[kind],
    source: '',
    tags: [],
    createdAt: now,
    updatedAt: now,
  }));

  await db.transaction('rw', db.projects, db.projectDocs, async () => {
    await db.projects.add(project);
    await db.projectDocs.bulkAdd(docs);
  });
  return project;
}

export async function updateProject(
  id: string,
  patch: ProjectInput,
  original?: Project,
): Promise<Project> {
  const slug = patch.slug.trim().toLowerCase();
  const slugError = validateSlug(slug);
  if (slugError) throw new Error(slugError);
  return db.transaction('rw', db.projects, async () => {
    const project = await db.projects.get(id);
    if (!project) throw new Error('项目已不存在');
    const now = Date.now();
    if (!original || slug !== original.slug) {
      const existing = await db.projects.where('slug').equals(slug).first();
      if (existing && existing.id !== id) throw new Error(`项目标识「${slug}」已存在`);
      project.slug = slug;
    }
    if (patch.name !== original?.name) project.name = patch.name.trim() || slug;
    if (patch.description !== original?.description) project.description = patch.description.trim();
    if (patch.repoUrl !== original?.repoUrl) project.repoUrl = patch.repoUrl.trim();
    if (JSON.stringify(patch.tags) !== JSON.stringify(original?.tags)) project.tags = patch.tags;
    if (patch.tracking) writeTracking(project, patch.tracking, now, original);
    project.updatedAt = Math.max(project.updatedAt, now);
    await db.projects.put(project);
    return project;
  });
}

export async function addProjectLog(projectId: string, content: string, source = ''): Promise<void> {
  const text = content.trim();
  if (!text) return;
  const now = Date.now();
  await db.projectDocs.add({
    id: uid(),
    projectId,
    kind: 'log',
    title: '',
    content: text,
    source: source.trim(),
    tags: [],
    createdAt: now,
    updatedAt: now,
  });
  await db.projects.update(projectId, { updatedAt: now });
}

export async function addProjectNote(projectId: string, title = '未命名资料'): Promise<ProjectDoc> {
  const now = Date.now();
  const doc: ProjectDoc = {
    id: uid(),
    projectId,
    kind: 'note',
    title,
    content: '',
    source: '',
    tags: [],
    createdAt: now,
    updatedAt: now,
  };
  await db.projectDocs.add(doc);
  await db.projects.update(projectId, { updatedAt: now });
  return doc;
}

export { deleteProject, deleteProjectDoc };

export function buildProjectContext(project: Project, docs: ProjectDoc[], recentLogs = 8): string {
  const byKind = (kind: ProjectDocKind) =>
    docs
      .filter((d) => d.kind === kind)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  const lines: string[] = [`# 项目：${project.name} (${project.slug})`];
  const meta: string[] = [];
  if (project.description.trim()) meta.push(project.description.trim());
  if (project.repoUrl.trim()) meta.push(`仓库：${project.repoUrl.trim()}`);
  if (project.tags.length > 0) meta.push(`标签：${project.tags.map((t) => `#${t}`).join(' ')}`);
  if (meta.length > 0) lines.push(meta.join('\n'));

  for (const kind of SINGLETON_DOC_KINDS) {
    const doc = byKind(kind)[0];
    const content = doc?.content.trim();
    lines.push(`## ${DOC_KIND_META[kind].label}\n\n${content || '（暂无）'}`);
  }

  const logs = byKind('log').slice(0, recentLogs);
  if (logs.length > 0) {
    const logLines = logs
      .slice()
      .reverse()
      .map((d) => {
        const time = new Date(d.createdAt).toISOString();
        const source = d.source ? ` · ${d.source}` : '';
        const body = d.content.trim().replace(/\n/g, '\n  ');
        return `- [${time}${source}] ${body}`;
      });
    lines.push(`## 最近进展\n\n${logLines.join('\n')}`);
  }

  const notes = byKind('note');
  if (notes.length > 0) {
    lines.push(`## 其他资料\n\n${notes.map((n) => `- ${n.title || '未命名资料'}`).join('\n')}`);
  }

  return `${lines.join('\n\n')}\n`;
}
