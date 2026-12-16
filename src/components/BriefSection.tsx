import { useState } from 'react';
import type { BoardItem } from '../types/board';
import {
  evaluateBoardHealth,
  formatDateRange,
  formatRecurrenceLabel,
  getCurrentFollowup,
  isNodeCompleted
} from '../services/healthEngine';

interface BriefSectionProps {
  boards: BoardItem[];
  onFocusBoard: (boardId: string) => void;
}

export function BriefSection({ boards, onFocusBoard }: BriefSectionProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileTab, setMobileTab] = useState<'watch' | 'sync'>('watch');

  const activeBoards = boards.filter((b) => !b.archived && b.title.trim().length > 0);

  const watchItems = activeBoards
    .map((board) => ({ board, health: evaluateBoardHealth(board) }))
    .filter(({ health }) => health.level === 'red' || health.level === 'yellow')
    .sort((a, b) => (a.health.level === 'red' ? -1 : 1) - (b.health.level === 'red' ? -1 : 1));

  const syncItems = activeBoards.filter((b) => b.needSync);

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
              需同步 ({syncItems.length})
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
            <span>{syncItems.length} 条</span>
          </div>
          <div className="brief-list">
            {syncItems.length === 0 ? (
              <div className="brief-empty">暂无待同步信息</div>
            ) : (
              syncItems.map((board) => (
                <div
                  key={board.id}
                  className="brief-item"
                  data-ctx="brief"
                  data-board-id={board.id}
                  data-brief-kind="sync"
                  onClick={() => onFocusBoard(board.id)}
                >
                  <div className="brief-item-left">
                    <span className="s-dot gray" />
                    <span className="brief-item-text">
                      <strong>{board.title}</strong>：{board.syncSummary || board.notes || '有新信息待同步'}
                    </span>
                  </div>
                  <span className="brief-item-meta">查看 →</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
