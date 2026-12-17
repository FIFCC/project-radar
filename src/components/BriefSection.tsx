import { useState } from 'react';
import type { BoardItem, HealthLevel } from '../types/board';
import {
  evaluateBoardHealth,
  formatDateRange,
  formatRecurrenceLabel,
  getCurrentFollowup,
  getValidSubNodes,
  isNodeCompleted
} from '../services/healthEngine';

interface BriefSectionProps {
  boards: BoardItem[];
  onFocusBoard: (boardId: string) => void;
}

interface WatchBriefEntry {
  key: string;
  boardId: string;
  nodeId?: string;
  subId?: string;
  isManualPin: boolean;
  dotLevel: HealthLevel;
  displayText: string;
  meta: string;
  priority: number;
}

interface SyncBriefEntry {
  key: string;
  boardId: string;
  nodeId?: string;
  subId?: string;
  boardTitle: string;
  detailText: string;
  meta: string;
}

export function BriefSection({ boards, onFocusBoard }: BriefSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedAll, setExpandedAll] = useState(false);
  const [mobileTab, setMobileTab] = useState<'watch' | 'sync'>('watch');

  const activeBoards = boards.filter((b) => !b.archived && b.title.trim().length > 0);

  // 1. 需要盯的进度：手动指定盯防的未完成节点/小交付 + 自动预警的红黄项目
  const watchEntries: WatchBriefEntry[] = [];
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
          isManualPin: true,
          dotLevel: health.level === 'red' ? 'red' : 'yellow',
          displayText: `${board.title} · ${node.name}`,
          meta: node.followup.trim() || '重点盯',
          priority: health.level === 'red' ? 0 : 1
        });
      }
      for (const sub of getValidSubNodes(node)) {
        if (sub.needWatch && !sub.done) {
          hasPinnedSubOrNode = true;
          watchEntries.push({
            key: `watch:${board.id}:${node.id}:${sub.id}`,
            boardId: board.id,
            nodeId: node.id,
            subId: sub.id,
            isManualPin: true,
            dotLevel: health.level === 'red' ? 'red' : 'yellow',
            displayText: `${board.title} · ${node.name} / ${sub.name}`,
            meta: sub.followup?.trim() || node.followup.trim() || '重点盯',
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
        isManualPin: false,
        dotLevel: health.level,
        displayText: `${rec ? '↻ ' : ''}${board.title}${curNode ? ` · ${curNode.name}` : ''}`,
        meta,
        priority: health.level === 'red' ? 0 : 2
      });
    }
  }
  watchEntries.sort((a, b) => a.priority - b.priority);

  // 2. 需要同步的信息：具体勾选的小交付子项 + 具体勾选的阶段节点 + 项目级自由备注同步
  const syncEntries: SyncBriefEntry[] = [];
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
          boardTitle: board.title,
          detailText: node.name,
          meta: node.followup.trim() || '阶段节点'
        });
      }
      for (const sub of getValidSubNodes(node)) {
        if (sub.needSync) {
          hasGranularSync = true;
          syncEntries.push({
            key: `${board.id}:${node.id}:${sub.id}`,
            boardId: board.id,
            nodeId: node.id,
            subId: sub.id,
            boardTitle: board.title,
            detailText: `${node.name} / ${sub.name}`,
            meta: sub.followup?.trim() || (sub.done ? '已完成待同步' : '小交付')
          });
        }
      }
    }

    if (board.needSync && (board.syncSummary.trim() || !hasGranularSync)) {
      syncEntries.push({
        key: `${board.id}:board`,
        boardId: board.id,
        boardTitle: board.title,
        detailText: board.syncSummary.trim() || board.notes.trim() || '有新信息待同步',
        meta: '查看 →'
      });
    }
  }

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
              需盯进度 ({watchEntries.length})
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
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {!collapsed && (watchEntries.length > 4 || syncEntries.length > 4) && (
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setExpandedAll((v) => !v)}
            >
              {expandedAll ? '适中高度' : '展开全部'}
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={() => setCollapsed((v) => !v)}>
            {collapsed ? '展开' : '收起'}
          </button>
        </div>
      </div>

      <div className={`brief-grid ${collapsed ? 'hidden' : ''} ${expandedAll ? 'expanded-all' : ''}`}>
        <div className={`brief-box ${mobileTab !== 'watch' ? 'mobile-hidden' : ''}`}>
          <div className="brief-box-label">
            <span>需要盯的进度</span>
            <span>{watchEntries.length} 项</span>
          </div>
          <div className="brief-list">
            {watchEntries.length === 0 ? (
              <div className="brief-empty">暂无紧迫事项</div>
            ) : (
              watchEntries.map((entry) => (
                <div
                  key={entry.key}
                  className="brief-item"
                  data-ctx="brief"
                  data-board-id={entry.boardId}
                  data-node-id={entry.nodeId || ''}
                  data-sub-id={entry.subId || ''}
                  data-brief-kind="watch"
                  onClick={() => onFocusBoard(entry.boardId)}
                >
                  <div className="brief-item-left">
                    <span className={`s-dot ${entry.dotLevel}`} />
                    <span className="brief-item-text">{entry.displayText}</span>
                  </div>
                  <span className="brief-item-meta">{entry.meta}</span>
                </div>
              ))
            )}
          </div>
        </div>

        <div className={`brief-box ${mobileTab !== 'sync' ? 'mobile-hidden' : ''}`}>
          <div className="brief-box-label">
            <span>需要同步的信息</span>
            <span>{syncEntries.length} 条</span>
          </div>
          <div className="brief-list">
            {syncEntries.length === 0 ? (
              <div className="brief-empty">暂无待同步信息</div>
            ) : (
              syncEntries.map((entry) => (
                <div
                  key={entry.key}
                  className="brief-item"
                  data-ctx="brief"
                  data-board-id={entry.boardId}
                  data-node-id={entry.nodeId || ''}
                  data-sub-id={entry.subId || ''}
                  data-brief-kind="sync"
                  onClick={() => onFocusBoard(entry.boardId)}
                >
                  <div className="brief-item-left">
                    <span className="s-dot gray" />
                    <span className="brief-item-text">
                      <strong>{entry.boardTitle}</strong> · {entry.detailText}
                    </span>
                  </div>
                  <span className="brief-item-meta">{entry.meta}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
