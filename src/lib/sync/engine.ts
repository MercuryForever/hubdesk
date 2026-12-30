import { db, tombstoneKey } from '../db';
import type { SyncCollection, Tombstone } from '../types';
import { SyncConflictError, SyncError, type DataSnapshot, type SyncAdapter } from './adapter';
import { suppressNotify } from './events';
import { mergeProjects, mergeSnapshot, stableStringify } from './merge';

interface SyncableItem {
  id: string;
  updatedAt: number;
}

interface ItemOps<T> {
  getAll: () => Promise<T[]>;
  putMany: (items: T[]) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export async function loadLocalSnapshot(): Promise<DataSnapshot> {
  const [todos, notes, bookmarks, events, assets, projects, projectDocs, tombstones] = await Promise.all([
    db.todos.toArray(),
    db.notes.toArray(),
    db.bookmarks.toArray(),
    db.events.toArray(),
    db.assets.toArray(),
    db.projects.toArray(),
    db.projectDocs.toArray(),
    db.tombstones.toArray(),
  ]);
  return { todos, notes, bookmarks, events, assets, projects, projectDocs, tombstones };
}

async function applyItems<T extends SyncableItem>(
  ops: ItemOps<T>,
  mergedItems: T[],
  tombstones: Map<string, Tombstone>,
  collection: SyncCollection,
): Promise<void> {
  const current = await ops.getAll();
  const currentMap = new Map(current.map((item) => [item.id, item]));
  const mergedIds = new Set(mergedItems.map((item) => item.id));

  const toPut: T[] = [];
  for (const item of mergedItems) {
    const cur = currentMap.get(item.id);
    if (!cur) {
      toPut.push(item);
      continue;
    }
    if (stableStringify(cur) === stableStringify(item)) continue;
    // 同步期间本地又改过这条记录：保留较新的本地版本，等下一轮同步再推送
    if (cur.updatedAt > item.updatedAt) continue;
    toPut.push(item);
  }

  const toDelete: string[] = [];
  for (const cur of current) {
    if (mergedIds.has(cur.id)) continue;
    const tomb = tombstones.get(tombstoneKey(collection, cur.id));
    if (tomb && tomb.deletedAt >= cur.updatedAt) toDelete.push(cur.id);
  }

  if (toPut.length > 0) await ops.putMany(toPut);
  for (const id of toDelete) await ops.remove(id);
}

async function applyTombstones(merged: Tombstone[]): Promise<Map<string, Tombstone>> {
  const current = new Map((await db.tombstones.toArray()).map((t) => [t.key, t]));
  const toPut = merged.filter((t) => {
    const cur = current.get(t.key);
    return !cur || t.deletedAt > cur.deletedAt;
  });
  if (toPut.length > 0) await db.tombstones.bulkPut(toPut);
  for (const tomb of toPut) current.set(tomb.key, tomb);
  return current;
}

export async function applySnapshotToLocal(merged: DataSnapshot): Promise<void> {
  await suppressNotify(async () => {
    await db.transaction(
      'rw',
      [db.todos, db.notes, db.bookmarks, db.events, db.assets, db.projects, db.projectDocs, db.tombstones],
      async () => {
      const tombstoneMap = new Map(merged.tombstones.map((t) => [t.key, t]));
      await applyItems(
        {
          getAll: () => db.todos.toArray(),
          putMany: async (items) => {
            await db.todos.bulkPut(items);
          },
          remove: async (id) => {
            await db.todos.delete(id);
          },
        },
        merged.todos,
        tombstoneMap,
        'todos',
      );
      await applyItems(
        {
          getAll: () => db.notes.toArray(),
          putMany: async (items) => {
            await db.notes.bulkPut(items);
          },
          remove: async (id) => {
            await db.notes.delete(id);
          },
        },
        merged.notes,
        tombstoneMap,
        'notes',
      );
      await applyItems(
        {
          getAll: () => db.bookmarks.toArray(),
          putMany: async (items) => {
            await db.bookmarks.bulkPut(items);
          },
          remove: async (id) => {
            await db.bookmarks.delete(id);
          },
        },
        merged.bookmarks,
        tombstoneMap,
        'bookmarks',
      );
      await applyItems(
        {
          getAll: () => db.events.toArray(),
          putMany: async (items) => {
            await db.events.bulkPut(items);
          },
          remove: async (id) => {
            await db.events.delete(id);
          },
        },
        merged.events,
        tombstoneMap,
        'events',
      );
      await applyItems(
        {
          getAll: () => db.assets.toArray(),
          putMany: async (items) => {
            await db.assets.bulkPut(items);
          },
          remove: async (id) => {
            await db.assets.delete(id);
          },
        },
        merged.assets,
        tombstoneMap,
        'assets',
      );
      // A form or milestone may have changed during pull/push, even when its
      // project timestamp is lower than a remote log entry. Join again in the write transaction.
      const currentProjects = await db.projects.toArray();
      const currentTombs = await applyTombstones(merged.tombstones);
      await applyItems(
        {
          getAll: async () => currentProjects,
          putMany: async (items) => {
            await db.projects.bulkPut(items);
          },
          remove: async (id) => {
            await db.projects.delete(id);
          },
        },
        mergeProjects(currentProjects, merged.projects, currentTombs),
        currentTombs,
        'projects',
      );
      await applyItems(
        {
          getAll: () => db.projectDocs.toArray(),
          putMany: async (items) => {
            await db.projectDocs.bulkPut(items);
          },
          remove: async (id) => {
            await db.projectDocs.delete(id);
          },
        },
        // A project deleted during sync also tombstones its docs. Don't reinsert orphaned docs.
        merged.projectDocs.filter((doc) => {
          const tomb = currentTombs.get(tombstoneKey('projectDocs', doc.id));
          return !tomb || tomb.deletedAt < doc.updatedAt;
        }),
        currentTombs,
        'projectDocs',
      );
    });
  });
}

export interface SyncResult {
  pushed: boolean;
  revision: string | null;
}

export async function syncWithAdapter(adapter: SyncAdapter, maxAttempts = 5): Promise<SyncResult> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const local = await loadLocalSnapshot();
    const remote = await adapter.pull();
    const { merged, needsPush } = mergeSnapshot(local, remote.snapshot);
    const hasLocalData =
      merged.todos.length +
        merged.notes.length +
        merged.bookmarks.length +
        merged.events.length +
        merged.assets.length +
        merged.projects.length +
        merged.projectDocs.length +
        merged.tombstones.length >
      0;

    if (!needsPush && (remote.revision !== null || !hasLocalData)) {
      await applySnapshotToLocal(merged);
      return { pushed: false, revision: remote.revision };
    }

    try {
      const result = await adapter.push(merged, remote.revision);
      await applySnapshotToLocal(merged);
      return { pushed: true, revision: result.revision };
    } catch (err) {
      if (err instanceof SyncConflictError) {
        if (attempt < maxAttempts) {
          // 多端/agent 同时写时退避重试，避免连续撞车
          await new Promise((resolve) => setTimeout(resolve, 250 * attempt + Math.random() * 250));
          continue;
        }
        throw new SyncError('远程分支持续冲突，已重试多次仍未成功，请稍后再试');
      }
      throw err;
    }
  }
  throw new SyncError('同步失败：重试次数已用尽');
}
