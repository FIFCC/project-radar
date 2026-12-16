import type { GithubSyncConfig, WorkspaceSnapshot } from '../types/board';
import { parseBackupJson } from './storage';

const API_BASE = 'https://api.github.com';

function encodeBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function decodeBase64Utf8(base64: string): string {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function buildHeaders(token: string): HeadersInit {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token.trim()}`,
    'X-GitHub-Api-Version': '2022-11-28',
    'Content-Type': 'application/json'
  };
}

function buildContentUrl(config: GithubSyncConfig, includeRef = false): string {
  const owner = encodeURIComponent(config.owner.trim());
  const repo = encodeURIComponent(config.repo.trim());
  const cleanPath = config.path.trim().replace(/^\/+/, '') || 'workspace.json';
  const encodedPath = cleanPath.split('/').map(encodeURIComponent).join('/');
  const base = `${API_BASE}/repos/${owner}/${repo}/contents/${encodedPath}`;
  if (includeRef && config.branch.trim()) {
    return `${base}?ref=${encodeURIComponent(config.branch.trim())}&t=${Date.now()}`;
  }
  return base;
}

export function isGithubSyncConfigured(config: GithubSyncConfig): boolean {
  return Boolean(config.owner.trim() && config.repo.trim() && config.token.trim());
}

export interface GithubPullResult {
  exists: boolean;
  sha: string | null;
  snapshot: WorkspaceSnapshot | null;
}

export async function pullWorkspaceFromGithub(
  config: GithubSyncConfig
): Promise<GithubPullResult> {
  if (!isGithubSyncConfigured(config)) {
    throw new Error('请先填写 GitHub 同步配置与 Token');
  }

  const res = await fetch(buildContentUrl(config, true), {
    method: 'GET',
    headers: buildHeaders(config.token),
    cache: 'no-store'
  });

  if (res.status === 404) {
    return { exists: false, sha: null, snapshot: null };
  }
  if (res.status === 401) {
    throw new Error('Token 无效或已过期，请检查 GitHub Token');
  }
  if (res.status === 403) {
    throw new Error('权限不足：请确保该 Token 拥有目标私有仓库的 Contents 读写权限');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`拉取失败 (${res.status})：${text.slice(0, 120) || res.statusText}`);
  }

  const data = (await res.json()) as { sha?: string; content?: string };
  if (!data.content || !data.sha) {
    throw new Error('云端数据文件格式异常');
  }

  const jsonStr = decodeBase64Utf8(data.content);
  const snapshot = parseBackupJson(jsonStr);
  return { exists: true, sha: data.sha, snapshot };
}

export async function pushWorkspaceToGithub(
  config: GithubSyncConfig,
  snapshot: WorkspaceSnapshot,
  knownSha: string | null
): Promise<{ sha: string }> {
  if (!isGithubSyncConfigured(config)) {
    throw new Error('请先填写 GitHub 同步配置与 Token');
  }

  const body: Record<string, string> = {
    message: `sync: ${new Date().toISOString()}`,
    content: encodeBase64Utf8(JSON.stringify(snapshot, null, 2)),
    branch: config.branch.trim() || 'main'
  };
  if (knownSha) {
    body.sha = knownSha;
  }

  const res = await fetch(buildContentUrl(config, false), {
    method: 'PUT',
    headers: buildHeaders(config.token),
    body: JSON.stringify(body)
  });

  if (res.status === 401) {
    throw new Error('Token 无效或已过期');
  }
  if (res.status === 403) {
    throw new Error('写入被拒绝：请确保 Token 已勾选目标仓库的 Contents Read & Write');
  }
  if (res.status === 409 || res.status === 422) {
    const err = new Error('CONFLICT');
    err.name = 'SyncConflictError';
    throw err;
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`上传失败 (${res.status})：${text.slice(0, 120) || res.statusText}`);
  }

  const data = (await res.json()) as { content?: { sha?: string } };
  return { sha: data.content?.sha || '' };
}

export interface SmartSyncOutcome {
  action: 'pulled' | 'pushed' | 'noop';
  sha: string | null;
  snapshot?: WorkspaceSnapshot;
}

/**
 * 智能双向同步（防静默覆盖）：
 * - pull 模式（打开、切回、定时检查）：对比远端 SHA 与 updatedAt；云端为空时自动推送本地初始化。
 * - push 模式（本地编辑 1.5s 防抖触发）：带 SHA 提交；若遇 409 冲突则先拉取最新再按 updatedAt 决策。
 */
export async function smartSyncWithGithub(
  config: GithubSyncConfig,
  localSnapshot: WorkspaceSnapshot,
  lastSyncedSha: string | null,
  hasUnsyncedLocalChanges: boolean,
  mode: 'pull' | 'push'
): Promise<SmartSyncOutcome> {
  if (mode === 'pull') {
    const pulled = await pullWorkspaceFromGithub(config);
    if (!pulled.exists || !pulled.snapshot) {
      const pushed = await pushWorkspaceToGithub(config, localSnapshot, null);
      return { action: 'pushed', sha: pushed.sha };
    }

    if (pulled.sha === lastSyncedSha) {
      if (hasUnsyncedLocalChanges) {
        const pushed = await pushWorkspaceToGithub(config, localSnapshot, pulled.sha);
        return { action: 'pushed', sha: pushed.sha };
      }
      return { action: 'noop', sha: pulled.sha };
    }

    const remoteTime = Date.parse(pulled.snapshot.updatedAt || '') || 0;
    const localTime = Date.parse(localSnapshot.updatedAt || '') || 0;

    if (!hasUnsyncedLocalChanges || remoteTime >= localTime) {
      return { action: 'pulled', sha: pulled.sha, snapshot: pulled.snapshot };
    }

    const pushed = await pushWorkspaceToGithub(config, localSnapshot, pulled.sha);
    return { action: 'pushed', sha: pushed.sha };
  }

  // mode === 'push'
  try {
    let shaToUse = lastSyncedSha;
    if (!shaToUse) {
      const check = await pullWorkspaceFromGithub(config);
      if (check.exists && check.snapshot) {
        const remoteTime = Date.parse(check.snapshot.updatedAt || '') || 0;
        const localTime = Date.parse(localSnapshot.updatedAt || '') || 0;
        if (remoteTime > localTime && !hasUnsyncedLocalChanges) {
          return { action: 'pulled', sha: check.sha, snapshot: check.snapshot };
        }
        shaToUse = check.sha;
      }
    }
    const pushed = await pushWorkspaceToGithub(config, localSnapshot, shaToUse);
    return { action: 'pushed', sha: pushed.sha };
  } catch (err) {
    if (err instanceof Error && err.name === 'SyncConflictError') {
      const latest = await pullWorkspaceFromGithub(config);
      if (!latest.exists || !latest.snapshot) {
        const retried = await pushWorkspaceToGithub(config, localSnapshot, null);
        return { action: 'pushed', sha: retried.sha };
      }
      const remoteTime = Date.parse(latest.snapshot.updatedAt || '') || 0;
      const localTime = Date.parse(localSnapshot.updatedAt || '') || 0;
      if (localTime >= remoteTime) {
        const retried = await pushWorkspaceToGithub(config, localSnapshot, latest.sha);
        return { action: 'pushed', sha: retried.sha };
      }
      return { action: 'pulled', sha: latest.sha, snapshot: latest.snapshot };
    }
    throw err;
  }
}
