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

export type EventColor = 'indigo' | 'emerald' | 'amber' | 'rose' | 'sky' | 'violet';

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  startTime?: string;
  endTime?: string;
  description: string;
  color: EventColor;
  createdAt: number;
  updatedAt: number;
}

export type AssetType = 'snippet' | 'prompt' | 'template' | 'command' | 'other';

export interface Asset {
  id: string;
  title: string;
  type: AssetType;
  language: string;
  content: string;
  tags: string[];
  favorite: boolean;
  createdAt: number;
  updatedAt: number;
}

export type ProjectDocKind = 'readme' | 'plan' | 'status' | 'note' | 'log';

export interface Project {
  id: string;
  slug: string;
  name: string;
  description: string;
  repoUrl: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ProjectDoc {
  id: string;
  projectId: string;
  kind: ProjectDocKind;
  title: string;
  content: string;
  source: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export type SyncCollection = 'todos' | 'notes' | 'bookmarks' | 'events' | 'assets' | 'projects' | 'projectDocs';

export interface Tombstone {
  key: string;
  collection: SyncCollection;
  id: string;
  deletedAt: number;
}
