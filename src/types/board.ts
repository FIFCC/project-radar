export type HealthLevel = 'green' | 'yellow' | 'red';
export type HealthOverride = 'auto' | HealthLevel;

export interface SubNode {
  id: string;
  name: string;
  done: boolean;
  dueDate?: string; // YYYY-MM-DD or ''
  followup?: string;
  followupUpdatedAt?: string;
  needWatch?: boolean;
  needSync?: boolean;
}

export interface QuickTask {
  id: string;
  title: string;
  done: boolean;
  dueDate?: string; // YYYY-MM-DD or ''
  followup?: string;
  followupUpdatedAt?: string;
  needWatch?: boolean;
  needSync?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectNode {
  id: string;
  name: string;
  dueDate: string; // YYYY-MM-DD or ''
  followup: string; // 当前跟进/等待方
  followupUpdatedAt: string; // ISO timestamp
  done: boolean;
  needWatch?: boolean;
  needSync?: boolean;
  subNodes?: SubNode[];
}

export type RecurrenceFrequency = 'none' | 'weekly' | 'monthly' | 'quarterly';

export interface RecurrenceRule {
  frequency: RecurrenceFrequency;
  dayOfMonth?: number; // 1-31 for monthly / quarterly
  dayOfWeek?: number; // 1(周一)-7(周日) for weekly
  remindDaysBefore?: number; // 提前几天开始提醒（默认 3 天）
}

export type AttachmentCategory = 'contract' | 'deliverable' | 'other';

/** 附件元数据（随 JSON 双端同步；PDF/图片原件二进制仅保留在当前设备本机 IndexedDB） */
export interface ProjectAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  category: AttachmentCategory;
  addedAt: string;
  pageCount?: number;
  summary?: string;
}

/** 固定沉淀在项目详情里的合同/资料核心信息栏（双端同步、可随时编辑） */
export interface ContractInfo {
  counterparty: string; // 合作方 / 甲方 / 乙方
  summary: string; // 合作概述 / 核心标的
  keyDates: string; // 关键时间约定与里程碑
  paymentTerms: string; // 付款条件 / 比例 / 开票节点
  deliverablesSummary: string; // 交付物与验收标准
  risksAndNotes: string; // 违约风险、保密与特别约束
  sourceFileName?: string;
  updatedAt?: string;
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
  recurrence?: RecurrenceRule;
  needSync: boolean;
  syncSummary: string;
  collapsed: boolean;
  deliverables: string;
  notes: string;
  contractInfo?: ContractInfo;
  attachments?: ProjectAttachment[];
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
  quickTasks?: QuickTask[];
  quickTasksCollapsed?: boolean;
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
    subNodes?: Array<{ name: string; done?: boolean }>;
  }>;
}

export interface DocumentAiResult {
  fileSummary: string;
  contractInfo: ContractInfo;
  suggestedTitle?: string;
  suggestedStartDate?: string;
  suggestedDdlDate?: string;
  suggestedDeliverables?: string;
  suggestedNotes?: string;
  suggestedNodes?: Array<{
    name: string;
    dueDate?: string;
    followup?: string;
    subNodes?: Array<{ name: string }>;
  }>;
}
