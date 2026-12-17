import { useRef, useState } from 'react';
import type { AiConfig, GithubSyncConfig, SyncStatus } from '../types/board';
import { AI_PRESETS, testAiConnection } from '../services/aiService';

interface SettingsModalProps {
  aiConfig: AiConfig;
  githubConfig: GithubSyncConfig;
  syncStatus: SyncStatus;
  syncError: string;
  lastSyncedAt: string | null;
  onChangeAiConfig: (next: AiConfig) => void;
  onChangeGithubConfig: (next: GithubSyncConfig) => void;
  onSyncNow: (overrideConfig?: GithubSyncConfig) => Promise<void>;
  onExportBackup: () => void;
  onImportBackup: (rawText: string) => void;
  onClearAllToEmpty: () => void;
  onResetDemoData: () => void;
  onClose: () => void;
}

export function SettingsModal({
  aiConfig,
  githubConfig,
  syncStatus,
  syncError,
  lastSyncedAt,
  onChangeAiConfig,
  onChangeGithubConfig,
  onSyncNow,
  onExportBackup,
  onImportBackup,
  onClearAllToEmpty,
  onResetDemoData,
  onClose
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [testingAi, setTestingAi] = useState(false);
  const [testAiMsg, setTestAiMsg] = useState('');
  const [showAdvancedRepo, setShowAdvancedRepo] = useState(false);

  const handleSelectPreset = (presetId: string) => {
    const preset = AI_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeAiConfig({
      ...aiConfig,
      provider: preset.id,
      baseUrl: preset.baseUrl || aiConfig.baseUrl,
      model: preset.defaultModel || aiConfig.model
    });
    setTestAiMsg('');
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setTestAiMsg('');
    try {
      const okMsg = await testAiConnection(aiConfig);
      setTestAiMsg(okMsg);
    } catch (err) {
      setTestAiMsg(err instanceof Error ? err.message : '连接失败');
    } finally {
      setTestingAi(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onImportBackup(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const currentPreset = AI_PRESETS.find((p) => p.id === aiConfig.provider);

  const syncSummaryText =
    syncStatus === 'syncing'
      ? '正在同步…'
      : syncStatus === 'synced'
      ? `同步正常${lastSyncedAt ? ` · 上次 ${lastSyncedAt}` : ''}`
      : syncStatus === 'error'
      ? syncError || '同步失败，请检查 Token 权限'
      : '尚未填入 Token，当前仅保存在本机浏览器';

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>设置与多端同步</span>
          <button type="button" className="icon-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body">
          {/* 1. GitHub 私有仓库自动同步（Mac + iPhone 同步） */}
          <div className="settings-section">
            <div className="settings-title">Mac ↔ iPhone 自动同步（私人 GitHub 仓库）</div>
            <div className="settings-desc">
              你的项目数据存在仅自己可见的私有仓库 <strong>{githubConfig.owner}/{githubConfig.repo}</strong>，Token 仅保存在当前设备本地。填完一次后，修改自动上传、切回页面自动拉取最新。
            </div>

            <div className="settings-guide">
              <div>
                <strong>1 分钟获取专属 Token：</strong>点此打开{' '}
                <a
                  href="https://github.com/settings/personal-access-tokens/new"
                  target="_blank"
                  rel="noreferrer"
                >
                  GitHub Token 创建页 ↗
                </a>
              </div>
              <div>
                ① Repository access 选 <strong>Only select repositories</strong> → 只勾选{' '}
                <strong>{githubConfig.repo}</strong>
              </div>
              <div>
                ② Permissions → Repository permissions → <strong>Contents</strong> 改为{' '}
                <strong>Read and write</strong> → 底部点 <strong>Generate token</strong> 复制粘贴到下方即可。
              </div>
            </div>

            <div className="settings-grid">
              <input
                className="plain-input"
                type="password"
                placeholder="粘贴 GitHub Token（github_pat_... 或 ghp_...）"
                value={githubConfig.token}
                onChange={(e) => onChangeGithubConfig({ ...githubConfig, token: e.target.value })}
              />

              <div className="settings-row" style={{ justifyContent: 'space-between' }}>
                <span className="settings-desc" style={{ color: syncStatus === 'error' ? '#bf616a' : undefined }}>
                  {syncSummaryText}
                </span>
                <div className="settings-row">
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setShowAdvancedRepo((v) => !v)}
                  >
                    {showAdvancedRepo ? '收起仓库项' : '仓库设置'}
                  </button>
                  <button
                    type="button"
                    className="btn-solid"
                    disabled={syncStatus === 'syncing' || !githubConfig.token.trim()}
                    onClick={() => onSyncNow(githubConfig)}
                  >
                    {syncStatus === 'syncing' ? '同步中…' : '保存并立即同步'}
                  </button>
                </div>
              </div>

              {showAdvancedRepo && (
                <div className="settings-two-col">
                  <input
                    className="plain-input"
                    placeholder="GitHub 用户名"
                    value={githubConfig.owner}
                    onChange={(e) => onChangeGithubConfig({ ...githubConfig, owner: e.target.value })}
                  />
                  <input
                    className="plain-input"
                    placeholder="私有数据仓库名"
                    value={githubConfig.repo}
                    onChange={(e) => onChangeGithubConfig({ ...githubConfig, repo: e.target.value })}
                  />
                  <input
                    className="plain-input"
                    placeholder="分支名（默认 main）"
                    value={githubConfig.branch}
                    onChange={(e) => onChangeGithubConfig({ ...githubConfig, branch: e.target.value })}
                  />
                  <input
                    className="plain-input"
                    placeholder="数据文件路径（默认 workspace.json）"
                    value={githubConfig.path}
                    onChange={(e) => onChangeGithubConfig({ ...githubConfig, path: e.target.value })}
                  />
                </div>
              )}
            </div>
          </div>

          {/* 2. 通用 AI 接口配置 */}
          <div className="settings-section">
            <div className="settings-title">AI 帮填接口配置（通用 OpenAI 兼容）</div>
            <div className="settings-desc">
              API Key 仅保存在本机浏览器，用于详细页「AI 帮填」解析合同与群聊。
            </div>

            <div className="settings-grid">
              <div className="settings-row">
                {AI_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`ctx-chip ${aiConfig.provider === p.id ? 'active' : ''}`}
                    onClick={() => handleSelectPreset(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              {currentPreset && <div className="settings-desc">{currentPreset.hint}</div>}

              <input
                className="plain-input"
                placeholder="接口地址 Base URL（如 https://api.deepseek.com/v1）"
                value={aiConfig.baseUrl}
                onChange={(e) => onChangeAiConfig({ ...aiConfig, baseUrl: e.target.value })}
              />
              <input
                className="plain-input"
                type="password"
                placeholder="API Key（sk-...）"
                value={aiConfig.apiKey}
                onChange={(e) => onChangeAiConfig({ ...aiConfig, apiKey: e.target.value })}
              />
              <input
                className="plain-input"
                placeholder="模型名称（如 deepseek-chat / qwen-plus / gpt-4o-mini）"
                value={aiConfig.model}
                onChange={(e) => onChangeAiConfig({ ...aiConfig, model: e.target.value })}
              />

              <div className="settings-row" style={{ justifyContent: 'space-between' }}>
                <span className="settings-desc">{testAiMsg}</span>
                <button type="button" className="btn-ghost" disabled={testingAi} onClick={handleTestAi}>
                  {testingAi ? '测试中…' : '测试连接'}
                </button>
              </div>
            </div>
          </div>

          {/* 3. 本地数据备份与初始化 */}
          <div className="settings-section">
            <div className="settings-title">本地备份与版本刷新</div>
            <div className="settings-row">
              <button
                type="button"
                className="btn-ghost"
                onClick={async () => {
                  try {
                    if ('caches' in window) {
                      const keys = await caches.keys();
                      await Promise.all(keys.map((k) => caches.delete(k)));
                    }
                  } catch {
                    // ignore
                  }
                  const url = new URL(window.location.href);
                  url.searchParams.set('v', String(Date.now()));
                  window.location.replace(url.toString());
                }}
              >
                刷新到最新版（手机端推荐）
              </button>
              <button type="button" className="btn-ghost" onClick={onExportBackup}>
                导出 JSON 备份
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => fileInputRef.current?.click()}
              >
                导入恢复
              </button>
              <button type="button" className="btn-ghost" onClick={onClearAllToEmpty}>
                清空示例从空白开始
              </button>
              <button type="button" className="btn-ghost" onClick={onResetDemoData}>
                恢复演示数据
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
