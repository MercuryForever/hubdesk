import Dexie, { type EntityTable } from 'dexie';
import type { Bookmark, Note, SyncCollection, Todo, Tombstone } from './types';

export const db = new Dexie('workdesk') as Dexie & {
  todos: EntityTable<Todo, 'id'>;
  notes: EntityTable<Note, 'id'>;
  bookmarks: EntityTable<Bookmark, 'id'>;
  tombstones: EntityTable<Tombstone, 'key'>;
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
