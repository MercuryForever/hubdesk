import Dexie, { type EntityTable } from 'dexie';
import type { Bookmark, Note, Todo } from './types';

export const db = new Dexie('workdesk') as Dexie & {
  todos: EntityTable<Todo, 'id'>;
  notes: EntityTable<Note, 'id'>;
  bookmarks: EntityTable<Bookmark, 'id'>;
};

db.version(1).stores({
  todos: 'id, done, project, dueDate, createdAt, updatedAt',
  notes: 'id, updatedAt, *tags',
  bookmarks: 'id, category, createdAt, updatedAt',
});

export function uid(): string {
  return crypto.randomUUID();
}
