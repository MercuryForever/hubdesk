import type { Asset, Bookmark, CalendarEvent, Note, Project, ProjectDoc, Todo, Tombstone } from '../types';

export interface DataSnapshot {
  todos: Todo[];
  notes: Note[];
  bookmarks: Bookmark[];
  events: CalendarEvent[];
  assets: Asset[];
  projects: Project[];
  projectDocs: ProjectDoc[];
  tombstones: Tombstone[];
}

export interface SyncConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
  autoSync: boolean;
}

export interface PullResult {
  revision: string | null;
  snapshot: DataSnapshot;
}

export interface RepoInfo {
  fullName: string;
  private: boolean;
  defaultBranch: string;
}

export interface SyncAdapter {
  readonly id: string;
  verify(): Promise<RepoInfo>;
  pull(): Promise<PullResult>;
  /** 轻量探活：远端是否有新版本。返回 false 表示无变化，可跳过完整同步。 */
  probe?(): Promise<boolean>;
  push(snapshot: DataSnapshot, baseRevision: string | null): Promise<{ revision: string }>;
}

export class SyncError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncError';
  }
}

export class SyncConflictError extends Error {
  constructor(message = '远程数据已更新，发生冲突') {
    super(message);
    this.name = 'SyncConflictError';
  }
}

export function emptySnapshot(): DataSnapshot {
  return {
    todos: [],
    notes: [],
    bookmarks: [],
    events: [],
    assets: [],
    projects: [],
    projectDocs: [],
    tombstones: [],
  };
}
