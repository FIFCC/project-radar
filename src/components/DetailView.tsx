import { useEffect, useRef, useState } from 'react';
import type {
  AiConfig,
  BoardItem,
  Category,
  HealthOverride,
  ProjectNode,
  RecurrenceFrequency,
  RecurrenceRule,
  SubNode
} from '../types/board';
import {
  computeNextRecurrenceDate,
  evaluateBoardHealth,
  formatRecurrenceLabel,
  getValidSubNodes
} from '../services/healthEngine';
import { parseTextWithAi } from '../services/aiService';
import { createId } from '../services/storage';
import { DatePickerField } from './DatePickerField';
import { ProjectDocsSection } from './ProjectDocsSection';

interface DetailViewProps {
  board: BoardItem;
  categories: Category[];
  aiConfig: AiConfig;
  autoFocusTitle: boolean;
  saveStatus: 'saved' | 'saving';
  onBack: () => void;
  onPatchBoard: (boardId: string, updater: (prev: BoardItem) => BoardItem) => void;
  onAdvanceCycle: (boardId: string) => void;
  onToggleArchive: (boardId: string) => void;
  onCopySyncText: (boardId: string) => void;
  onOpenSettings: () => void;
  onNotify: (msg: string) => void;
}

function makeBlankNode(nowIso = new Date().toISOString()): ProjectNode {
  return {
    id: createId('n'),
    name: '',
    dueDate: '',
    followup: '',
    followupUpdatedAt: nowIso,
    done: false,
    subNodes: []
  };
}

function makeBlankSubNode(): SubNode {
  return { id: createId('sub'), name: '', followup: '', done: false };
}

function ensureTrailingBlankNode(nodes: ProjectNode[], nowIso: string): ProjectNode[] {
  if (nodes.length === 0) return [makeBlankNode(nowIso)];
  const last = nodes[nodes.length - 1];
  if (last.name.trim() || last.dueDate || last.followup.trim() || (last.subNodes && last.subNodes.some((s) => s.name.trim()))) {
    return [...nodes, makeBlankNode(nowIso)];
  }
  return nodes;
}

function ensureTrailingBlankSub(subs: SubNode[]): SubNode[] {
  if (subs.length === 0) return [makeBlankSubNode()];
  const last = subs[subs.length - 1];
  if (last.name.trim()) {
    return [...subs, makeBlankSubNode()];
  }
  return subs;
}

export function DetailView({
  board,
  categories,
  aiConfig,
  autoFocusTitle,
  saveStatus,
  onBack,
  onPatchBoard,
  onAdvanceCycle,
  onToggleArchive,
  onCopySyncText,
  onOpenSettings,
  onNotify
}: DetailViewProps) {
  const titleRef = useRef<HTMLInputElement>(null);
  const nodeInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const subInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');
  const [openSubNodeIds, setOpenSubNodeIds] = useState<Record<string, boolean>>({});
  const [watchPickerOpen, setWatchPickerOpen] = useState(false);
  const [dragDetailNodeId, setDragDetailNodeId] = useState<string | null>(null);
  const [overDetailNodeId, setOverDetailNodeId] = useState<string | null>(null);

  useEffect(() => {
    if (autoFocusTitle) {
      setTimeout(() => titleRef.current?.focus(), 180);
    }
  }, [autoFocusTitle, board.id]);

  // 进入详细页时，确保末尾始终有一个现成的空节点行可直接输入
  useEffect(() => {
    const last = board.nodes[board.nodes.length - 1];
    const needsBlank =
      !last ||
      Boolean(
        last.name.trim() ||
          last.dueDate ||
          last.followup.trim() ||
          (last.subNodes && last.subNodes.some((s) => s.name.trim()))
      );
    if (needsBlank) {
      const nowIso = new Date().toISOString();
      onPatchBoard(board.id, (prev) => ({
        ...prev,
        nodes: ensureTrailingBlankNode(prev.nodes, nowIso)
      }));
    }
  }, [board.id]);

  const health = evaluateBoardHealth(board);
  const isRecurring = Boolean(board.recurrence && board.recurrence.frequency !== 'none');
  const recFreq: RecurrenceFrequency = board.recurrence?.frequency ?? 'none';

  const validStageNodes = board.nodes.filter((n) => n.name.trim().length > 0);
  const hasAnyItemWatch = validStageNodes.some(
    (n) => (n.needWatch && !n.done) || getValidSubNodes(n).some((s) => s.needWatch && !s.done)
  );
  const showWatchPanel = watchPickerOpen || hasAnyItemWatch;
  const hasAnyItemSync = validStageNodes.some(
    (n) => n.needSync || getValidSubNodes(n).some((s) => s.needSync)
  );
  const showSyncPanel = board.needSync || hasAnyItemSync;

  const updateField = <K extends keyof BoardItem>(key: K, value: BoardItem[K]) => {
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      [key]: value,
      updatedAt: new Date().toISOString()
    }));
  };

  const updateRecurrence = (nextRule: RecurrenceRule) => {
    const nextDdl =
      nextRule.frequency === 'none'
        ? board.ddlDate
        : computeNextRecurrenceDate(nextRule, new Date(), false);
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      recurrence: nextRule,
      ddlDate: nextRule.frequency === 'none' ? prev.ddlDate : nextDdl,
      updatedAt: new Date().toISOString()
    }));
  };

  const updateNode = (nodeId: string, patch: Partial<ProjectNode>) => {
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => {
      const updated = prev.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        let nextSubs = n.subNodes;
        // 勾选/取消父节点时，同步其已有子交付勾选状态
        if (patch.done !== undefined && n.subNodes && n.subNodes.some((s) => s.name.trim())) {
          nextSubs = n.subNodes.map((s) => (s.name.trim() ? { ...s, done: Boolean(patch.done) } : s));
        }
        return {
          ...n,
          ...patch,
          subNodes: nextSubs,
          followupUpdatedAt: patch.followup !== undefined ? nowIso : n.followupUpdatedAt
        };
      });
      return {
        ...prev,
        updatedAt: nowIso,
        nodes: ensureTrailingBlankNode(updated, nowIso)
      };
    });
  };

  const removeNode = (nodeId: string) => {
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => {
      const next = prev.nodes.filter((n) => n.id !== nodeId);
      return {
        ...prev,
        updatedAt: nowIso,
        nodes: ensureTrailingBlankNode(next, nowIso)
      };
    });
  };

  const reorderDetailNodes = (fromNodeId: string, toNodeId: string) => {
    if (fromNodeId === toNodeId) return;
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => {
      const list = [...prev.nodes];
      const fromIdx = list.findIndex((n) => n.id === fromNodeId);
      const toIdx = list.findIndex((n) => n.id === toNodeId);
      if (fromIdx === -1 || toIdx === -1) return prev;
      const [moved] = list.splice(fromIdx, 1);
      list.splice(toIdx, 0, moved);
      return { ...prev, updatedAt: nowIso, nodes: ensureTrailingBlankNode(list, nowIso) };
    });
  };

  const openSubSection = (nodeId: string) => {
    setOpenSubNodeIds((prev) => ({ ...prev, [nodeId]: true }));
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      nodes: prev.nodes.map((n) =>
        n.id === nodeId ? { ...n, subNodes: ensureTrailingBlankSub(n.subNodes ?? []) } : n
      )
    }));
    setTimeout(() => {
      const node = board.nodes.find((n) => n.id === nodeId);
      const lastSub = node?.subNodes?.[node.subNodes.length - 1];
      if (lastSub) subInputRefs.current[lastSub.id]?.focus();
    }, 40);
  };

  const updateSubNode = (nodeId: string, subId: string, patch: Partial<SubNode>) => {
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      updatedAt: nowIso,
      nodes: prev.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const mapped = (n.subNodes ?? []).map((s) =>
          s.id === subId
            ? {
                ...s,
                ...patch,
                followupUpdatedAt:
                  patch.followup !== undefined ? nowIso : s.followupUpdatedAt
              }
            : s
        );
        const ensured = ensureTrailingBlankSub(mapped);
        const validSubs = ensured.filter((s) => s.name.trim().length > 0);
        const allSubDone = validSubs.length > 0 && validSubs.every((s) => s.done);
        return {
          ...n,
          done: validSubs.length > 0 ? allSubDone : n.done,
          subNodes: ensured
        };
      })
    }));
  };

  const removeSubNode = (nodeId: string, subId: string) => {
    const nowIso = new Date().toISOString();
    onPatchBoard(board.id, (prev) => ({
      ...prev,
      updatedAt: nowIso,
      nodes: prev.nodes.map((n) => {
        if (n.id !== nodeId) return n;
        const remaining = (n.subNodes ?? []).filter((s) => s.id !== subId);
        const validSubs = remaining.filter((s) => s.name.trim().length > 0);
        return {
          ...n,
          done: validSubs.length > 0 ? validSubs.every((s) => s.done) : n.done,
          subNodes: remaining.length ? ensureTrailingBlankSub(remaining) : []
        };
      })
    }));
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
      onPatchBoard(board.id, (prev) => {
        const parsedNodes =
          Array.isArray(parsed.nodes) && parsed.nodes.length > 0
            ? ensureTrailingBlankNode(
                parsed.nodes.map((n) => ({
                  id: createId('n'),
                  name: n.name || '',
                  dueDate: n.dueDate || '',
                  followup: n.followup || '',
                  followupUpdatedAt: nowIso,
                  done: Boolean(n.done),
                  subNodes: Array.isArray(n.subNodes)
                    ? n.subNodes
                        .filter((s) => s.name?.trim())
                        .map((s) => ({ id: createId('sub'), name: s.name.trim(), done: Boolean(s.done) }))
                    : []
                })),
                nowIso
              )
            : prev.nodes;

        return {
          ...prev,
          title: parsed.title?.trim() ? parsed.title.trim() : prev.title,
          startDate: parsed.startDate !== undefined && parsed.startDate !== '' ? parsed.startDate : prev.startDate,
          ddlDate: parsed.ddlDate !== undefined && parsed.ddlDate !== '' ? parsed.ddlDate : prev.ddlDate,
          needSync: parsed.needSync !== undefined ? parsed.needSync : prev.needSync,
          syncSummary: parsed.syncSummary !== undefined ? parsed.syncSummary : prev.syncSummary,
          deliverables: parsed.deliverables !== undefined && parsed.deliverables !== '' ? parsed.deliverables : prev.deliverables,
          notes: parsed.notes !== undefined && parsed.notes !== '' ? parsed.notes : prev.notes,
          nodes: parsedNodes,
          updatedAt: nowIso
        };
      });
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
          {isRecurring && (
            <button type="button" className="btn-ghost" onClick={() => onAdvanceCycle(board.id)}>
              完成本期 → 下期
            </button>
          )}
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
                {isRecurring ? `↻ ${formatRecurrenceLabel(board.recurrence)} · ` : ''}
                {health.reason} · 完成度 {health.progress}%
              </span>
            </div>
          </div>

          {aiOpen && (
            <div className="ai-drawer">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="field-label">粘贴立项说明、合同节点或微信群聊，自动提取阶段与小交付并填入</span>
                {!aiConfig.apiKey.trim() && (
                  <button type="button" className="btn-ghost" onClick={onOpenSettings}>
                    去配置 API Key
                  </button>
                )}
              </div>
              <textarea
                className="plain-textarea"
                style={{ minHeight: 82, background: '#ffffff' }}
                placeholder="例如：E客户数据大屏项目，12/26完成原型确认（含交互稿、视觉稿），01/12完成联调测试（含接口联调、压力测试报告），01/18终验上线。"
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

            <label className="meta-field">
              <span>定期</span>
              <select
                value={recFreq}
                onChange={(e) => {
                  const freq = e.target.value as RecurrenceFrequency;
                  if (freq === 'none') {
                    updateRecurrence({ frequency: 'none' });
                  } else if (freq === 'weekly') {
                    updateRecurrence({
                      frequency: 'weekly',
                      dayOfWeek: board.recurrence?.dayOfWeek ?? 5,
                      remindDaysBefore: board.recurrence?.remindDaysBefore ?? 2
                    });
                  } else {
                    updateRecurrence({
                      frequency: freq,
                      dayOfMonth: board.recurrence?.dayOfMonth ?? 15,
                      remindDaysBefore: board.recurrence?.remindDaysBefore ?? 3
                    });
                  }
                }}
              >
                <option value="none">不重复</option>
                <option value="weekly">每周定期</option>
                <option value="monthly">每月定期</option>
                <option value="quarterly">每季定期</option>
              </select>
            </label>

            {recFreq === 'weekly' && (
              <label className="meta-field">
                <span>每周</span>
                <select
                  value={board.recurrence?.dayOfWeek ?? 5}
                  onChange={(e) =>
                    updateRecurrence({
                      frequency: 'weekly',
                      dayOfWeek: Number(e.target.value),
                      remindDaysBefore: board.recurrence?.remindDaysBefore ?? 2
                    })
                  }
                >
                  <option value={1}>周一</option>
                  <option value={2}>周二</option>
                  <option value={3}>周三</option>
                  <option value={4}>周四</option>
                  <option value={5}>周五</option>
                  <option value={6}>周六</option>
                  <option value={7}>周日</option>
                </select>
              </label>
            )}

            {(recFreq === 'monthly' || recFreq === 'quarterly') && (
              <label className="meta-field">
                <span>{recFreq === 'monthly' ? '每月' : '每季'}</span>
                <select
                  value={board.recurrence?.dayOfMonth ?? 15}
                  onChange={(e) =>
                    updateRecurrence({
                      frequency: recFreq,
                      dayOfMonth: Number(e.target.value),
                      remindDaysBefore: board.recurrence?.remindDaysBefore ?? 3
                    })
                  }
                >
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => (
                    <option key={day} value={day}>
                      {day} 号
                    </option>
                  ))}
                </select>
              </label>
            )}

            {isRecurring && (
              <label className="meta-field">
                <span>提前</span>
                <select
                  value={board.recurrence?.remindDaysBefore ?? 3}
                  onChange={(e) =>
                    updateRecurrence({
                      ...board.recurrence!,
                      remindDaysBefore: Number(e.target.value)
                    })
                  }
                >
                  {[1, 2, 3, 5, 7].map((d) => (
                    <option key={d} value={d}>
                      {d} 天提醒
                    </option>
                  ))}
                </select>
              </label>
            )}

            {!isRecurring && (
              <DatePickerField
                mode="start"
                label="开始"
                emptyText="已在进行中"
                value={board.startDate}
                onChange={(ymd) => updateField('startDate', ymd)}
              />
            )}

            <DatePickerField
              mode="ddl"
              label={isRecurring ? '本期到期' : '总 DDL'}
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
                  {isRecurring
                    ? '自动（按定期提醒）'
                    : board.ddlDate
                    ? '自动（按 DDL 与进度）'
                    : '自动（按跟进活跃度）'}
                </option>
                <option value="green">手动 · 绿（从容）</option>
                <option value="yellow">手动 · 黄（需盯）</option>
                <option value="red">手动 · 红（紧迫）</option>
              </select>
            </label>

            <label className="meta-field" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showWatchPanel}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setWatchPickerOpen(checked);
                  if (!checked) {
                    onPatchBoard(board.id, (prev) => ({
                      ...prev,
                      nodes: prev.nodes.map((n) => ({
                        ...n,
                        needWatch: false,
                        subNodes: n.subNodes?.map((s) => ({ ...s, needWatch: false }))
                      })),
                      updatedAt: new Date().toISOString()
                    }));
                  }
                }}
              />
              <span>指定首页「需盯进度」</span>
            </label>

            <label className="meta-field" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showSyncPanel}
                onChange={(e) => {
                  const checked = e.target.checked;
                  onPatchBoard(board.id, (prev) => ({
                    ...prev,
                    needSync: checked,
                    nodes: checked
                      ? prev.nodes
                      : prev.nodes.map((n) => ({
                          ...n,
                          needSync: false,
                          subNodes: n.subNodes?.map((s) => ({ ...s, needSync: false }))
                        })),
                    updatedAt: new Date().toISOString()
                  }));
                }}
              />
              <span>加入首页「需同步信息」</span>
            </label>
          </div>

          {showWatchPanel && (
            <div className="field-block sync-config-card">
              <div className="field-label">
                选择要固定在首页「需要盯的进度」的具体节点 / 小交付（完成后会自动移出）
              </div>
              {validStageNodes.length === 0 ? (
                <div className="settings-desc">先在下方添加时间节点或小交付，即可在这里点选盯防</div>
              ) : (
                <div className="sync-picker-chips">
                  {validStageNodes.map((node) => {
                    const subs = getValidSubNodes(node);
                    return (
                      <div key={node.id} className="sync-picker-group">
                        {!node.done && (
                          <button
                            type="button"
                            className={`sync-pick-chip ${node.needWatch ? 'active' : ''}`}
                            onClick={() => updateNode(node.id, { needWatch: !node.needWatch })}
                          >
                            {node.needWatch ? '✓ ' : '+ '}
                            {node.name}
                          </button>
                        )}
                        {subs
                          .filter((sub) => !sub.done)
                          .map((sub) => (
                            <button
                              key={sub.id}
                              type="button"
                              className={`sync-pick-chip is-sub ${sub.needWatch ? 'active' : ''}`}
                              onClick={() =>
                                updateSubNode(node.id, sub.id, { needWatch: !sub.needWatch })
                              }
                            >
                              {sub.needWatch ? '✓ ' : '+ '}
                              {node.name} / {sub.name}
                            </button>
                          ))}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {showSyncPanel && (
            <div className="field-block sync-config-card">
              <div className="field-label">选择要同步到首页的具体节点 / 小项（可多选，也可直接写备注）</div>
              {validStageNodes.length > 0 && (
                <div className="sync-picker-chips">
                  {validStageNodes.map((node) => {
                    const subs = getValidSubNodes(node);
                    return (
                      <div key={node.id} className="sync-picker-group">
                        <button
                          type="button"
                          className={`sync-pick-chip ${node.needSync ? 'active' : ''}`}
                          onClick={() => updateNode(node.id, { needSync: !node.needSync })}
                        >
                          {node.needSync ? '✓ ' : '+ '}
                          {node.name}
                        </button>
                        {subs.map((sub) => (
                          <button
                            key={sub.id}
                            type="button"
                            className={`sync-pick-chip is-sub ${sub.needSync ? 'active' : ''}`}
                            onClick={() => updateSubNode(node.id, sub.id, { needSync: !sub.needSync })}
                          >
                            {sub.needSync ? '✓ ' : '+ '}
                            {node.name} / {sub.name}
                          </button>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
              <input
                className="plain-input"
                style={{ background: '#ffffff' }}
                placeholder="补充一句同步说明（可选，不选具体小项时将直接显示这句）…"
                value={board.syncSummary}
                onChange={(e) => updateField('syncSummary', e.target.value)}
              />
            </div>
          )}

          {/* 合同核心信息栏与本机项目资料档案 */}
          <ProjectDocsSection
            board={board}
            aiConfig={aiConfig}
            onPatchBoard={onPatchBoard}
            onOpenSettings={onOpenSettings}
            onNotify={onNotify}
          />

          {/* 时间节点 + 细分小交付（末尾自动弹出空位，回车跳下一行） */}
          <div className="field-block">
            <div className="field-label-row">
              <span className="field-label">大概的时间节点（输入自动增行 · 按回车跳下一项）</span>
            </div>
            <div className="edit-nodes">
              {board.nodes.map((node, nodeIndex) => {
                const isTrailingBlank =
                  nodeIndex === board.nodes.length - 1 &&
                  !node.name.trim() &&
                  !node.dueDate &&
                  !node.followup.trim();
                const validSubs = getValidSubNodes(node);
                const showSubs =
                  openSubNodeIds[node.id] || (node.subNodes && node.subNodes.some((s) => s.name.trim()));
                const subsToRender = showSubs ? ensureTrailingBlankSub(node.subNodes ?? []) : [];

                return (
                  <div
                    key={node.id}
                    draggable={!isTrailingBlank}
                    className={[
                      'edit-node-group',
                      isTrailingBlank ? 'is-trailing-blank' : '',
                      dragDetailNodeId === node.id ? 'is-dragging' : '',
                      overDetailNodeId === node.id && dragDetailNodeId !== node.id
                        ? 'drag-over-top'
                        : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onDragStart={(e) => {
                      if (isTrailingBlank) return;
                      if (e.target instanceof Element && e.target.closest('input, textarea, select')) {
                        return;
                      }
                      setDragDetailNodeId(node.id);
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('text/plain', node.id);
                    }}
                    onDragOver={(e) => {
                      if (!dragDetailNodeId || dragDetailNodeId === node.id || isTrailingBlank) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'move';
                      setOverDetailNodeId(node.id);
                    }}
                    onDragLeave={() => {
                      if (overDetailNodeId === node.id) setOverDetailNodeId(null);
                    }}
                    onDrop={(e) => {
                      if (!dragDetailNodeId || isTrailingBlank) return;
                      e.preventDefault();
                      reorderDetailNodes(dragDetailNodeId, node.id);
                      setDragDetailNodeId(null);
                      setOverDetailNodeId(null);
                    }}
                    onDragEnd={() => {
                      setDragDetailNodeId(null);
                      setOverDetailNodeId(null);
                    }}
                  >
                    <div className="edit-node-row">
                      <span
                        className="drag-handle"
                        title={isTrailingBlank ? '' : '按住上下拖动排序'}
                        style={{ visibility: isTrailingBlank ? 'hidden' : 'visible' }}
                      >
                        ⋮⋮
                      </span>
                      <input
                        type="checkbox"
                        className="edit-node-check"
                        checked={node.done}
                        disabled={isTrailingBlank}
                        onChange={(e) => updateNode(node.id, { done: e.target.checked })}
                      />
                      <input
                        ref={(el) => {
                          nodeInputRefs.current[node.id] = el;
                        }}
                        placeholder={isTrailingBlank ? '+ 继续输入下一个阶段节点…' : '阶段或节点名称…'}
                        value={node.name}
                        onChange={(e) => updateNode(node.id, { name: e.target.value })}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            const nextNode = board.nodes[nodeIndex + 1];
                            if (nextNode) {
                              nodeInputRefs.current[nextNode.id]?.focus();
                            }
                          }
                        }}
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
                      <div className="node-row-ops">
                        {!isTrailingBlank && (
                          <button
                            type="button"
                            className="sub-trigger-btn"
                            title="在该阶段下细分小交付"
                            onClick={() => openSubSection(node.id)}
                          >
                            {validSubs.length > 0 ? `子项 ${validSubs.filter((s) => s.done).length}/${validSubs.length}` : '+ 子项'}
                          </button>
                        )}
                        {!isTrailingBlank && (
                          <button
                            type="button"
                            className="icon-btn"
                            title="删除节点"
                            onClick={() => removeNode(node.id)}
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>

                    {showSubs && !isTrailingBlank && (
                      <div className="edit-subnodes">
                        {subsToRender.map((sub, subIdx) => {
                          const isBlankSub = subIdx === subsToRender.length - 1 && !sub.name.trim();
                          return (
                            <div
                              key={sub.id}
                              className={`edit-subnode-row ${isBlankSub ? 'is-blank' : ''}`}
                            >
                              <input
                                type="checkbox"
                                className="edit-node-check"
                                checked={sub.done}
                                disabled={isBlankSub}
                                onChange={(e) =>
                                  updateSubNode(node.id, sub.id, { done: e.target.checked })
                                }
                              />
                              <input
                                ref={(el) => {
                                  subInputRefs.current[sub.id] = el;
                                }}
                                placeholder={isBlankSub ? '+ 添加该阶段的小交付…' : '小交付名称…'}
                                value={sub.name}
                                onChange={(e) =>
                                  updateSubNode(node.id, sub.id, { name: e.target.value })
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                                    e.preventDefault();
                                    const nextSub = subsToRender[subIdx + 1];
                                    if (nextSub) {
                                      subInputRefs.current[nextSub.id]?.focus();
                                    }
                                  }
                                }}
                              />
                              {!isBlankSub ? (
                                <DatePickerField
                                  mode="node"
                                  compact
                                  emptyText="选时间"
                                  value={
                                    sub.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(sub.dueDate)
                                      ? sub.dueDate
                                      : ''
                                  }
                                  onChange={(ymd) =>
                                    updateSubNode(node.id, sub.id, { dueDate: ymd })
                                  }
                                />
                              ) : (
                                <span />
                              )}
                              {!isBlankSub ? (
                                <input
                                  className="sub-followup-input"
                                  placeholder="跟进备注（可选）"
                                  value={sub.followup ?? ''}
                                  onChange={(e) =>
                                    updateSubNode(node.id, sub.id, { followup: e.target.value })
                                  }
                                />
                              ) : (
                                <span />
                              )}
                              {!isBlankSub && (
                                <button
                                  type="button"
                                  className="icon-btn"
                                  title="删除子交付"
                                  onClick={() => removeSubNode(node.id, sub.id)}
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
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
