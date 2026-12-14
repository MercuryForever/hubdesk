export type Priority = 'none' | 'low' | 'medium' | 'high';

export interface Todo {
  id: string;
  title: string;
  done: boolean;
  priority: Priority;
  project: string;
  dueDate?: string;
  createdAt: number;
  updatedAt: number;
  completedAt?: number;
}

export interface Note {
  id: string;
  title: string;
  content: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface Bookmark {
  id: string;
  title: string;
  url: string;
  category: string;
  description: string;
  createdAt: number;
  updatedAt: number;
}

export type SyncCollection = 'todos' | 'notes' | 'bookmarks';

export interface Tombstone {
  key: string;
  collection: SyncCollection;
  id: string;
  deletedAt: number;
}
