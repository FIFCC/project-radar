import { useState } from 'react';
import type { BoardItem } from '../types/board';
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
  const [mobileTab, setMobileTab] = useState<'watch' | 'sync'>('watch');

  const activeBoards = boards.filter((b) => !b.archived && b.title.trim().length > 0);

  const watchItems = activeBoards
    .map((board) => ({ board, health: evaluateBoardHealth(board) }))
    .filter(({ health }) => health.level === 'red' || health.level === 'yellow')
    .sort((a, b) => (a.health.level === 'red' ? -1 : 1) - (b.health.level === 'red' ? -1 : 1));

  // 聚合：具体勾选的小交付子项 + 具体勾选的阶段节点 + 项目级自由备注同步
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
            meta: sub.done ? '已完成待同步' : '小交付'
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
              需盯进度 ({watchItems.length})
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
        <button type="button" className="btn-ghost" onClick={() => setCollapsed((v) => !v)}>
          {collapsed ? '展开' : '收起'}
        </button>
      </div>

      <div className={`brief-grid ${collapsed ? 'hidden' : ''}`}>
        <div className={`brief-box ${mobileTab !== 'watch' ? 'mobile-hidden' : ''}`}>
          <div className="brief-box-label">
            <span>需要盯的进度</span>
            <span>{watchItems.length} 项</span>
          </div>
          <div className="brief-list">
            {watchItems.length === 0 ? (
              <div className="brief-empty">暂无紧迫事项</div>
            ) : (
              watchItems.map(({ board, health }) => {
                const curNode = board.nodes.find((n) => !isNodeCompleted(n) && n.name.trim());
                const rec = formatRecurrenceLabel(board.recurrence);
                const followup = getCurrentFollowup(board);
                const meta =
                  followup !== '待更新'
                    ? followup
                    : formatDateRange(board.startDate, board.ddlDate, board.recurrence);
                return (
                  <div
                    key={board.id}
                    className="brief-item"
                    data-ctx="brief"
                    data-board-id={board.id}
                    data-brief-kind="watch"
                    onClick={() => onFocusBoard(board.id)}
                  >
                    <div className="brief-item-left">
                      <span className={`s-dot ${health.level}`} />
                      <span className="brief-item-text">
                        {rec ? `↻ ` : ''}
                        {board.title}
                        {curNode ? ` · ${curNode.name}` : ''}
                      </span>
                    </div>
                    <span className="brief-item-meta">{meta}</span>
                  </div>
                );
              })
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
