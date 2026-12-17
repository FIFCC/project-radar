import type { AiConfig, BoardItem, Category, GithubSyncConfig, WorkspaceSnapshot } from '../types/board';

const WORKSPACE_STORAGE_KEY = 'project_radar_workspace_v1';
const AI_CONFIG_STORAGE_KEY = 'project_radar_ai_config_v1';
const GITHUB_SYNC_CONFIG_KEY = 'project_radar_github_sync_v1';
const GITHUB_SYNC_SHA_KEY = 'project_radar_github_sync_sha_v1';
const DEFAULT_WORKSPACE_ID = 'local-personal';

function ymdOffset(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function isoOffset(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return d.toISOString();
}

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createSeedSnapshot(): WorkspaceSnapshot {
  const categories: Category[] = [
    { id: 'cat_client', workspaceId: DEFAULT_WORKSPACE_ID, name: '客户交付', order: 0 },
    { id: 'cat_internal', workspaceId: DEFAULT_WORKSPACE_ID, name: '内部事务', order: 1 },
    { id: 'cat_compliance', workspaceId: DEFAULT_WORKSPACE_ID, name: '合规财务', order: 2 }
  ];

  const boards: BoardItem[] = [
    {
      id: 'b_demo_1',
      workspaceId: DEFAULT_WORKSPACE_ID,
      title: 'A 客户官网改版上线',
      categoryId: 'cat_client',
      archived: false,
      startDate: ymdOffset(-25),
      ddlDate: ymdOffset(1),
      statusOverride: 'auto',
      needSync: true,
      syncSummary: '法务审批已等 4 天，确认进展后同步研发上线窗口',
      collapsed: false,
      deliverables: '正式版测试验收报告、隐私条款合规确认函、尾款结算单',
      notes: '对接人张经理通常下午回复较快；上线窗口避开周五晚间。',
      createdAt: isoOffset(-25),
      updatedAt: isoOffset(-1),
      nodes: [
        { id: 'n_1', name: '合同签订与立项', dueDate: ymdOffset(-20), followup: '', followupUpdatedAt: isoOffset(-20), done: true },
        { id: 'n_2', name: '原型与设计稿确认', dueDate: ymdOffset(-10), followup: '', followupUpdatedAt: isoOffset(-10), done: true },
        { id: 'n_3', name: '联调与法务合规验收', dueDate: ymdOffset(1), followup: '等客户法务', followupUpdatedAt: isoOffset(-4), done: false },
        { id: 'n_4', name: '正式上线与尾款结算', dueDate: ymdOffset(5), followup: '', followupUpdatedAt: isoOffset(-4), done: false }
      ]
    },
    {
      id: 'b_demo_2',
      workspaceId: DEFAULT_WORKSPACE_ID,
      title: 'B 季度合规审计对接',
      categoryId: 'cat_compliance',
      archived: false,
      startDate: ymdOffset(-14),
      ddlDate: ymdOffset(3),
      statusOverride: 'auto',
      needSync: false,
      syncSummary: '',
      collapsed: false,
      deliverables: '签核版审计台账包、正式提交回执',
      notes: '老板签字前附一页纸摘要，不要直接发大压缩包。',
      createdAt: isoOffset(-14),
      updatedAt: isoOffset(-2),
      nodes: [
        { id: 'n_21', name: '各部门台账收集', dueDate: ymdOffset(-6), followup: '', followupUpdatedAt: isoOffset(-6), done: true },
        { id: 'n_22', name: '内部初审与老板签核', dueDate: ymdOffset(1), followup: '等老板审批', followupUpdatedAt: isoOffset(-2), done: false },
        { id: 'n_23', name: '提交审计方响应问询', dueDate: ymdOffset(3), followup: '', followupUpdatedAt: isoOffset(-2), done: false }
      ]
    },
    {
      id: 'b_demo_3',
      workspaceId: DEFAULT_WORKSPACE_ID,
      title: 'D 智慧园区二期报价',
      categoryId: 'cat_client',
      archived: false,
      startDate: ymdOffset(-10),
      ddlDate: ymdOffset(3),
      statusOverride: 'auto',
      needSync: true,
      syncSummary: '研发老陈明早出工期，拿到后同步给商务定报价',
      collapsed: true,
      deliverables: '需求边界清单、技术人天测算表、正式报价单',
      notes: '硬件采购部分不含在本次软件报价内，发报价时需特别注明。',
      createdAt: isoOffset(-10),
      updatedAt: isoOffset(-3),
      nodes: [
        { id: 'n_31', name: '需求边界澄清', dueDate: ymdOffset(-5), followup: '', followupUpdatedAt: isoOffset(-5), done: true },
        { id: 'n_32', name: '技术方案与工期测算', dueDate: ymdOffset(1), followup: '等研发老陈', followupUpdatedAt: isoOffset(-3), done: false },
        { id: 'n_33', name: '商务报价与发标书', dueDate: ymdOffset(3), followup: '', followupUpdatedAt: isoOffset(-3), done: false }
      ]
    },
    {
      id: 'b_demo_4',
      workspaceId: DEFAULT_WORKSPACE_ID,
      title: 'C 内部协同工具采购',
      categoryId: 'cat_internal',
      archived: false,
      startDate: ymdOffset(-5),
      ddlDate: ymdOffset(18),
      statusOverride: 'auto',
      needSync: false,
      syncSummary: '',
      collapsed: true,
      deliverables: '3 家供应商对比表、账号开通指引',
      notes: '周期较充裕，优先试用 Mac 与 iPhone 同步体验。',
      createdAt: isoOffset(-5),
      updatedAt: isoOffset(-1),
      nodes: [
        { id: 'n_41', name: '供应商选型调研', dueDate: ymdOffset(5), followup: '内部推进中', followupUpdatedAt: isoOffset(-1), done: false },
        { id: 'n_42', name: '比价与采购审批', dueDate: ymdOffset(12), followup: '', followupUpdatedAt: isoOffset(-1), done: false },
        { id: 'n_43', name: '开通账号与团队培训', dueDate: ymdOffset(18), followup: '', followupUpdatedAt: isoOffset(-1), done: false }
      ]
    },
    {
      id: 'b_demo_arch',
      workspaceId: DEFAULT_WORKSPACE_ID,
      title: '展厅大屏一期交付项目',
      categoryId: 'cat_client',
      archived: true,
      startDate: ymdOffset(-50),
      ddlDate: ymdOffset(-15),
      statusOverride: 'auto',
      needSync: false,
      syncSummary: '',
      collapsed: false,
      deliverables: '验收单、操作培训视频、尾款到账凭证',
      notes: '已顺利回款归档，二期复购可直接参考本案报价。',
      createdAt: isoOffset(-50),
      updatedAt: isoOffset(-15),
      nodes: [
        { id: 'n_a1', name: '需求确认与签约', dueDate: ymdOffset(-40), followup: '', followupUpdatedAt: isoOffset(-40), done: true },
        { id: 'n_a2', name: '现场部署与验收', dueDate: ymdOffset(-20), followup: '', followupUpdatedAt: isoOffset(-20), done: true },
        { id: 'n_a3', name: '尾款结算', dueDate: ymdOffset(-15), followup: '', followupUpdatedAt: isoOffset(-15), done: true }
      ]
    }
  ];

  return {
    version: 1,
    workspaceId: DEFAULT_WORKSPACE_ID,
    categories,
    boards,
    quickTasks: [],
    quickTasksCollapsed: false,
    updatedAt: new Date().toISOString()
  };
}

export function createEmptySnapshot(): WorkspaceSnapshot {
  return {
    version: 1,
    workspaceId: DEFAULT_WORKSPACE_ID,
    categories: [
      { id: 'cat_default', workspaceId: DEFAULT_WORKSPACE_ID, name: '默认项目', order: 0 }
    ],
    boards: [],
    quickTasks: [],
    quickTasksCollapsed: false,
    updatedAt: new Date().toISOString()
  };
}

/**
 * 存储层接口：V1 默认使用本地 LocalStorage，
 * V2 接入 Supabase 云端同步与团队看板时只需替换此适配器实现，UI 层零改动。
 */
export interface StorageAdapter {
  loadWorkspace(): WorkspaceSnapshot;
  saveWorkspace(snapshot: WorkspaceSnapshot): void;
  loadAiConfig(): AiConfig;
  saveAiConfig(config: AiConfig): void;
  loadGithubSyncConfig(): GithubSyncConfig;
  saveGithubSyncConfig(config: GithubSyncConfig): void;
  loadLastSyncedSha(): string | null;
  saveLastSyncedSha(sha: string | null): void;
}

export const localStorageAdapter: StorageAdapter = {
  loadWorkspace(): WorkspaceSnapshot {
    try {
      const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
      if (!raw) {
        const seed = createSeedSnapshot();
        localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(seed));
        return seed;
      }
      const parsed = JSON.parse(raw) as WorkspaceSnapshot;
      if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.boards)) {
        return createSeedSnapshot();
      }
      return parsed;
    } catch {
      return createSeedSnapshot();
    }
  },

  saveWorkspace(snapshot: WorkspaceSnapshot): void {
    try {
      localStorage.setItem(
        WORKSPACE_STORAGE_KEY,
        JSON.stringify({ ...snapshot, updatedAt: snapshot.updatedAt || new Date().toISOString() })
      );
    } catch {
      // ignore quota errors
    }
  },

  loadAiConfig(): AiConfig {
    try {
      const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
      if (raw) {
        return JSON.parse(raw) as AiConfig;
      }
    } catch {
      // ignore
    }
    return {
      provider: 'deepseek',
      baseUrl: 'https://api.deepseek.com/v1',
      apiKey: '',
      model: 'deepseek-chat'
    };
  },

  saveAiConfig(config: AiConfig): void {
    try {
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(config));
    } catch {
      // ignore
    }
  },

  loadGithubSyncConfig(): GithubSyncConfig {
    try {
      const raw = localStorage.getItem(GITHUB_SYNC_CONFIG_KEY);
      if (raw) {
        return JSON.parse(raw) as GithubSyncConfig;
      }
    } catch {
      // ignore
    }
    return {
      owner: 'FIFCC',
      repo: 'project-radar-data',
      branch: 'main',
      path: 'workspace.json',
      token: ''
    };
  },

  saveGithubSyncConfig(config: GithubSyncConfig): void {
    try {
      localStorage.setItem(GITHUB_SYNC_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // ignore
    }
  },

  loadLastSyncedSha(): string | null {
    try {
      return localStorage.getItem(GITHUB_SYNC_SHA_KEY);
    } catch {
      return null;
    }
  },

  saveLastSyncedSha(sha: string | null): void {
    try {
      if (sha) localStorage.setItem(GITHUB_SYNC_SHA_KEY, sha);
      else localStorage.removeItem(GITHUB_SYNC_SHA_KEY);
    } catch {
      // ignore
    }
  }
};

export function parseBackupJson(rawText: string): WorkspaceSnapshot {
  const parsed = JSON.parse(rawText) as Partial<WorkspaceSnapshot>;
  if (!parsed || !Array.isArray(parsed.categories) || !Array.isArray(parsed.boards)) {
    throw new Error('备份文件格式不正确，缺少 categories 或 boards 字段');
  }
  return {
    version: 1,
    workspaceId: parsed.workspaceId || DEFAULT_WORKSPACE_ID,
    categories: parsed.categories,
    boards: parsed.boards,
    quickTasks: Array.isArray(parsed.quickTasks) ? parsed.quickTasks : [],
    quickTasksCollapsed: Boolean(parsed.quickTasksCollapsed),
    updatedAt: new Date().toISOString()
  };
}
