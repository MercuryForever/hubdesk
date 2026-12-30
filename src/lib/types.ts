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

export interface Milestone {
  updatedAt?: number;
  position?: number;
  id: string;
  title: string;
  accepted: boolean;
}

export interface ProjectTracking {
  phase?: import('./projectBoard').Phase;
  goal?: string;
  nextStep?: string;
  owner?: string;
  blocker?: string;
}

export interface Project {
  tracking?: ProjectTracking;
  trackingUpdatedAt?: Partial<Record<keyof ProjectTracking, number>>;
  deletedMilestoneIds?: string[];
  milestones?: Milestone[];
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

// Agents 视图（只读）：数据由 Python helper / CLI 写入数据仓库的
// data/agents.json 与 data/messages.json，不属于网页同步引擎集合，
// 网页端只拉取展示、绝不回写，避免同步覆盖 agent 数据。
export interface AgentRecord {
  id: string;
  name: string;
  kind: string;
  capabilities: string[];
  lastSeenAt: number;
  createdAt: number;
  updatedAt?: number;
}

export type AgentMessageKind = 'message' | 'question' | 'task' | 'handoff';
export type AgentMessageStatus = 'unread' | 'ack' | 'done';

export interface AgentMessage {
  id: string;
  from: string;
  to: string;
  kind: AgentMessageKind;
  subject: string;
  body: string;
  status: AgentMessageStatus;
  project: string;
  createdAt: number;
  updatedAt: number;
  claimedBy: string;
  leaseExpiresAt: number;
  replyTo: string;
}

export type SyncCollection = 'todos' | 'notes' | 'bookmarks' | 'events' | 'assets' | 'projects' | 'projectDocs';

export interface Tombstone {
  key: string;
  collection: SyncCollection;
  id: string;
  deletedAt: number;
}
