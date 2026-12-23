import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BoardItem, Category } from '../types/board';
import {
  evaluateBoardHealth,
  formatDateRange,
  formatRecurrenceLabel,
  formatShortDate,
  getActiveNodeIndex,
  getCurrentFollowup,
  getValidSubNodes,
  isBlankBoard,
  isNodeCompleted
} from '../services/healthEngine';
import {
  clearFlosDrag,
  getActiveFlosDrag,
  readFlosDragFromDrop,
  startFlosDrag
} from '../services/dragPayload';

interface BoardTrackProps {
  boards: BoardItem[];
  categories: Category[];
  viewArchive: boolean;
  enteringBoardId: string | null;
  highlightBoardId: string | null;
  renamingBoardId: string | null;
  renamingNode: { boardId: string; nodeId: string } | null;
  flipTrigger: number;
  onOpenDetail: (boardId: string) => void;
  onToggleCollapse: (boardId: string) => void;
  onToggleNodeDone: (boardId: string, nodeId: string) => void;
  onToggleSubNodeDone: (boardId: string, nodeId: string, subId: string) => void;
  onAdvanceCycle: (boardId: string) => void;
  onOpenFollowupPopover: (
    boardId: string,
    nodeId: string,
    x: number,
    y: number,
    subId?: string
  ) => void;
  onCommitRenameBoard: (boardId: string, name: string) => void;
  onCancelRenameBoard: () => void;
  onCommitRenameNode: (boardId: string, nodeId: string, name: string) => void;
  onCancelRenameNode: () => void;
  onReorderBoards: (fromBoardId: string, toBoardId: string) => void;
  onReorderNodes: (boardId: string, fromNodeId: string, toNodeId: string) => void;
  onMoveQuickTaskToBoard: (taskId: string, boardId: string, nodeId?: string) => void;
}

export function BoardTrack({
  boards,
  categories,
  viewArchive,
  enteringBoardId,
  highlightBoardId,
  renamingBoardId,
  renamingNode,
  flipTrigger,
  onOpenDetail,
  onToggleCollapse,
  onToggleNodeDone,
  onToggleSubNodeDone,
  onAdvanceCycle,
  onOpenFollowupPopover,
  onCommitRenameBoard,
  onCancelRenameBoard,
  onCommitRenameNode,
  onCancelRenameNode,
  onReorderBoards,
  onReorderNodes,
  onMoveQuickTaskToBoard
}: BoardTrackProps) {
  const trackWrapRef = useRef<HTMLDivElement>(null);
  const columnsRef = useRef<HTMLDivElement>(null);
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());

  const [boardNameDraft, setBoardNameDraft] = useState('');
  const [nodeNameDraft, setNodeNameDraft] = useState('');
  const [subExpandedMap, setSubExpandedMap] = useState<Record<string, boolean>>({});
  const [dragBoardId, setDragBoardId] = useState<string | null>(null);
  const [overBoardId, setOverBoardId] = useState<string | null>(null);
  const [dragNode, setDragNode] = useState<{ boardId: string; nodeId: string } | null>(null);
  const [overNode, setOverNode] = useState<{ boardId: string; nodeId: string } | null>(null);
  const [dragSubId, setDragSubId] = useState<string | null>(null);
  const [dropQuickBoardId, setDropQuickBoardId] = useState<string | null>(null);
  const [dropQuickNode, setDropQuickNode] = useState<{ boardId: string; nodeId: string } | null>(
    null
  );
  const boardRenameRef = useRef<HTMLInputElement>(null);
  const nodeRenameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const clearDropHighlight = () => {
      setDropQuickBoardId(null);
      setDropQuickNode(null);
    };
    window.addEventListener('dragend', clearDropHighlight);
    return () => window.removeEventListener('dragend', clearDropHighlight);
  }, []);

  useEffect(() => {
    if (renamingBoardId) {
      const target = boards.find((b) => b.id === renamingBoardId);
      setBoardNameDraft(target?.title ?? '');
      setTimeout(() => {
        boardRenameRef.current?.focus();
        boardRenameRef.current?.select();
      }, 20);
    }
  }, [renamingBoardId, boards]);

  useEffect(() => {
    if (renamingNode) {
      const board = boards.find((b) => b.id === renamingNode.boardId);
      const node = board?.nodes.find((n) => n.id === renamingNode.nodeId);
      setNodeNameDraft(node?.name ?? '');
      setTimeout(() => {
        nodeRenameRef.current?.focus();
        nodeRenameRef.current?.select();
      }, 20);
    }
  }, [renamingNode, boards]);

  // FLIP 平移挪动动画：新建插入最左(或手机最上)时，旧列平滑向后移位
  useLayoutEffect(() => {
    const container = columnsRef.current;
    if (!container) return;

    const prevRects = prevRectsRef.current;
    if (flipTrigger > 0 && prevRects.size > 0) {
      const nodes = container.querySelectorAll<HTMLElement>('.board-col');
      nodes.forEach((el) => {
        const id = el.dataset.boardId;
        if (!id || id === enteringBoardId) return;
        const oldRect = prevRects.get(id);
        if (!oldRect) return;
        const newRect = el.getBoundingClientRect();
        const dx = oldRect.left - newRect.left;
        const dy = oldRect.top - newRect.top;
        if (dx !== 0 || dy !== 0) {
          el.style.transition = 'none';
          el.style.transform = `translate(${dx}px, ${dy}px)`;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              el.style.transition = 'transform 0.42s cubic-bezier(0.22, 1, 0.36, 1)';
              el.style.transform = '';
            });
          });
        }
      });
    }

    // 记录本次渲染后的位置，供下一次平滑位移动画使用
    const nextRects = new Map<string, DOMRect>();
    container.querySelectorAll<HTMLElement>('.board-col').forEach((el) => {
      if (el.dataset.boardId) {
        nextRects.set(el.dataset.boardId, el.getBoundingClientRect());
      }
    });
    prevRectsRef.current = nextRects;
  }, [boards, flipTrigger, enteringBoardId]);

  useEffect(() => {
    if (enteringBoardId && trackWrapRef.current) {
      trackWrapRef.current.scrollLeft = 0;
      trackWrapRef.current.scrollTop = 0;
    }
  }, [enteringBoardId]);

  useEffect(() => {
    if (!highlightBoardId || !columnsRef.current) return;
    const el = columnsRef.current.querySelector<HTMLElement>(`[data-board-id="${highlightBoardId}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [highlightBoardId]);

  const getCategoryName = (catId: string) =>
    categories.find((c) => c.id === catId)?.name ?? '未分类';

  return (
    <main className="board-track-wrap" ref={trackWrapRef}>
      <div className="timeline-axis-bar">
        <span>{viewArchive ? '已归档记录' : '← 最新新建'}</span>
        <span>{viewArchive ? '右键 / 长按列可恢复至主看板' : '较早项目 →'}</span>
      </div>

      <div className="board-columns" ref={columnsRef}>
        {boards.length === 0 ? (
          <div className="empty-board-hint">
            {viewArchive ? '暂无已归档项目' : '当前分类暂无项目，点击「+ 新建」开始记录'}
          </div>
        ) : (
          boards.map((board) => {
            const blank = isBlankBoard(board);
            const health = evaluateBoardHealth(board);
            const displayTitle = board.title.trim() || '新建空白项';
            const activeIdx = getActiveNodeIndex(board);
            const activeNode = board.nodes[activeIdx];
            const curFollowup = getCurrentFollowup(board);
            const visibleNodes = board.nodes.filter((n) => n.name.trim().length > 0);
            const recLabel = formatRecurrenceLabel(board.recurrence);

            return (
              <div
                key={board.id}
                draggable={renamingBoardId !== board.id}
                className={[
                  'board-col',
                  board.collapsed ? 'collapsed' : '',
                  blank ? 'is-draft' : '',
                  enteringBoardId === board.id ? 'entering' : '',
                  highlightBoardId === board.id ? 'highlight' : '',
                  dragBoardId === board.id ? 'is-dragging' : '',
                  overBoardId === board.id && dragBoardId !== board.id ? 'drag-over-col' : '',
                  dropQuickBoardId === board.id ? 'drop-target-board' : ''
                ]
                  .filter(Boolean)
                  .join(' ')}
                data-ctx="board"
                data-board-id={board.id}
                onDragStart={(e) => {
                  if (dragNode || dragSubId) return;
                  setDragBoardId(board.id);
                  e.dataTransfer.effectAllowed = 'move';
                  startFlosDrag(
                    e.dataTransfer,
                    { source: 'board', boardId: board.id },
                    `board:${board.id}`
                  );
                }}
                onDragOver={(e) => {
                  if (dragBoardId && dragBoardId !== board.id && !dragNode && !dragSubId) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    setOverBoardId(board.id);
                    return;
                  }
                  const payload = getActiveFlosDrag();
                  if (payload?.quickTaskId && !viewArchive) {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dropQuickBoardId !== board.id) setDropQuickBoardId(board.id);
                  }
                }}
                onDragLeave={(e) => {
                  if (overBoardId === board.id) setOverBoardId(null);
                  if (
                    dropQuickBoardId === board.id &&
                    !e.currentTarget.contains(e.relatedTarget as Node | null)
                  ) {
                    setDropQuickBoardId(null);
                  }
                }}
                onDrop={(e) => {
                  if (dragBoardId && !dragNode && !dragSubId) {
                    e.preventDefault();
                    if (dragBoardId !== board.id) {
                      onReorderBoards(dragBoardId, board.id);
                    }
                    setDragBoardId(null);
                    setOverBoardId(null);
                    clearFlosDrag();
                    return;
                  }
                  const payload = readFlosDragFromDrop(e.dataTransfer);
                  setDropQuickBoardId(null);
                  setDropQuickNode(null);
                  if (payload?.quickTaskId && !viewArchive) {
                    e.preventDefault();
                    clearFlosDrag();
                    onMoveQuickTaskToBoard(payload.quickTaskId, board.id);
                  }
                }}
                onDragEnd={() => {
                  setDragBoardId(null);
                  setOverBoardId(null);
                  clearFlosDrag();
                }}
              >
                {/* Mac 折叠窄竖条：底部方框清爽显示百分比，点击依然可直接更新跟进 */}
                <div className="col-collapsed-view">
                  <div
                    className="collapsed-expand-area"
                    onClick={() => onToggleCollapse(board.id)}
                    title={`点击展开「${displayTitle}」· ${health.reason}`}
                  >
                    <span className={`s-dot ${blank ? 'gray' : health.level}`} />
                    <span className="vertical-title">{displayTitle}</span>
                  </div>
                  <button
                    type="button"
                    className="collapsed-followup-btn"
                    title={`当前跟进：${curFollowup}（点击不展开直接修改）`}
                    onClick={(e) => {
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      onOpenFollowupPopover(
                        board.id,
                        activeNode?.id ?? '',
                        rect.right + 8,
                        rect.top - 30
                      );
                    }}
                  >
                    <span className="cf-pct">{visibleNodes.length ? `${health.progress}%` : '—'}</span>
                    <span className="cf-bar-track">
                      <span className="cf-bar-fill" style={{ width: `${health.progress}%` }} />
                    </span>
                  </button>
                </div>

                {/* 展开态（及 iPhone 折叠单行态） */}
                <div className="col-expanded-view">
                  <div className="col-header">
                    <div className="col-header-top">
                      {renamingBoardId === board.id ? (
                        <input
                          ref={boardRenameRef}
                          className="inline-rename-input"
                          value={boardNameDraft}
                          onChange={(e) => setBoardNameDraft(e.target.value)}
                          onBlur={() => onCommitRenameBoard(board.id, boardNameDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') onCommitRenameBoard(board.id, boardNameDraft);
                            if (e.key === 'Escape') onCancelRenameBoard();
                          }}
                        />
                      ) : (
                        <button
                          type="button"
                          className="col-title-btn"
                          title={`打开详细页 · ${health.reason}`}
                          onClick={() => onOpenDetail(board.id)}
                        >
                          <span className={`s-dot ${blank ? 'gray' : health.level}`} />
                          <span>{displayTitle}</span>
                        </button>
                      )}
                      <div className="col-tools">
                        <button
                          type="button"
                          className="icon-btn"
                          title={board.collapsed ? '展开' : '折叠收起'}
                          onClick={() => onToggleCollapse(board.id)}
                        >
                          {board.collapsed ? '⤢' : '⤡'}
                        </button>
                      </div>
                    </div>

                    <div className="col-sub">
                      <span style={{ display: 'flex', alignItems: 'center', gap: 5, minWidth: 0 }}>
                        <span className="cat-tag">{getCategoryName(board.categoryId)}</span>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {formatDateRange(board.startDate, board.ddlDate, board.recurrence)}
                        </span>
                      </span>
                      <span style={{ flexShrink: 0 }}>
                        {visibleNodes.length ? `${health.progress}%` : '空白'}
                      </span>
                    </div>

                    <div className="thin-progress">
                      <div className="thin-progress-bar" style={{ width: `${health.progress}%` }} />
                    </div>

                    {/* iPhone 折叠态直接更新跟进 */}
                    <div className="mobile-collapsed-followup">
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        当前跟进：<strong>{curFollowup}</strong>
                      </span>
                      <button
                        type="button"
                        className="followup-edit-link"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          onOpenFollowupPopover(
                            board.id,
                            activeNode?.id ?? '',
                            rect.left - 180,
                            rect.bottom + 6
                          );
                        }}
                      >
                        更新跟进
                      </button>
                    </div>
                  </div>

                  {blank ? (
                    <div className="draft-placeholder" onClick={() => onOpenDetail(board.id)}>
                      <div>空白新建列</div>
                      <div>点击进入详细页补充时间节点、交付内容与注意事项</div>
                    </div>
                  ) : (
                    <>
                      <div className="col-body">
                        {visibleNodes.length === 0 ? (
                          <div className="draft-placeholder" onClick={() => onOpenDetail(board.id)}>
                            点击进入详细页添加时间节点
                          </div>
                        ) : (
                          visibleNodes.map((node) => {
                            const nodeDone = isNodeCompleted(node);
                            const isCurrent = activeNode?.id === node.id && !nodeDone;
                            const isRenamingThis =
                              renamingNode?.boardId === board.id && renamingNode?.nodeId === node.id;
                            const validSubs = getValidSubNodes(node);
                            const subDoneCount = validSubs.filter((s) => s.done).length;
                            const subOpen =
                              subExpandedMap[node.id] !== undefined
                                ? subExpandedMap[node.id]
                                : !nodeDone && validSubs.length > 0;

                            return (
                              <div
                                key={node.id}
                                draggable={!isRenamingThis}
                                className={[
                                  'node-card',
                                  nodeDone ? 'done' : isCurrent ? 'active' : '',
                                  dragNode?.boardId === board.id && dragNode.nodeId === node.id
                                    ? 'is-dragging'
                                    : '',
                                  overNode?.boardId === board.id &&
                                  overNode.nodeId === node.id &&
                                  dragNode?.nodeId !== node.id
                                    ? 'drag-over-top'
                                    : '',
                                  dropQuickNode?.boardId === board.id &&
                                  dropQuickNode.nodeId === node.id
                                    ? 'drop-target-node'
                                    : ''
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                                data-ctx="node"
                                data-board-id={board.id}
                                data-node-id={node.id}
                                onDragStart={(e) => {
                                  e.stopPropagation();
                                  setDragBoardId(null);
                                  setDragNode({ boardId: board.id, nodeId: node.id });
                                  e.dataTransfer.effectAllowed = 'move';
                                  startFlosDrag(
                                    e.dataTransfer,
                                    { source: 'node', boardId: board.id, nodeId: node.id },
                                    `node:${node.id}`
                                  );
                                }}
                                onDragOver={(e) => {
                                  if (
                                    dragNode &&
                                    dragNode.boardId === board.id &&
                                    dragNode.nodeId !== node.id
                                  ) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    e.dataTransfer.dropEffect = 'move';
                                    setOverNode({ boardId: board.id, nodeId: node.id });
                                    return;
                                  }
                                  const payload = getActiveFlosDrag();
                                  if (payload?.quickTaskId && !viewArchive) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    e.dataTransfer.dropEffect = 'move';
                                    if (dropQuickBoardId) setDropQuickBoardId(null);
                                    if (
                                      dropQuickNode?.boardId !== board.id ||
                                      dropQuickNode.nodeId !== node.id
                                    ) {
                                      setDropQuickNode({ boardId: board.id, nodeId: node.id });
                                    }
                                  }
                                }}
                                onDragLeave={(e) => {
                                  if (overNode?.nodeId === node.id) setOverNode(null);
                                  if (
                                    dropQuickNode?.nodeId === node.id &&
                                    !e.currentTarget.contains(e.relatedTarget as Node | null)
                                  ) {
                                    setDropQuickNode(null);
                                  }
                                }}
                                onDrop={(e) => {
                                  if (dragNode && dragNode.boardId === board.id) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    if (dragNode.nodeId !== node.id) {
                                      onReorderNodes(board.id, dragNode.nodeId, node.id);
                                    }
                                    setDragNode(null);
                                    setOverNode(null);
                                    clearFlosDrag();
                                    return;
                                  }
                                  const payload = readFlosDragFromDrop(e.dataTransfer);
                                  setDropQuickBoardId(null);
                                  setDropQuickNode(null);
                                  if (payload?.quickTaskId && !viewArchive) {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    clearFlosDrag();
                                    onMoveQuickTaskToBoard(payload.quickTaskId, board.id, node.id);
                                  }
                                }}
                                onDragEnd={(e) => {
                                  e.stopPropagation();
                                  setDragNode(null);
                                  setOverNode(null);
                                  clearFlosDrag();
                                }}
                              >
                                {isRenamingThis ? (
                                  <input
                                    ref={nodeRenameRef}
                                    className="inline-rename-input"
                                    value={nodeNameDraft}
                                    onChange={(e) => setNodeNameDraft(e.target.value)}
                                    onBlur={() => onCommitRenameNode(board.id, node.id, nodeNameDraft)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter')
                                        onCommitRenameNode(board.id, node.id, nodeNameDraft);
                                      if (e.key === 'Escape') onCancelRenameNode();
                                    }}
                                  />
                                ) : (
                                  <>
                                    <div
                                      className="node-top"
                                      onClick={() => onToggleNodeDone(board.id, node.id)}
                                    >
                                      <div className="node-name">
                                        <span style={{ color: nodeDone ? '#8c959f' : '#59636e' }}>
                                          {nodeDone ? '✓' : '○'}
                                        </span>
                                        <span>{node.name}</span>
                                        {node.needWatch && !nodeDone && (
                                          <span className="sync-mini-tag">需盯</span>
                                        )}
                                        {node.needSync && <span className="sync-mini-tag">待同步</span>}
                                      </div>
                                      <span className="node-time">{formatShortDate(node.dueDate)}</span>
                                    </div>

                                    {validSubs.length > 0 && (
                                      <div className="board-sub-block">
                                        <button
                                          type="button"
                                          className="board-sub-toggle"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setSubExpandedMap((prev) => ({
                                              ...prev,
                                              [node.id]: !subOpen
                                            }));
                                          }}
                                        >
                                          <span>
                                            小交付 {subDoneCount}/{validSubs.length}
                                          </span>
                                          <span>{subOpen ? '▴' : '▾'}</span>
                                        </button>

                                        {subOpen && (
                                          <div className="board-sub-list">
                                            {validSubs.map((sub) => (
                                              <div
                                                key={sub.id}
                                                draggable
                                                className={`board-sub-item ${sub.done ? 'done' : ''} ${
                                                  dragSubId === sub.id ? 'is-dragging' : ''
                                                }`}
                                                data-ctx="subnode"
                                                data-board-id={board.id}
                                                data-node-id={node.id}
                                                data-sub-id={sub.id}
                                                title="可拖动到顶部「今日聚焦」任一栏"
                                                onDragStart={(e) => {
                                                  e.stopPropagation();
                                                  setDragBoardId(null);
                                                  setDragNode(null);
                                                  setDragSubId(sub.id);
                                                  e.dataTransfer.effectAllowed = 'move';
                                                  startFlosDrag(
                                                    e.dataTransfer,
                                                    {
                                                      source: 'subnode',
                                                      boardId: board.id,
                                                      nodeId: node.id,
                                                      subId: sub.id
                                                    },
                                                    `sub:${sub.id}`
                                                  );
                                                }}
                                                onDragEnd={(e) => {
                                                  e.stopPropagation();
                                                  setDragSubId(null);
                                                  clearFlosDrag();
                                                }}
                                                onClick={(e) => {
                                                  e.stopPropagation();
                                                  onToggleSubNodeDone(board.id, node.id, sub.id);
                                                }}
                                              >
                                                <span className="board-sub-check">
                                                  {sub.done ? '✓' : '○'}
                                                </span>
                                                <div className="board-sub-body">
                                                  <div className="board-sub-top">
                                                    <span className="board-sub-name">{sub.name}</span>
                                                    {sub.needWatch && !sub.done && (
                                                      <span className="sync-mini-tag">需盯</span>
                                                    )}
                                                    {sub.needSync && (
                                                      <span className="sync-mini-tag">待同步</span>
                                                    )}
                                                    {sub.dueDate && (
                                                      <span className="board-sub-time">
                                                        {formatShortDate(sub.dueDate)}
                                                      </span>
                                                    )}
                                                  </div>
                                                  {!sub.done && sub.followup?.trim() && (
                                                    <div
                                                      className="board-sub-followup"
                                                      title="点击更新此小交付跟进"
                                                      onClick={(e) => {
                                                        e.stopPropagation();
                                                        const rect =
                                                          e.currentTarget.getBoundingClientRect();
                                                        onOpenFollowupPopover(
                                                          board.id,
                                                          node.id,
                                                          rect.right + 8,
                                                          rect.top - 20,
                                                          sub.id
                                                        );
                                                      }}
                                                    >
                                                      跟进：{sub.followup}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        )}
                                      </div>
                                    )}

                                    {!nodeDone && (isCurrent || node.followup.trim()) && (
                                      <div className="node-followup-row">
                                        <span
                                          style={{
                                            overflow: 'hidden',
                                            textOverflow: 'ellipsis',
                                            whiteSpace: 'nowrap'
                                          }}
                                        >
                                          {node.followup.trim()
                                            ? `跟进：${node.followup}`
                                            : '暂无跟进说明'}
                                        </span>
                                        <button
                                          type="button"
                                          className="followup-edit-link"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const rect = e.currentTarget.getBoundingClientRect();
                                            onOpenFollowupPopover(
                                              board.id,
                                              node.id,
                                              rect.right + 8,
                                              rect.top - 24
                                            );
                                          }}
                                        >
                                          更新跟进
                                        </button>
                                      </div>
                                    )}
                                  </>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>

                      {recLabel && !board.archived && (
                        <div className="col-cycle-bar">
                          <span className="cycle-tag">↻ {recLabel}</span>
                          <button
                            type="button"
                            className="followup-edit-link"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAdvanceCycle(board.id);
                            }}
                          >
                            完成本期 → 下期
                          </button>
                        </div>
                      )}

                      <div className="col-footer" onClick={() => onOpenDetail(board.id)}>
                        <span className="col-footer-text">
                          {board.deliverables.replace(/\n/g, ' · ') ||
                            board.notes ||
                            '点击补充交付内容与注意事项'}
                        </span>
                        <span style={{ color: '#8c959f', flexShrink: 0 }}>详情 →</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </main>
  );
}
