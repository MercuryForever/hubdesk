import Dexie, { type EntityTable } from 'dexie';
import type { Asset, Bookmark, CalendarEvent, Note, SyncCollection, Todo, Tombstone } from './types';

export const db = new Dexie('workdesk') as Dexie & {
  todos: EntityTable<Todo, 'id'>;
  notes: EntityTable<Note, 'id'>;
  bookmarks: EntityTable<Bookmark, 'id'>;
  tombstones: EntityTable<Tombstone, 'key'>;
  events: EntityTable<CalendarEvent, 'id'>;
  assets: EntityTable<Asset, 'id'>;
};

db.version(1).stores({
  todos: 'id, done, project, dueDate, createdAt, updatedAt',
  notes: 'id, updatedAt, *tags',
  bookmarks: 'id, category, createdAt, updatedAt',
});

db.version(2).stores({
  todos: 'id, done, project, dueDate, createdAt, updatedAt',
  notes: 'id, updatedAt, *tags',
  bookmarks: 'id, category, createdAt, updatedAt',
  tombstones: 'key, deletedAt',
});

db.version(3).stores({
  todos: 'id, done, project, dueDate, createdAt, updatedAt',
  notes: 'id, updatedAt, *tags',
  bookmarks: 'id, category, createdAt, updatedAt',
  tombstones: 'key, deletedAt',
  events: 'id, date, updatedAt',
  assets: 'id, type, favorite, updatedAt, *tags',
});

export function uid(): string {
  return crypto.randomUUID();
}

export function tombstoneKey(collection: SyncCollection, id: string): string {
  return `${collection}:${id}`;
}

export async function deleteTodo(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.todos, db.tombstones, async () => {
    const existing = await db.todos.get(id);
    await db.todos.delete(id);
    await db.tombstones.put({
      key: tombstoneKey('todos', id),
      collection: 'todos',
      id,
      deletedAt: Math.max(now, existing?.updatedAt ?? 0),
    });
  });
}

export async function deleteNote(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.notes, db.tombstones, async () => {
    const existing = await db.notes.get(id);
    await db.notes.delete(id);
    await db.tombstones.put({
      key: tombstoneKey('notes', id),
      collection: 'notes',
      id,
      deletedAt: Math.max(now, existing?.updatedAt ?? 0),
    });
  });
}

export async function deleteBookmark(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.bookmarks, db.tombstones, async () => {
    const existing = await db.bookmarks.get(id);
    await db.bookmarks.delete(id);
    await db.tombstones.put({
      key: tombstoneKey('bookmarks', id),
      collection: 'bookmarks',
      id,
      deletedAt: Math.max(now, existing?.updatedAt ?? 0),
    });
  });
}

export async function deleteEvent(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.events, db.tombstones, async () => {
    const existing = await db.events.get(id);
    await db.events.delete(id);
    await db.tombstones.put({
      key: tombstoneKey('events', id),
      collection: 'events',
      id,
      deletedAt: Math.max(now, existing?.updatedAt ?? 0),
    });
  });
}

export async function deleteAsset(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.assets, db.tombstones, async () => {
    const existing = await db.assets.get(id);
    await db.assets.delete(id);
    await db.tombstones.put({
      key: tombstoneKey('assets', id),
      collection: 'assets',
      id,
      deletedAt: Math.max(now, existing?.updatedAt ?? 0),
    });
  });
}
