import { useEffect, useRef, useState } from 'react';
import type { AiConfig, BoardItem, Category, HealthOverride, ProjectNode } from '../types/board';
import { evaluateBoardHealth } from '../services/healthEngine';
import { parseTextWithAi } from '../services/aiService';
import { createId } from '../services/storage';
import { DatePickerField } from './DatePickerField';

interface DetailViewProps {
  board: BoardItem;
  categories: Category[];
  aiConfig: AiConfig;
  autoFocusTitle: boolean;
  saveStatus: 'saved' | 'saving';
  onBack: () => void;
  onPatchBoard: (boardId: string, updater: (prev: BoardItem) => BoardItem) => void;
  onToggleArchive: (boardId: string) => void;
  onCopySyncText: (boardId: string) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}

export function DetailView({
  board,
  categories,
  aiConfig,
  autoFocusTitle,
  saveStatus,
  onBack,
  onPatchBoard,
  onToggleArchive,
  onCopySyncText,
  onOpenSettings,
  onNotify
}: DetailViewProps) {
  const titleRef = useRef<HTMLInputElement>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  useEffect(() => {
    if (autoFocusTitle) {
      setTimeout(() => titleRef.current?.focus(), 180);
    }
  }, [autoFocusTitle, board.id]);

  const health = evaluateBoardHealth(board);

  const updateField = <K extends keyof BoardItem>(key: K, value: BoardItem[K]) => {
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      [key]: value,
      updatedAt: new Date().toISOString()
    }));
  };

  const updateNode = (nodeId: string, patch: Partial<ProjectNode>) => {
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      nodes: prev.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              ...patch,
              followupUpdatedAt:
                patch.followup !== undefined ? new Date().toISOString() : n.followupUpdatedAt
            }
          : n
      )
    }));
  };

  const addNode = () => {
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      updatedAt: nowIso,
      nodes: [
        ...prev.nodes,
        {
          id: createId('n'),
          name: '',
          dueDate: '',
          followup: '',
          followupUpdatedAt: nowIso,
          done: false
        }
      ]
    }));
  };

  const removeNode = (nodeId: string) => {
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => {
      const next = prev.nodes.filter((n) => n.id !== nodeId);
      return {
        ...prev,
        updatedAt: nowIso,
        nodes: next.length
          ? next
          : [{ id: createId('n'), name: '', dueDate: '', followup: '', followupUpdatedAt: nowIso, done: false }]
      };
    });
  };

  const handleAiParse = async () => {
    if (!aiInput.trim()) {
      setAiError('请先粘贴立项文本、合同要点或聊天记录');
      return;
    }
    setAiError('');
    setAiLoading(true);
    try {
      const parsed = await parseTextWithAi(aiConfig, aiInput.trim(), board);
      const nowIso = new Date().toISOString();
      onPatchBoard(board.id, (prev) => ({
        ...prev,
        title: parsed.title?.trim() ? parsed.title.trim() : prev.title,
        startDate: parsed.startDate !== undefined && parsed.startDate !== '' ? parsed.startDate : prev.startDate,
        ddlDate: parsed.ddlDate !== undefined && parsed.ddlDate !== '' ? parsed.ddlDate : prev.ddlDate,
        needSync: parsed.needSync !== undefined ? parsed.needSync : prev.needSync,
        syncSummary: parsed.syncSummary !== undefined ? parsed.syncSummary : prev.syncSummary,
        deliverables: parsed.deliverables !== undefined && parsed.deliverables !== '' ? parsed.deliverables : prev.deliverables,
        notes: parsed.notes !== undefined && parsed.notes !== '' ? parsed.notes : prev.notes,
        nodes:
          Array.isArray(parsed.nodes) && parsed.nodes.length > 0
            ? parsed.nodes.map((n) => ({
                id: createId('n'),
                name: n.name || '',
                dueDate: n.dueDate || '',
                followup: n.followup || '',
                followupUpdatedAt: nowIso,
                done: Boolean(n.done)
              }))
            : prev.nodes,
        updatedAt: nowIso
      }));
      setAiOpen(false);
      setAiInput('');
      onNotify('AI 已解析并自动填充保存');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : '解析失败，请检查 AI 接口设置');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="detail-overlay">
      <header className="detail-topbar">
        <button type="button" className="back-link" onClick={onBack}>
          ← 返回看板
        </button>

        <div className="detail-topbar-right">
          <button type="button" className="btn-ghost" onClick={() => setAiOpen((v) => !v)}>
            {aiOpen ? '收起 AI' : 'AI 帮填'}
          </button>
          <button type="button" className="btn-ghost" onClick={() => onCopySyncText(board.id)}>
            复制群同步
          </button>
          <button type="button" className="btn-ghost" onClick={() => onToggleArchive(board.id)}>
            {board.archived ? '恢复' : '归档'}
          </button>
          <div className={`autosave-indicator ${saveStatus === 'saving' ? 'saving' : ''}`}>
            <span className="autosave-dot" />
            <span>{saveStatus === 'saving' ? '自动保存中…' : '已自动保存'}</span>
          </div>
        </div>
      </header>

      <div className="detail-body">
        <div className="detail-container">
          <div>
            <input
              ref={titleRef}
              className="title-input"
              placeholder="输入项目或事项名称…"
              value={board.title}
              onChange={(e) => updateField('title', e.target.value)}
            />
            <div className="health-subtle-line" style={{ marginTop: 6 }}>
              <span className={`s-dot ${health.level}`} />
              <span>
                {health.reason} · 完成度 {health.progress}%
              </span>
            </div>
          </div>

          {aiOpen && (
            <div className="ai-drawer">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="field-label">粘贴立项说明、合同节点或微信群聊，自动提取并填入下方</span>
                {!aiConfig.apiKey.trim() && (
                  <button type="button" className="btn-ghost" onClick={onOpenSettings}>
                    去配置 API Key
                  </button>
                )}
              </div>
              <textarea
                className="plain-textarea"
                style={{ minHeight: 82, background: '#ffffff' }}
                placeholder="例如：E客户数据大屏项目，12/16启动，12/26出原型确认，01/12完成联调，01/18终验上线，交付操作手册和测试报告；注意客户周五下午不开评审会。"
                value={aiInput}
                onChange={(e) => setAiInput(e.target.value)}
              />
              {aiError && <div className="ai-error">{aiError}</div>}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn-ghost" onClick={() => setAiOpen(false)}>
                  取消
                </button>
                <button
                  type="button"
                  className="btn-solid"
                  disabled={aiLoading}
                  onClick={handleAiParse}
                >
                  {aiLoading ? '解析中…' : '解析并自动填入'}
                </button>
              </div>
            </div>
          )}

          <div className="meta-bar">
            <label className="meta-field">
              <span>分类</span>
              <select
                value={board.categoryId}
                onChange={(e) => updateField('categoryId', e.target.value)}
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </label>

            <DatePickerField
              mode="start"
              label="开始"
              emptyText="已在进行中"
              value={board.startDate}
              onChange={(ymd) => updateField('startDate', ymd)}
            />

            <DatePickerField
              mode="ddl"
              label="总 DDL"
              emptyText="无固定 DDL"
              value={board.ddlDate}
              onChange={(ymd) => updateField('ddlDate', ymd)}
            />

            <label className="meta-field">
              <span>状态色</span>
              <select
                value={board.statusOverride}
                onChange={(e) => updateField('statusOverride', e.target.value as HealthOverride)}
              >
                <option value="auto">
                  {board.ddlDate ? '自动（按 DDL 与进度）' : '自动（按跟进活跃度）'}
                </option>
                <option value="green">手动 · 绿（从容）</option>
                <option value="yellow">手动 · 黄（需盯）</option>
                <option value="red">手动 · 红（紧迫）</option>
              </select>
            </label>

            <label className="meta-field" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={board.needSync}
                onChange={(e) => updateField('needSync', e.target.checked)}
              />
              <span>加入首页「需同步信息」</span>
            </label>
          </div>

          {board.needSync && (
            <div className="field-block">
              <div className="field-label">需要同步的信息（展示在首页「今日聚焦」）</div>
              <input
                className="plain-input"
                placeholder="一句话写清要向谁同步什么进展…"
                value={board.syncSummary}
                onChange={(e) => updateField('syncSummary', e.target.value)}
              />
            </div>
          )}

          <div className="field-block">
            <div className="field-label-row">
              <span className="field-label">大概的时间节点（在一级看板竖向展示）</span>
              <button type="button" className="btn-ghost" onClick={addNode}>
                + 添加节点
              </button>
            </div>
            <div className="edit-nodes">
              {board.nodes.map((node) => (
                <div key={node.id} className="edit-node-row">
                  <input
                    type="checkbox"
                    className="edit-node-check"
                    checked={node.done}
                    onChange={(e) => updateNode(node.id, { done: e.target.checked })}
                  />
                  <input
                    placeholder="阶段或节点名称…"
                    value={node.name}
                    onChange={(e) => updateNode(node.id, { name: e.target.value })}
                  />
                  <DatePickerField
                    mode="node"
                    compact
                    emptyText="选时间"
                    value={/^\d{4}-\d{2}-\d{2}$/.test(node.dueDate) ? node.dueDate : ''}
                    onChange={(ymd) => updateNode(node.id, { dueDate: ymd })}
                  />
                  <input
                    className="node-followup-input"
                    placeholder="当前跟进/等待方"
                    value={node.followup}
                    onChange={(e) => updateNode(node.id, { followup: e.target.value })}
                  />
                  <button
                    type="button"
                    className="icon-btn"
                    title="删除节点"
                    onClick={() => removeNode(node.id)}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="field-block">
            <div className="field-label">交付内容</div>
            <textarea
              className="plain-textarea"
              placeholder="说明这个项目或事项要交付什么材料、结果或文件…"
              value={board.deliverables}
              onChange={(e) => updateField('deliverables', e.target.value)}
            />
          </div>

          <div className="field-block">
            <div className="field-label">注意事项</div>
            <textarea
              className="plain-textarea"
              placeholder="记录对接人习惯、潜在风险、需要提醒团队留心的事…"
              value={board.notes}
              onChange={(e) => updateField('notes', e.target.value)}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
