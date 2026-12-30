import Dexie, { type EntityTable } from 'dexie';
import type { Asset, Bookmark, CalendarEvent, Note, Project, ProjectDoc, SyncCollection, Todo, Tombstone } from './types';

export const db = new Dexie('workdesk') as Dexie & {
  todos: EntityTable<Todo, 'id'>;
  notes: EntityTable<Note, 'id'>;
  bookmarks: EntityTable<Bookmark, 'id'>;
  tombstones: EntityTable<Tombstone, 'key'>;
  events: EntityTable<CalendarEvent, 'id'>;
  assets: EntityTable<Asset, 'id'>;
  projects: EntityTable<Project, 'id'>;
  projectDocs: EntityTable<ProjectDoc, 'id'>;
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

db.version(4).stores({
  todos: 'id, done, project, dueDate, createdAt, updatedAt',
  notes: 'id, updatedAt, *tags',
  bookmarks: 'id, category, createdAt, updatedAt',
  tombstones: 'key, deletedAt',
  events: 'id, date, updatedAt',
  assets: 'id, type, favorite, updatedAt, *tags',
  projects: 'id, slug, updatedAt',
  projectDocs: 'id, projectId, kind, updatedAt, *tags',
});

export function uid(): string {
  return crypto.randomUUID();
}

export function tombstoneKey(collection: SyncCollection, id: string): string {
  return `${collection}:${id}`;
}

export async function toggleTodo(id: string): Promise<void> {
  await db.todos.where('id').equals(id).modify((item) => {
    item.done = !item.done;
    item.updatedAt = Date.now();
    if (item.done) item.completedAt = item.updatedAt;
    else delete item.completedAt;
  });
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

export async function deleteProjectDoc(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.projectDocs, db.tombstones, async () => {
    const existing = await db.projectDocs.get(id);
    await db.projectDocs.delete(id);
    await db.tombstones.put({
      key: tombstoneKey('projectDocs', id),
      collection: 'projectDocs',
      id,
      deletedAt: Math.max(now, existing?.updatedAt ?? 0),
    });
  });
}

export async function deleteProject(id: string): Promise<void> {
  const now = Date.now();
  await db.transaction('rw', db.projects, db.projectDocs, db.tombstones, async () => {
    const project = await db.projects.get(id);
    const docs = await db.projectDocs.where('projectId').equals(id).toArray();
    await db.projectDocs.bulkDelete(docs.map((d) => d.id));
    await db.projects.delete(id);
    const tombstones = [
      ...docs.map((d) => ({
        key: tombstoneKey('projectDocs', d.id),
        collection: 'projectDocs' as const,
        id: d.id,
        deletedAt: Math.max(now, d.updatedAt),
      })),
      ...(project
        ? [
            {
              key: tombstoneKey('projects', project.id),
              collection: 'projects' as const,
              id: project.id,
              deletedAt: Math.max(now, project.updatedAt),
            },
          ]
        : []),
    ];
    if (tombstones.length > 0) await db.tombstones.bulkPut(tombstones);
  });
}
