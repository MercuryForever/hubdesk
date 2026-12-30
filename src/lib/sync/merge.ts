import { tombstoneKey } from '../db';
import { isProject, positioned, trackingKeys } from '../projectState';
import type { Milestone, Project, SyncCollection, Tombstone } from '../types';
import { emptySnapshot, SyncError, type DataSnapshot } from './adapter';
import { ALL_DATA_PATHS, DATA_COLLECTIONS, DATA_FILES } from './collections';

export { ALL_DATA_PATHS, DATA_FILES };

interface SyncableItem {
  id: string;
  updatedAt: number;
}

export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function mergeTombstones(local: Tombstone[], remote: Tombstone[]): Tombstone[] {
  const map = new Map<string, Tombstone>();
  for (const t of remote) map.set(t.key, t);
  for (const t of local) {
    const existing = map.get(t.key);
    if (!existing || t.deletedAt > existing.deletedAt) map.set(t.key, t);
  }
  return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
}

function mergeItems<T extends SyncableItem>(
  local: T[],
  remote: T[],
  collection: SyncCollection,
  tombstoneMap: Map<string, Tombstone>,
): T[] {
  const map = new Map<string, T>();
  for (const item of remote) map.set(item.id, item);
  for (const item of local) {
    const other = map.get(item.id);
    if (!other) {
      map.set(item.id, item);
      continue;
    }
    if (item.updatedAt > other.updatedAt) {
      map.set(item.id, item);
    } else if (item.updatedAt === other.updatedAt && stableStringify(item) > stableStringify(other)) {
      map.set(item.id, item);
    }
  }
  for (const [id, item] of map) {
    const tomb = tombstoneMap.get(tombstoneKey(collection, id));
    if (tomb && tomb.deletedAt >= item.updatedAt) map.delete(id);
  }
  return Array.from(map.values()).sort((a, b) => a.id.localeCompare(b.id));
}

function assertProjects(items: unknown): asserts items is Project[] {
  const message = '项目数据 data/projects.json 格式无效或标识重复，已中止同步以避免覆盖数据';
  if (!Array.isArray(items)) throw new SyncError(message);
  const seen = new Set<string>();
  for (const project of items) {
    if (!isProject(project) || seen.has(project.id)) throw new SyncError(message);
    seen.add(project.id);
  }
}

// Compare only the value being resolved. A doc, CLI log or unrelated edit may
// have advanced the enclosing project's updatedAt. A pre-clock value ranks at 0.
function wins(a: unknown, b: unknown, aTime = 0, bTime = 0) {
  return aTime > bTime || (aTime === bTime && stableStringify(a) > stableStringify(b));
}

function baseFields(project: Project) {
  const { tracking, trackingUpdatedAt, milestones, deletedMilestoneIds, ...base } = project;
  return base;
}

function mergeProject(a: Project, b: Project): Project {
  const left = baseFields(a);
  const right = baseFields(b);
  const result: Project = wins(left, right, a.updatedAt, b.updatedAt) ? left : right;

  if (a.tracking || b.tracking) {
    result.tracking = {};
    for (const key of trackingKeys) {
      const x = a.tracking?.[key];
      const y = b.tracking?.[key];
      if (x === undefined && y === undefined) continue;
      const t = a.trackingUpdatedAt?.[key];
      const u = b.trackingUpdatedAt?.[key];
      const takeLeft = y === undefined || (x !== undefined && wins(x, y, t, u));
      result.tracking = { ...result.tracking, [key]: takeLeft ? x : y };
      const time = takeLeft ? t : u;
      if (time !== undefined) (result.trackingUpdatedAt ??= {})[key] = time;
    }
  }

  const deleted = new Set([...(a.deletedMilestoneIds ?? []), ...(b.deletedMilestoneIds ?? [])]);
  if (a.deletedMilestoneIds || b.deletedMilestoneIds) result.deletedMilestoneIds = [...deleted].sort();
  if (a.milestones || b.milestones) {
    const byId = new Map<string, Milestone & { position: number }>();
    for (const items of [a.milestones, b.milestones]) {
      items?.forEach((item, index) => {
        if (deleted.has(item.id)) return;
        const candidate = { ...item, position: item.position ?? index };
        const other = byId.get(item.id);
        if (!other || wins(candidate, other, candidate.updatedAt, other.updatedAt)) {
          byId.set(item.id, candidate);
        }
      });
    }
    result.milestones = [...byId.values()]
      .sort((x, y) => x.position - y.position || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0))
      .map((item, index) => positioned(item, item.position, index));
  }
  return result;
}

export function mergeProjects(local: Project[], incoming: Project[], tombstones: Map<string, Tombstone>): Project[] {
  assertProjects(local);
  assertProjects(incoming);
  const result = new Map<string, Project>();
  for (const project of [...local, ...incoming]) {
    // Filter before joining so a deleted incarnation cannot seed a recreated project.
    const tomb = tombstones.get(tombstoneKey('projects', project.id));
    if (tomb && tomb.deletedAt >= project.updatedAt) continue;
    const other = result.get(project.id);
    result.set(project.id, other ? mergeProject(other, project) : project);
  }
  return [...result.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function snapshotEquals(a: DataSnapshot, b: DataSnapshot): boolean {
  if (stableStringify(a.tombstones) !== stableStringify(b.tombstones)) return false;
  return DATA_COLLECTIONS.every((collection) => stableStringify(a[collection]) === stableStringify(b[collection]));
}

export interface MergeResult {
  merged: DataSnapshot;
  needsPush: boolean;
}

export function mergeSnapshot(local: DataSnapshot, remote: DataSnapshot): MergeResult {
  const tombstones = mergeTombstones(local.tombstones, remote.tombstones);
  const tombstoneMap = new Map(tombstones.map((t) => [t.key, t]));
  const merged = { tombstones } as DataSnapshot;
  for (const collection of DATA_COLLECTIONS) {
    if (collection === 'projects') {
      merged.projects = mergeProjects(local.projects, remote.projects, tombstoneMap);
      continue;
    }
    const items = mergeItems(
      local[collection] as SyncableItem[],
      remote[collection] as SyncableItem[],
      collection,
      tombstoneMap,
    );
    (merged as unknown as Record<SyncCollection, SyncableItem[]>)[collection] = items;
  }
  return { merged, needsPush: !snapshotEquals(merged, remote) };
}

function sortById<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

export function serializeSnapshot(snapshot: DataSnapshot): Record<string, string> {
  const file = (items: unknown[]) => `${JSON.stringify({ version: 1, items }, null, 2)}\n`;
  const result: Record<string, string> = {};
  for (const collection of DATA_COLLECTIONS) {
    result[DATA_FILES[collection]] = file(sortById(snapshot[collection] as { id: string }[]));
  }
  result[DATA_FILES.tombstones] = file([...snapshot.tombstones].sort((a, b) => a.key.localeCompare(b.key)));
  return result;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readItems<T>(files: Record<string, string | null>, path: string): T[] {
  const raw = files[path];
  if (raw == null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.items)) throw new Error('missing items');
    if (path === DATA_FILES.projects && parsed.version !== undefined && parsed.version !== 1) {
      throw new Error('unsupported projects version');
    }
    return parsed.items as T[];
  } catch {
    throw new SyncError(`远程文件 ${path} 格式错误或已损坏，已中止同步以避免覆盖数据`);
  }
}

function assertItems(
  items: unknown[],
  path: string,
  validate: (item: Record<string, unknown>) => boolean,
): void {
  for (const item of items) {
    if (!isRecord(item) || !validate(item)) {
      throw new SyncError(`远程文件 ${path} 包含无法识别的数据，已中止同步以避免覆盖数据`);
    }
  }
}

export function deserializeSnapshot(files: Record<string, string | null>): DataSnapshot {
  const isItem = (v: Record<string, unknown>) => typeof v.id === 'string' && typeof v.updatedAt === 'number';
  const collections = new Set<string>(DATA_COLLECTIONS);
  const isTombstone = (v: Record<string, unknown>) =>
    typeof v.key === 'string' &&
    typeof v.id === 'string' &&
    typeof v.deletedAt === 'number' &&
    typeof v.collection === 'string' &&
    collections.has(v.collection);

  const snapshot = {} as DataSnapshot;
  for (const collection of DATA_COLLECTIONS) {
    const items = readItems<unknown>(files, DATA_FILES[collection]);
    if (collection === 'projects') assertProjects(items);
    else assertItems(items, DATA_FILES[collection], isItem);
    (snapshot as unknown as Record<SyncCollection, unknown[]>)[collection] = sortById(items as SyncableItem[]);
  }

  const rawTombstones = readItems<unknown>(files, DATA_FILES.tombstones);
  assertItems(rawTombstones, DATA_FILES.tombstones, isTombstone);
  snapshot.tombstones = [...(rawTombstones as Tombstone[])].sort((a, b) => a.key.localeCompare(b.key));
  return snapshot;
}

export function isEmptySnapshot(snapshot: DataSnapshot): boolean {
  if (snapshot.tombstones.length > 0) return false;
  return DATA_COLLECTIONS.every((collection) => snapshot[collection].length === 0);
}

export function emptyRemoteFiles(): Record<string, string | null> {
  const files: Record<string, string | null> = {};
  for (const path of ALL_DATA_PATHS) files[path] = null;
  return files;
}

export { emptySnapshot };
