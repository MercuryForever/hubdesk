import { tombstoneKey } from '../db';
import type { SyncCollection, Tombstone } from '../types';
import { emptySnapshot, SyncError, type DataSnapshot } from './adapter';

export const DATA_FILES = {
  todos: 'data/todos.json',
  notes: 'data/notes.json',
  bookmarks: 'data/bookmarks.json',
  events: 'data/events.json',
  assets: 'data/assets.json',
  tombstones: 'data/tombstones.json',
} as const;

export const ALL_DATA_PATHS = Object.values(DATA_FILES);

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

function snapshotEquals(a: DataSnapshot, b: DataSnapshot): boolean {
  return (
    stableStringify(a.todos) === stableStringify(b.todos) &&
    stableStringify(a.notes) === stableStringify(b.notes) &&
    stableStringify(a.bookmarks) === stableStringify(b.bookmarks) &&
    stableStringify(a.events) === stableStringify(b.events) &&
    stableStringify(a.assets) === stableStringify(b.assets) &&
    stableStringify(a.tombstones) === stableStringify(b.tombstones)
  );
}

export interface MergeResult {
  merged: DataSnapshot;
  needsPush: boolean;
}

export function mergeSnapshot(local: DataSnapshot, remote: DataSnapshot): MergeResult {
  const tombstones = mergeTombstones(local.tombstones, remote.tombstones);
  const tombstoneMap = new Map(tombstones.map((t) => [t.key, t]));
  const merged: DataSnapshot = {
    todos: mergeItems(local.todos, remote.todos, 'todos', tombstoneMap),
    notes: mergeItems(local.notes, remote.notes, 'notes', tombstoneMap),
    bookmarks: mergeItems(local.bookmarks, remote.bookmarks, 'bookmarks', tombstoneMap),
    events: mergeItems(local.events, remote.events, 'events', tombstoneMap),
    assets: mergeItems(local.assets, remote.assets, 'assets', tombstoneMap),
    tombstones,
  };
  return { merged, needsPush: !snapshotEquals(merged, remote) };
}

function sortById<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

export function serializeSnapshot(snapshot: DataSnapshot): Record<string, string> {
  const file = (items: unknown[]) => `${JSON.stringify({ version: 1, items }, null, 2)}\n`;
  return {
    [DATA_FILES.todos]: file(sortById(snapshot.todos)),
    [DATA_FILES.notes]: file(sortById(snapshot.notes)),
    [DATA_FILES.bookmarks]: file(sortById(snapshot.bookmarks)),
    [DATA_FILES.events]: file(sortById(snapshot.events)),
    [DATA_FILES.assets]: file(sortById(snapshot.assets)),
    [DATA_FILES.tombstones]: file([...snapshot.tombstones].sort((a, b) => a.key.localeCompare(b.key))),
  };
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
  const rawTodos = readItems<unknown>(files, DATA_FILES.todos);
  const rawNotes = readItems<unknown>(files, DATA_FILES.notes);
  const rawBookmarks = readItems<unknown>(files, DATA_FILES.bookmarks);
  const rawEvents = readItems<unknown>(files, DATA_FILES.events);
  const rawAssets = readItems<unknown>(files, DATA_FILES.assets);
  const rawTombstones = readItems<unknown>(files, DATA_FILES.tombstones);

  const isItem = (v: Record<string, unknown>) => typeof v.id === 'string' && typeof v.updatedAt === 'number';
  const collections = new Set(['todos', 'notes', 'bookmarks', 'events', 'assets']);
  const isTombstone = (v: Record<string, unknown>) =>
    typeof v.key === 'string' &&
    typeof v.id === 'string' &&
    typeof v.deletedAt === 'number' &&
    typeof v.collection === 'string' &&
    collections.has(v.collection);

  assertItems(rawTodos, DATA_FILES.todos, isItem);
  assertItems(rawNotes, DATA_FILES.notes, isItem);
  assertItems(rawBookmarks, DATA_FILES.bookmarks, isItem);
  assertItems(rawEvents, DATA_FILES.events, isItem);
  assertItems(rawAssets, DATA_FILES.assets, isItem);
  assertItems(rawTombstones, DATA_FILES.tombstones, isTombstone);

  const snapshot = {
    todos: rawTodos as DataSnapshot['todos'],
    notes: rawNotes as DataSnapshot['notes'],
    bookmarks: rawBookmarks as DataSnapshot['bookmarks'],
    events: rawEvents as DataSnapshot['events'],
    assets: rawAssets as DataSnapshot['assets'],
    tombstones: rawTombstones as DataSnapshot['tombstones'],
  };
  return {
    todos: sortById(snapshot.todos),
    notes: sortById(snapshot.notes),
    bookmarks: sortById(snapshot.bookmarks),
    events: sortById(snapshot.events),
    assets: sortById(snapshot.assets),
    tombstones: [...snapshot.tombstones].sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export function isEmptySnapshot(snapshot: DataSnapshot): boolean {
  return (
    snapshot.todos.length === 0 &&
    snapshot.notes.length === 0 &&
    snapshot.bookmarks.length === 0 &&
    snapshot.events.length === 0 &&
    snapshot.assets.length === 0 &&
    snapshot.tombstones.length === 0
  );
}

export function emptyRemoteFiles(): Record<string, string | null> {
  const files: Record<string, string | null> = {};
  for (const path of ALL_DATA_PATHS) files[path] = null;
  return files;
}

export { emptySnapshot };
