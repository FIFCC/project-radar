import { useEffect, useRef, useState } from 'react';
import type { BoardItem, HealthLevel, QuickTask } from '../types/board';
import {
  evaluateBoardHealth,
  formatDateRange,
  formatRecurrenceLabel,
  formatShortDate,
  getCurrentFollowup,
  getValidSubNodes,
  isNodeCompleted,
  parseYmd
} from '../services/healthEngine';
import {
  clearFlosDrag,
  getActiveFlosDrag,
  readFlosDragFromDrop,
  startFlosDrag,
  type BriefBoxKind,
  type FlosDragPayload
} from '../services/dragPayload';

interface BriefSectionProps {
  boards: BoardItem[];
  quickTasks: QuickTask[];
  renamingQuickTaskId: string | null;
  onFocusBoard: (boardId: string) => void;
  onAddQuickTask: (title: string) => void;
  onToggleQuickTaskDone: (taskId: string) => void;
  onToggleQuickTaskWatch: (taskId: string) => void;
  onToggleQuickTaskSync: (taskId: string) => void;
  onCommitRenameQuickTask: (taskId: string, title: string) => void;
  onCancelRenameQuickTask: () => void;
  onReorderQuickTasks: (fromId: string, toId: string) => void;
  onClearDoneQuickTasks: () => void;
  onDropToBriefBox: (payload: FlosDragPayload, targetBox: BriefBoxKind) => void;
}

interface WatchBriefEntry {
  key: string;
  boardId?: string;
  nodeId?: string;
  subId?: string;
  quickTaskId?: string;
  dotLevel: HealthLevel;
  displayText: string;
  meta: string;
  priority: number;
}

interface SyncBriefEntry {
  key: string;
  boardId?: string;
  nodeId?: string;
  subId?: string;
  quickTaskId?: string;
  prefix: string;
  detailText: string;
  meta: string;
}

function getQuickTaskUrgency(task: QuickTask): { level: HealthLevel; meta: string; autoWatch: boolean } {
  if (task.dueDate) {
    const due = parseYmd(task.dueDate);
    if (due) {
      const now = new Date();
      const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      const daysLeft = Math.round((due.getTime() - today.getTime()) / (24 * 60 * 60 * 1000));
      if (daysLeft < 0) {
        return { level: 'red', meta: task.followup?.trim() || `已超期 ${Math.abs(daysLeft)} 天`, autoWatch: true };
      }
      if (daysLeft <= 1) {
        return {
          level: 'red',
          meta: task.followup?.trim() || (daysLeft === 0 ? '今日截止' : '剩 1 天'),
          autoWatch: true
        };
      }
      if (daysLeft <= 2) {
        return { level: 'yellow', meta: task.followup?.trim() || `剩 ${daysLeft} 天`, autoWatch: true };
      }
    }
  }
  return {
    level: 'yellow',
    meta: task.followup?.trim() || (task.dueDate ? `截止 ${formatShortDate(task.dueDate)}` : '随手小事'),
    autoWatch: false
  };
}

export function BriefSection({
  boards,
  quickTasks,
  renamingQuickTaskId,
  onFocusBoard,
  onAddQuickTask,
  onToggleQuickTaskDone,
  onToggleQuickTaskWatch,
  onToggleQuickTaskSync,
  onCommitRenameQuickTask,
  onCancelRenameQuickTask,
  onReorderQuickTasks,
  onClearDoneQuickTasks,
  onDropToBriefBox
}: BriefSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileTab, setMobileTab] = useState<'watch' | 'sync' | 'quick'>('watch');
  const [popupKind, setPopupKind] = useState<'watch' | 'sync' | 'quick' | null>(null);

  const [quickDraft, setQuickDraft] = useState('');
  const [renameDraft, setRenameDraft] = useState('');
  const [dragQuickId, setDragQuickId] = useState<string | null>(null);
  const [overQuickId, setOverQuickId] = useState<string | null>(null);
  const [highlightQuickId, setHighlightQuickId] = useState<string | null>(null);
  const [dropBox, setDropBox] = useState<BriefBoxKind | null>(null);
  const [draggingBriefKey, setDraggingBriefKey] = useState<string | null>(null);

  const renameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!popupKind) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.ctx-menu, .popover')) return;
      setPopupKind(null);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [popupKind]);

  useEffect(() => {
    if (renamingQuickTaskId) {
      const target = quickTasks.find((t) => t.id === renamingQuickTaskId);
      setRenameDraft(target?.title ?? '');
      setTimeout(() => {
        renameRef.current?.focus();
        renameRef.current?.select();
      }, 20);
    }
  }, [renamingQuickTaskId, quickTasks]);

  const activeBoards = boards.filter((b) => !b.archived && b.title.trim().length > 0);
  const pendingQuickCount = quickTasks.filter((t) => !t.done).length;
  const doneQuickCount = quickTasks.filter((t) => t.done).length;

  // 1. 需要盯的进度：项目重点盯节点/小交付 + 红黄预警项目 + 转入盯防或临期的随手小事
  const watchEntries: WatchBriefEntry[] = [];

  for (const task of quickTasks) {
    if (task.done || !task.title.trim()) continue;
    const urg = getQuickTaskUrgency(task);
    if (task.needWatch || urg.autoWatch) {
      watchEntries.push({
        key: `watch:qt:${task.id}`,
        quickTaskId: task.id,
        dotLevel: urg.level,
        displayText: `小事 · ${task.title}`,
        meta: urg.meta,
        priority: urg.level === 'red' ? 0 : 1
      });
    }
  }

  for (const board of activeBoards) {
    const health = evaluateBoardHealth(board);
    const rec = formatRecurrenceLabel(board.recurrence);
    let hasPinnedSubOrNode = false;

    for (const node of board.nodes) {
      if (!node.name.trim()) continue;
      if (node.needWatch && !isNodeCompleted(node)) {
        hasPinnedSubOrNode = true;
        watchEntries.push({
          key: `watch:${board.id}:${node.id}`,
          boardId: board.id,
          nodeId: node.id,
          dotLevel: health.level === 'red' ? 'red' : 'yellow',
          displayText: `${board.title} · ${node.name}`,
          meta: node.followup.trim() || '重点盯',
          priority: health.level === 'red' ? 0 : 1
        });
      }
      for (const sub of getValidSubNodes(node)) {
        if (sub.needWatch && !sub.done) {
          hasPinnedSubOrNode = true;
          const dueLabel = sub.dueDate ? formatShortDate(sub.dueDate) : '';
          const noteText = sub.followup?.trim() || node.followup.trim();
          const meta =
            dueLabel && noteText
              ? `${dueLabel} · ${noteText}`
              : noteText || dueLabel || '重点盯';
          watchEntries.push({
            key: `watch:${board.id}:${node.id}:${sub.id}`,
            boardId: board.id,
            nodeId: node.id,
            subId: sub.id,
            dotLevel: health.level === 'red' ? 'red' : 'yellow',
            displayText: `${board.title} · ${node.name} / ${sub.name}`,
            meta,
            priority: health.level === 'red' ? 0 : 1
          });
        }
      }
    }

    if ((health.level === 'red' || health.level === 'yellow') && !hasPinnedSubOrNode) {
      const curNode = board.nodes.find((n) => !isNodeCompleted(n) && n.name.trim());
      const followup = getCurrentFollowup(board);
      const meta =
        followup !== '待更新'
          ? followup
          : formatDateRange(board.startDate, board.ddlDate, board.recurrence);
      watchEntries.push({
        key: `watch:${board.id}:auto`,
        boardId: board.id,
        dotLevel: health.level,
        displayText: `${rec ? '↻ ' : ''}${board.title}${curNode ? ` · ${curNode.name}` : ''}`,
        meta,
        priority: health.level === 'red' ? 0 : 2
      });
    }
  }
  watchEntries.sort((a, b) => a.priority - b.priority);

  // 2. 需要同步的信息：转入同步的随手小事 + 项目小交付/节点 + 项目级备注
  const syncEntries: SyncBriefEntry[] = [];

  for (const task of quickTasks) {
    if (!task.needSync || !task.title.trim()) continue;
    syncEntries.push({
      key: `sync:qt:${task.id}`,
      quickTaskId: task.id,
      prefix: '小事',
      detailText: task.title,
      meta: task.followup?.trim() || (task.done ? '已完成待同步' : '待同步')
    });
  }

  for (const board of activeBoards) {
    let hasGranularSync = false;

    for (const node of board.nodes) {
      if (!node.name.trim()) continue;
      if (node.needSync) {
        hasGranularSync = true;
        syncEntries.push({
          key: `${board.id}:${node.id}`,
          boardId: board.id,
          nodeId: node.id,
          prefix: board.title,
          detailText: node.name,
          meta: node.followup.trim() || '阶段节点'
        });
      }
      for (const sub of getValidSubNodes(node)) {
        if (sub.needSync) {
          hasGranularSync = true;
          const dueLabel = sub.dueDate ? formatShortDate(sub.dueDate) : '';
          syncEntries.push({
            key: `${board.id}:${node.id}:${sub.id}`,
            boardId: board.id,
            nodeId: node.id,
            subId: sub.id,
            prefix: board.title,
            detailText: `${node.name} / ${sub.name}`,
            meta:
              sub.followup?.trim() ||
              (sub.done ? '已完成待同步' : dueLabel ? `截止 ${dueLabel}` : '小交付')
          });
        }
      }
    }

    if (board.needSync && (board.syncSummary.trim() || !hasGranularSync)) {
      syncEntries.push({
        key: `${board.id}:board`,
        boardId: board.id,
        prefix: board.title,
        detailText: board.syncSummary.trim() || board.notes.trim() || '有新信息待同步',
        meta: '查看 →'
      });
    }
  }

  const focusQuickTask = (taskId: string, inPopup = false) => {
    if (inPopup) {
      setPopupKind('quick');
    } else {
      setMobileTab('quick');
    }
    setHighlightQuickId(taskId);
    window.setTimeout(() => setHighlightQuickId(null), 1300);
  };

  const submitQuickTask = () => {
    const trimmed = quickDraft.trim();
    if (!trimmed) return;
    onAddQuickTask(trimmed);
    setQuickDraft('');
  };

  const sortedQuickTasks = [
    ...quickTasks.filter((t) => !t.done),
    ...quickTasks.filter((t) => t.done)
  ];

  const canAcceptBoxDrop = (targetBox: BriefBoxKind): boolean => {
    const payload = getActiveFlosDrag();
    if (!payload) return false;
    if (payload.fromBox === targetBox) return false;
    return true;
  };

  const makeBoxDropHandlers = (targetBox: BriefBoxKind) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!canAcceptBoxDrop(targetBox)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if (dropBox !== targetBox) setDropBox(targetBox);
    },
    onDragLeave: (e: React.DragEvent) => {
      if (dropBox !== targetBox) return;
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
        setDropBox(null);
      }
    },
    onDrop: (e: React.DragEvent) => {
      const payload = readFlosDragFromDrop(e.dataTransfer);
      setDropBox(null);
      if (!payload || payload.fromBox === targetBox) return;
      e.preventDefault();
      clearFlosDrag();
      onDropToBriefBox(payload, targetBox);
    }
  });

  const renderWatchItems = (inPopup = false) =>
    watchEntries.length === 0 ? (
      <div className="brief-empty">暂无紧迫事项</div>
    ) : (
      watchEntries.map((entry) => (
        <div
          key={entry.key}
          draggable
          className={`brief-item ${draggingBriefKey === entry.key ? 'is-dragging' : ''}`}
          data-ctx="brief"
          data-board-id={entry.boardId || ''}
          data-node-id={entry.nodeId || ''}
          data-sub-id={entry.subId || ''}
          data-quick-id={entry.quickTaskId || ''}
          data-brief-kind="watch"
          title={`${entry.displayText} — ${entry.meta}`}
          onDragStart={(e) => {
            setDraggingBriefKey(entry.key);
            e.dataTransfer.effectAllowed = 'move';
            startFlosDrag(
              e.dataTransfer,
              {
                source: 'brief',
                fromBox: 'watch',
                boardId: entry.boardId,
                nodeId: entry.nodeId,
                subId: entry.subId,
                quickTaskId: entry.quickTaskId
              },
              entry.key
            );
          }}
          onDragEnd={() => {
            setDraggingBriefKey(null);
            setDropBox(null);
            clearFlosDrag();
          }}
          onClick={() => {
            if (entry.boardId) {
              if (inPopup) setPopupKind(null);
              onFocusBoard(entry.boardId);
            } else if (entry.quickTaskId) {
              focusQuickTask(entry.quickTaskId, inPopup);
            }
          }}
        >
          <div className="brief-item-left">
            <span className={`s-dot ${entry.dotLevel}`} />
            <span className="brief-item-text">{entry.displayText}</span>
          </div>
          <span className="brief-item-meta">{entry.meta}</span>
        </div>
      ))
    );

  const renderSyncItems = (inPopup = false) =>
    syncEntries.length === 0 ? (
      <div className="brief-empty">暂无待同步信息</div>
    ) : (
      syncEntries.map((entry) => (
        <div
          key={entry.key}
          draggable
          className={`brief-item ${draggingBriefKey === entry.key ? 'is-dragging' : ''}`}
          data-ctx="brief"
          data-board-id={entry.boardId || ''}
          data-node-id={entry.nodeId || ''}
          data-sub-id={entry.subId || ''}
          data-quick-id={entry.quickTaskId || ''}
          data-brief-kind="sync"
          title={`${entry.prefix} · ${entry.detailText} — ${entry.meta}`}
          onDragStart={(e) => {
            setDraggingBriefKey(entry.key);
            e.dataTransfer.effectAllowed = 'move';
            startFlosDrag(
              e.dataTransfer,
              {
                source: 'brief',
                fromBox: 'sync',
                boardId: entry.boardId,
                nodeId: entry.nodeId,
                subId: entry.subId,
                quickTaskId: entry.quickTaskId
              },
              entry.key
            );
          }}
          onDragEnd={() => {
            setDraggingBriefKey(null);
            setDropBox(null);
            clearFlosDrag();
          }}
          onClick={() => {
            if (entry.boardId) {
              if (inPopup) setPopupKind(null);
              onFocusBoard(entry.boardId);
            } else if (entry.quickTaskId) {
              focusQuickTask(entry.quickTaskId, inPopup);
            }
          }}
        >
          <div className="brief-item-left">
            <span className="s-dot gray" />
            <span className="brief-item-text">
              <strong>{entry.prefix}</strong> · {entry.detailText}
            </span>
          </div>
          <span className="brief-item-meta">{entry.meta}</span>
        </div>
      ))
    );

  const renderQuickInputBar = () => (
    <div className="quick-input-bar">
      <input
        className="quick-add-input"
        placeholder="+ 记一件零碎小事，回车新建…"
        value={quickDraft}
        onChange={(e) => setQuickDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submitQuickTask();
          }
        }}
      />
      {quickDraft.trim() && (
        <button type="button" className="quick-add-btn" onClick={submitQuickTask}>
          添加
        </button>
      )}
    </div>
  );

  const renderQuickItems = () =>
    sortedQuickTasks.length === 0 ? (
      <div className="brief-empty">零碎小事随手记在这里，不必新开项目</div>
    ) : (
      sortedQuickTasks.map((task) => {
        const isRenaming = renamingQuickTaskId === task.id;
        return (
          <div
            key={task.id}
            draggable={!isRenaming}
            className={[
              'quick-task-row',
              task.done ? 'done' : '',
              highlightQuickId === task.id ? 'highlight' : '',
              dragQuickId === task.id ? 'is-dragging' : '',
              overQuickId === task.id && dragQuickId !== task.id ? 'drag-over-top' : ''
            ]
              .filter(Boolean)
              .join(' ')}
            data-ctx="quicktask"
            data-quick-id={task.id}
            onDragStart={(e) => {
              setDragQuickId(task.id);
              e.dataTransfer.effectAllowed = 'move';
              startFlosDrag(
                e.dataTransfer,
                { source: 'quicktask', fromBox: 'quick', quickTaskId: task.id },
                `qt:${task.id}`
              );
            }}
            onDragOver={(e) => {
              if (!dragQuickId || dragQuickId === task.id) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
              setOverQuickId(task.id);
            }}
            onDragLeave={() => {
              if (overQuickId === task.id) setOverQuickId(null);
            }}
            onDrop={(e) => {
              if (!dragQuickId) return;
              e.preventDefault();
              e.stopPropagation();
              if (dragQuickId !== task.id) onReorderQuickTasks(dragQuickId, task.id);
              setDragQuickId(null);
              setOverQuickId(null);
              clearFlosDrag();
            }}
            onDragEnd={() => {
              setDragQuickId(null);
              setOverQuickId(null);
              setDropBox(null);
              clearFlosDrag();
            }}
          >
            {isRenaming ? (
              <input
                ref={renameRef}
                className="inline-rename-input"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                onBlur={() => onCommitRenameQuickTask(task.id, renameDraft)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onCommitRenameQuickTask(task.id, renameDraft);
                  if (e.key === 'Escape') onCancelRenameQuickTask();
                }}
              />
            ) : (
              <>
                <div
                  className="quick-task-main"
                  onClick={() => onToggleQuickTaskDone(task.id)}
                >
                  <span className="board-sub-check">{task.done ? '✓' : '○'}</span>
                  <div className="quick-task-texts">
                    <span className="quick-task-title">{task.title}</span>
                    {!task.done && (task.followup?.trim() || task.dueDate) && (
                      <span className="quick-task-sub">
                        {task.dueDate ? formatShortDate(task.dueDate) : ''}
                        {task.dueDate && task.followup?.trim() ? ' · ' : ''}
                        {task.followup?.trim() ? task.followup : ''}
                      </span>
                    )}
                  </div>
                </div>

                <div className="quick-task-actions">
                  {!task.done && (
                    <button
                      type="button"
                      className={`quick-pin-btn ${task.needWatch ? 'active' : ''}`}
                      title={task.needWatch ? '移出「需盯进度」' : '转到「需盯进度」'}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleQuickTaskWatch(task.id);
                      }}
                    >
                      盯
                    </button>
                  )}
                  <button
                    type="button"
                    className={`quick-pin-btn ${task.needSync ? 'active' : ''}`}
                    title={task.needSync ? '移出「需同步信息」' : '转到「需同步信息」'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleQuickTaskSync(task.id);
                    }}
                  >
                    同
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })
    );

  return (
    <section className="brief-section">
      <div className={`brief-head ${collapsed ? 'collapsed' : ''}`}>
        <div className="brief-title-group">
          <span className="brief-desktop-title">今日聚焦</span>
          <div className="brief-mobile-tabs">
            <button
              type="button"
              className={`brief-tab-btn ${mobileTab === 'watch' ? 'active' : ''}`}
              onClick={() => {
                setMobileTab('watch');
                if (collapsed) setCollapsed(false);
              }}
            >
              需盯 ({watchEntries.length})
            </button>
            <button
              type="button"
              className={`brief-tab-btn ${mobileTab === 'sync' ? 'active' : ''}`}
              onClick={() => {
                setMobileTab('sync');
                if (collapsed) setCollapsed(false);
              }}
            >
              需同步 ({syncEntries.length})
            </button>
            <button
              type="button"
              className={`brief-tab-btn ${mobileTab === 'quick' ? 'active' : ''}`}
              onClick={() => {
                setMobileTab('quick');
                if (collapsed) setCollapsed(false);
              }}
            >
              随手记 ({pendingQuickCount})
            </button>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
          <button type="button" className="btn-ghost" onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? '展开' : '收起'}
          </button>
        </div>
      </div>

      <div className={`brief-grid brief-grid-3 ${collapsed ? 'hidden' : ''}`}>
        {/* 栏 1：需要盯的进度 */}
        <div
          className={`brief-box ${mobileTab !== 'watch' ? 'mobile-hidden' : ''} ${
            dropBox === 'watch' ? 'drop-target' : ''
          }`}
          {...makeBoxDropHandlers('watch')}
        >
          <div className="brief-box-label">
            <span>{dropBox === 'watch' ? '松手移入「需要盯的进度」' : '需要盯的进度'}</span>
            <span className="brief-box-tools">
              <span>{watchEntries.length} 项</span>
              <button
                type="button"
                className="brief-pop-btn"
                title="弹出查看全部「需要盯的进度」"
                onClick={() => setPopupKind('watch')}
              >
                弹出 ⤢
              </button>
            </span>
          </div>
          <div className="brief-list">{renderWatchItems(false)}</div>
        </div>

        {/* 栏 2：需要同步的信息 */}
        <div
          className={`brief-box ${mobileTab !== 'sync' ? 'mobile-hidden' : ''} ${
            dropBox === 'sync' ? 'drop-target' : ''
          }`}
          {...makeBoxDropHandlers('sync')}
        >
          <div className="brief-box-label">
            <span>{dropBox === 'sync' ? '松手移入「需要同步的信息」' : '需要同步的信息'}</span>
            <span className="brief-box-tools">
              <span>{syncEntries.length} 条</span>
              <button
                type="button"
                className="brief-pop-btn"
                title="弹出查看全部「需要同步的信息」"
                onClick={() => setPopupKind('sync')}
              >
                弹出 ⤢
              </button>
            </span>
          </div>
          <div className="brief-list">{renderSyncItems(false)}</div>
        </div>

        {/* 栏 3：随手小事速记（随时新建，可一键转到左边两栏） */}
        <div
          className={`brief-box quick-box ${mobileTab !== 'quick' ? 'mobile-hidden' : ''} ${
            dropBox === 'quick' ? 'drop-target' : ''
          }`}
          {...makeBoxDropHandlers('quick')}
        >
          <div className="brief-box-label">
            <span>{dropBox === 'quick' ? '松手移入「随手小事」' : '随手小事（速记）'}</span>
            <span className="brief-box-tools">
              {doneQuickCount > 0 && (
                <button
                  type="button"
                  className="quick-clear-link"
                  onClick={onClearDoneQuickTasks}
                >
                  清理已完成
                </button>
              )}
              <span>{pendingQuickCount} 待办</span>
              <button
                type="button"
                className="brief-pop-btn"
                title="弹出查看全部「随手小事」"
                onClick={() => setPopupKind('quick')}
              >
                弹出 ⤢
              </button>
            </span>
          </div>

          {renderQuickInputBar()}
          <div className="brief-list">{renderQuickItems()}</div>
        </div>
      </div>

      {/* 每栏独立弹出浮层：完整浏览与操作，不挤压下方看板空间 */}
      {popupKind && (
        <div className="brief-modal-backdrop" onClick={() => setPopupKind(null)}>
          <div className="modal-card brief-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head brief-modal-head">
              <div className="brief-modal-tabs">
                <button
                  type="button"
                  className={`brief-tab-btn ${popupKind === 'watch' ? 'active' : ''} ${
                    dropBox === 'watch' ? 'drop-target-tab' : ''
                  }`}
                  onClick={() => setPopupKind('watch')}
                  {...makeBoxDropHandlers('watch')}
                >
                  需盯 ({watchEntries.length})
                </button>
                <button
                  type="button"
                  className={`brief-tab-btn ${popupKind === 'sync' ? 'active' : ''} ${
                    dropBox === 'sync' ? 'drop-target-tab' : ''
                  }`}
                  onClick={() => setPopupKind('sync')}
                  {...makeBoxDropHandlers('sync')}
                >
                  需同步 ({syncEntries.length})
                </button>
                <button
                  type="button"
                  className={`brief-tab-btn ${popupKind === 'quick' ? 'active' : ''} ${
                    dropBox === 'quick' ? 'drop-target-tab' : ''
                  }`}
                  onClick={() => setPopupKind('quick')}
                  {...makeBoxDropHandlers('quick')}
                >
                  随手小事 ({pendingQuickCount})
                </button>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {popupKind === 'quick' && doneQuickCount > 0 && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={onClearDoneQuickTasks}
                  >
                    清理
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn"
                  title="关闭"
                  onClick={() => setPopupKind(null)}
                >
                  ×
                </button>
              </div>
            </div>

            <div className="modal-body brief-modal-body">
              {popupKind === 'quick' && renderQuickInputBar()}
              <div className="brief-modal-list">
                {popupKind === 'watch' && renderWatchItems(true)}
                {popupKind === 'sync' && renderSyncItems(true)}
                {popupKind === 'quick' && renderQuickItems()}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
