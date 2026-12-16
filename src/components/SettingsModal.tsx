import { useRef, useState } from 'react';
import type { AiConfig } from '../types/board';
import { AI_PRESETS, testAiConnection } from '../services/aiService';

interface SettingsModalProps {
  aiConfig: AiConfig;
  onChangeAiConfig: (next: AiConfig) => void;
  onExportBackup: () => void;
  onImportBackup: (rawText: string) => void;
  onClearAllToEmpty: () => void;
  onResetDemoData: () => void;
  onClose: () => void;
}

export function SettingsModal({
  aiConfig,
  onChangeAiConfig,
  onExportBackup,
  onImportBackup,
  onClearAllToEmpty,
  onResetDemoData,
  onClose
}: SettingsModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState('');

  const handleSelectPreset = (presetId: string) => {
    const preset = AI_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeAiConfig({
      ...aiConfig,
      provider: preset.id,
      baseUrl: preset.baseUrl || aiConfig.baseUrl,
      model: preset.defaultModel || aiConfig.model
    });
    setTestMsg('');
  };

  const handleTest = async () => {
    setTesting(true);
    setTestMsg('');
    try {
      const okMsg = await testAiConnection(aiConfig);
      setTestMsg(okMsg);
    } catch (err) {
      setTestMsg(err instanceof Error ? err.message : '连接失败');
    } finally {
      setTesting(false);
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

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>设置与本地备份</span>
          <button type="button" className="icon-btn" onClick={onClose}>
            ×
          </button>
        </div>

        <div className="modal-body">
          {/* 1. 通用 AI 接口配置 */}
          <div className="settings-section">
            <div className="settings-title">AI 帮填接口配置（通用 OpenAI 兼容）</div>
            <div className="settings-desc">
              你的 API Key 仅保存在当前设备浏览器本地，用于详细页「AI 帮填」解析合同与群聊。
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
                <span className="settings-desc">{testMsg}</span>
                <button type="button" className="btn-ghost" disabled={testing} onClick={handleTest}>
                  {testing ? '测试中…' : '测试连接'}
                </button>
              </div>
            </div>
          </div>

          {/* 2. 本地数据备份与初始化 */}
          <div className="settings-section">
            <div className="settings-title">本地数据备份与迁移</div>
            <div className="settings-desc">
              当前为 V1 本地自动保存模式。可随时导出 JSON 备份文件，换设备或在手机浏览器中一键导入。
            </div>
            <div className="settings-row">
              <button type="button" className="btn-solid" onClick={onExportBackup}>
                导出 JSON 备份
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => fileInputRef.current?.click()}
              >
                从备份导入恢复
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                style={{ display: 'none' }}
                onChange={handleFileChange}
              />
            </div>

            <div className="settings-row" style={{ marginTop: 4 }}>
              <button type="button" className="btn-ghost" onClick={onClearAllToEmpty}>
                清空示例，从空白开始
              </button>
              <button type="button" className="btn-ghost" onClick={onResetDemoData}>
                恢复演示示例数据
              </button>
            </div>
          </div>

          {/* 3. V2 团队云端同步预留说明 */}
          <div className="settings-section">
            <div className="settings-title">多端实时同步与团队看板（V2 预留）</div>
            <div className="settings-desc">
              底层数据存储与工作区模型已完成解耦：等你本地试用顺手后，只需接入 Supabase 等免费云端数据库，即可原界面升级为 Mac / iPhone / Windows 实时同步及多人团队共享看板。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
