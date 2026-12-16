export type HealthLevel = 'green' | 'yellow' | 'red';
export type HealthOverride = 'auto' | HealthLevel;

export interface ProjectNode {
  id: string;
  name: string;
  dueDate: string; // YYYY-MM-DD or free short text
  followup: string; // 当前跟进/等待方
  followupUpdatedAt: string; // ISO timestamp
  done: boolean;
}

export interface BoardItem {
  id: string;
  workspaceId: string;
  title: string;
  categoryId: string;
  archived: boolean;
  startDate: string; // YYYY-MM-DD or ''
  ddlDate: string; // YYYY-MM-DD or ''
  statusOverride: HealthOverride;
  needSync: boolean;
  syncSummary: string;
  collapsed: boolean;
  deliverables: string;
  notes: string;
  nodes: ProjectNode[];
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: string;
  workspaceId: string;
  name: string;
  order: number;
}

export interface WorkspaceSnapshot {
  version: 1;
  workspaceId: string;
  categories: Category[];
  boards: BoardItem[];
  updatedAt: string;
}

export interface AiConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface GithubSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  path: string;
  token: string;
}

export type SyncStatus = 'unconfigured' | 'idle' | 'syncing' | 'synced' | 'error';

export interface AiParsedProject {
  title?: string;
  startDate?: string;
  ddlDate?: string;
  needSync?: boolean;
  syncSummary?: string;
  deliverables?: string;
  notes?: string;
  nodes?: Array<{
    name: string;
    dueDate?: string;
    followup?: string;
    done?: boolean;
  }>;
}
