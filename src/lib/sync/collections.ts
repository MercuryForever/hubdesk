import type { SyncCollection } from '../types';

export const DATA_COLLECTIONS = [
  'todos',
  'notes',
  'bookmarks',
  'events',
  'assets',
  'projects',
  'projectDocs',
] as const satisfies readonly SyncCollection[];

export const DATA_FILES: Record<SyncCollection | 'tombstones', string> = {
  todos: 'data/todos.json',
  notes: 'data/notes.json',
  bookmarks: 'data/bookmarks.json',
  events: 'data/events.json',
  assets: 'data/assets.json',
  projects: 'data/projects.json',
  projectDocs: 'data/projectDocs.json',
  tombstones: 'data/tombstones.json',
};

export const ALL_DATA_PATHS = Object.values(DATA_FILES);

export const COLLECTION_LABELS: Record<SyncCollection, string> = {
  todos: '待办',
  notes: '笔记',
  bookmarks: '书签',
  events: '日程',
  assets: '素材',
  projects: '项目',
  projectDocs: '项目资料',
};
