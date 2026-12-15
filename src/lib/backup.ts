import { db } from './db';
import type {
  Asset,
  Bookmark,
  CalendarEvent,
  EventColor,
  Note,
  Project,
  ProjectDoc,
  ProjectDocKind,
  Todo,
  Tombstone,
} from './types';
import type { DataSnapshot } from './sync/adapter';
import { DATA_COLLECTIONS } from './sync/collections';
import { applySnapshotToLocal, loadLocalSnapshot } from './sync/engine';
import { notifyLocalChange } from './sync/events';
import { mergeSnapshot } from './sync/merge';

export const BACKUP_APP = 'workdesk';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export interface BackupFile {
  app: typeof BACKUP_APP;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  data: DataSnapshot;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isString(v: unknown): v is string {
  return typeof v === 'string';
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function isOptionalString(v: unknown): v is string | undefined {
  return v === undefined || typeof v === 'string';
}

function isOptionalNumber(v: unknown): v is number | undefined {
  return v === undefined || isFiniteNumber(v);
}

function isStringArray(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((item) => typeof item === 'string');
}

const PRIORITIES = new Set(['none', 'low', 'medium', 'high']);
const EVENT_COLORS = new Set<EventColor>(['indigo', 'emerald', 'amber', 'rose', 'sky', 'violet']);
const ASSET_TYPES = new Set(['snippet', 'prompt', 'template', 'command', 'other']);
const PROJECT_DOC_KINDS = new Set<ProjectDocKind>(['readme', 'plan', 'status', 'note', 'log']);
const COLLECTIONS = new Set<string>(DATA_COLLECTIONS);

function isTodo(v: unknown): v is Todo {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    typeof v.done === 'boolean' &&
    typeof v.priority === 'string' &&
    PRIORITIES.has(v.priority) &&
    isString(v.project) &&
    isOptionalString(v.dueDate) &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt) &&
    isOptionalNumber(v.completedAt)
  );
}

function isNote(v: unknown): v is Note {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isString(v.content) &&
    isStringArray(v.tags) &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt)
  );
}

function isBookmark(v: unknown): v is Bookmark {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isString(v.url) &&
    isString(v.category) &&
    isString(v.description) &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt)
  );
}

function isEvent(v: unknown): v is CalendarEvent {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    isNonEmptyString(v.date) &&
    isOptionalString(v.startTime) &&
    isOptionalString(v.endTime) &&
    isString(v.description) &&
    typeof v.color === 'string' &&
    EVENT_COLORS.has(v.color as EventColor) &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt)
  );
}

function isAsset(v: unknown): v is Asset {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isString(v.title) &&
    typeof v.type === 'string' &&
    ASSET_TYPES.has(v.type) &&
    isString(v.language) &&
    isString(v.content) &&
    isStringArray(v.tags) &&
    typeof v.favorite === 'boolean' &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt)
  );
}

function isProject(v: unknown): v is Project {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isNonEmptyString(v.slug) &&
    isString(v.name) &&
    isString(v.description) &&
    isString(v.repoUrl) &&
    isStringArray(v.tags) &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt)
  );
}

function isProjectDoc(v: unknown): v is ProjectDoc {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.id) &&
    isNonEmptyString(v.projectId) &&
    typeof v.kind === 'string' &&
    PROJECT_DOC_KINDS.has(v.kind as ProjectDocKind) &&
    isString(v.title) &&
    isString(v.content) &&
    isString(v.source) &&
    isStringArray(v.tags) &&
    isFiniteNumber(v.createdAt) &&
    isFiniteNumber(v.updatedAt)
  );
}

function isTombstone(v: unknown): v is Tombstone {
  if (!isRecord(v)) return false;
  return (
    isNonEmptyString(v.key) &&
    typeof v.collection === 'string' &&
    COLLECTIONS.has(v.collection) &&
    isNonEmptyString(v.id) &&
    isFiniteNumber(v.deletedAt)
  );
}

function readItems<T>(
  data: Record<string, unknown>,
  key: string,
  label: string,
  validate: (v: unknown) => v is T,
  keyOf: (item: T) => string,
  optional = false,
): T[] {
  const raw = data[key];
  if (raw === undefined && optional) return [];
  if (!Array.isArray(raw)) throw new Error(`备份文件缺少有效的${label}数据`);
  const seen = new Set<string>();
  const result: T[] = [];
  raw.forEach((item, index) => {
    if (!validate(item)) throw new Error(`备份文件中的${label}数据第 ${index + 1} 项格式无效`);
    const id = keyOf(item);
    if (seen.has(id)) throw new Error(`备份文件中的${label}数据存在重复标识：${id}`);
    seen.add(id);
    result.push(item);
  });
  return result;
}

export function parseBackup(content: string): { snapshot: DataSnapshot; exportedAt: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error('备份文件不是有效的 JSON');
  }
  if (!isRecord(parsed)) throw new Error('备份文件格式无效');
  if (parsed.app !== BACKUP_APP) throw new Error('不是 WorkDesk 导出的备份文件');
  if (parsed.version !== BACKUP_VERSION) {
    throw new Error(`不支持的备份版本：${String(parsed.version)}`);
  }
  if (!isRecord(parsed.data)) throw new Error('备份文件缺少 data 字段');

  const data = parsed.data;
  const snapshot: DataSnapshot = {
    todos: readItems(data, 'todos', '待办', isTodo, (i) => i.id),
    notes: readItems(data, 'notes', '笔记', isNote, (i) => i.id),
    bookmarks: readItems(data, 'bookmarks', '书签', isBookmark, (i) => i.id),
    events: readItems(data, 'events', '日程', isEvent, (i) => i.id, true),
    assets: readItems(data, 'assets', '素材', isAsset, (i) => i.id, true),
    projects: readItems(data, 'projects', '项目', isProject, (i) => i.id, true),
    projectDocs: readItems(data, 'projectDocs', '项目资料', isProjectDoc, (i) => i.id, true),
    tombstones: readItems(data, 'tombstones', '删除记录', isTombstone, (i) => i.key, true),
  };
  return {
    snapshot,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : '',
  };
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export async function createBackup(): Promise<{ filename: string; content: string }> {
  const snapshot = await loadLocalSnapshot();
  const now = new Date();
  const backup: BackupFile = {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exportedAt: now.toISOString(),
    data: snapshot,
  };
  const filename = `workdesk-backup-${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}-${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}.json`;
  return { filename, content: `${JSON.stringify(backup, null, 2)}\n` };
}

export function downloadBackup(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function importBackupMerge(incoming: DataSnapshot): Promise<void> {
  const local = await loadLocalSnapshot();
  const { merged } = mergeSnapshot(local, incoming);
  await applySnapshotToLocal(merged);
  notifyLocalChange();
}

export async function importBackupReplace(incoming: DataSnapshot): Promise<void> {
  await db.transaction(
    'rw',
    [db.todos, db.notes, db.bookmarks, db.events, db.assets, db.projects, db.projectDocs, db.tombstones],
    async () => {
      await db.todos.clear();
      await db.notes.clear();
      await db.bookmarks.clear();
      await db.events.clear();
      await db.assets.clear();
      await db.projects.clear();
      await db.projectDocs.clear();
      await db.tombstones.clear();
      if (incoming.todos.length > 0) await db.todos.bulkPut(incoming.todos);
      if (incoming.notes.length > 0) await db.notes.bulkPut(incoming.notes);
      if (incoming.bookmarks.length > 0) await db.bookmarks.bulkPut(incoming.bookmarks);
      if (incoming.events.length > 0) await db.events.bulkPut(incoming.events);
      if (incoming.assets.length > 0) await db.assets.bulkPut(incoming.assets);
      if (incoming.projects.length > 0) await db.projects.bulkPut(incoming.projects);
      if (incoming.projectDocs.length > 0) await db.projectDocs.bulkPut(incoming.projectDocs);
      if (incoming.tombstones.length > 0) await db.tombstones.bulkPut(incoming.tombstones);
    },
  );
  notifyLocalChange();
}
