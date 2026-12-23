import { useLayoutEffect, useRef, useState } from 'react';
import type { BoardItem, Category, HealthOverride, QuickTask } from '../types/board';
import { getActiveNodeIndex, toYmd } from '../services/healthEngine';
import type { BriefBoxKind, FlosDragPayload } from '../services/dragPayload';

export type ContextTarget =
  | { type: 'category'; catId: string; x: number; y: number }
  | { type: 'board'; boardId: string; x: number; y: number }
  | { type: 'node'; boardId: string; nodeId: string; x: number; y: number }
  | { type: 'subnode'; boardId: string; nodeId: string; subId: string; x: number; y: number }
  | { type: 'quicktask'; taskId: string; x: number; y: number }
  | {
      type: 'brief';
      boardId?: string;
      nodeId?: string;
      subId?: string;
      quickTaskId?: string;
      briefKind: 'watch' | 'sync';
      x: number;
      y: number;
    };

interface ContextMenuProps {
  target: ContextTarget | null;
  categories: Category[];
  boards: BoardItem[];
  quickTasks: QuickTask[];
  onClose: () => void;
  onStartRenameCategory: (catId: string) => void;
  onMoveCategoryOrder: (catId: string, dir: -1 | 1) => void;
  onDeleteCategory: (catId: string) => void;
  onOpenDetail: (boardId: string) => void;
  onOpenFollowup: (boardId: string, nodeId: string, x: number, y: number, subId?: string) => void;
  onOpenQuickTaskFollowup: (taskId: string, x: number, y: number) => void;
  onStartRenameBoard: (boardId: string) => void;
  onMoveBoardOrder: (boardId: string, dir: -1 | 1) => void;
  onToggleCollapse: (boardId: string) => void;
  onSetStatusOverride: (boardId: string, override: HealthOverride) => void;
  onMoveCategory: (boardId: string, catId: string) => void;
  onCopySyncText: (boardId: string) => void;
  onAdvanceCycle: (boardId: string) => void;
  onToggleArchive: (boardId: string) => void;
  onDeleteBoard: (boardId: string) => void;
  onToggleNodeDone: (boardId: string, nodeId: string) => void;
  onToggleNodeWatch: (boardId: string, nodeId: string) => void;
  onToggleNodeSync: (boardId: string, nodeId: string) => void;
  onMoveNodeOrder: (boardId: string, nodeId: string, dir: -1 | 1) => void;
  onToggleSubNodeDone: (boardId: string, nodeId: string, subId: string) => void;
  onToggleSubNodeWatch: (boardId: string, nodeId: string, subId: string) => void;
  onToggleSubNodeSync: (boardId: string, nodeId: string, subId: string) => void;
  onSetSubNodeDueDate: (boardId: string, nodeId: string, subId: string, dueDate: string) => void;
  onStartRenameNode: (boardId: string, nodeId: string) => void;
  onDeleteNode: (boardId: string, nodeId: string) => void;
  onFocusBoard: (boardId: string) => void;
  onClearNeedWatch: (boardId?: string, nodeId?: string, subId?: string, quickTaskId?: string) => void;
  onClearNeedSync: (boardId?: string, nodeId?: string, subId?: string, quickTaskId?: string) => void;
  onToggleQuickTaskDone: (taskId: string) => void;
  onToggleQuickTaskWatch: (taskId: string) => void;
  onToggleQuickTaskSync: (taskId: string) => void;
  onSetQuickTaskDueDate: (taskId: string, dueDate: string) => void;
  onStartRenameQuickTask: (taskId: string) => void;
  onMoveQuickTaskOrder: (taskId: string, dir: -1 | 1) => void;
  onPromoteQuickTask: (taskId: string) => void;
  onMoveQuickTaskToBoard: (taskId: string, boardId: string, nodeId?: string) => void;
  onDeleteQuickTask: (taskId: string) => void;
  onMoveBriefItem: (payload: FlosDragPayload, targetBox: BriefBoxKind) => void;
}

export function ContextMenu({
  target,
  categories,
  boards,
  quickTasks,
  onClose,
  onStartRenameCategory,
  onMoveCategoryOrder,
  onDeleteCategory,
  onOpenDetail,
  onOpenFollowup,
  onOpenQuickTaskFollowup,
  onStartRenameBoard,
  onMoveBoardOrder,
  onToggleCollapse,
  onSetStatusOverride,
  onMoveCategory,
  onCopySyncText,
  onAdvanceCycle,
  onToggleArchive,
  onDeleteBoard,
  onToggleNodeDone,
  onToggleNodeWatch,
  onToggleNodeSync,
  onMoveNodeOrder,
  onToggleSubNodeDone,
  onToggleSubNodeWatch,
  onToggleSubNodeSync,
  onSetSubNodeDueDate,
  onStartRenameNode,
  onDeleteNode,
  onFocusBoard,
  onClearNeedWatch,
  onClearNeedSync,
  onToggleQuickTaskDone,
  onToggleQuickTaskWatch,
  onToggleQuickTaskSync,
  onSetQuickTaskDueDate,
  onStartRenameQuickTask,
  onMoveQuickTaskOrder,
  onPromoteQuickTask,
  onMoveQuickTaskToBoard,
  onDeleteQuickTask,
  onMoveBriefItem
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });

  useLayoutEffect(() => {
    if (!target || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 10;
    let left = target.x;
    let top = target.y;
    if (left + rect.width > window.innerWidth - pad) {
      left = window.innerWidth - rect.width - pad;
    }
    if (top + rect.height > window.innerHeight - pad) {
      top = window.innerHeight - rect.height - pad;
    }
    setPos({ left: Math.max(pad, left), top: Math.max(pad, top) });
  }, [target]);

  if (!target) return null;

  let content: React.ReactNode = null;

  if (target.type === 'category') {
    const cat = categories.find((c) => c.id === target.catId);
    if (!cat) return null;
    content = (
      <>
        <div className="ctx-header">分类：{cat.name}</div>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onStartRenameCategory(cat.id);
          }}
        >
          <span>重命名分类</span>
        </button>
        <div className="ctx-sub-row">
          <span>排序</span>
          <div className="status-picks">
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveCategoryOrder(cat.id, -1);
                onClose();
              }}
            >
              ↑ 上移
            </button>
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveCategoryOrder(cat.id, 1);
                onClose();
              }}
            >
              ↓ 下移
            </button>
          </div>
        </div>
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item danger"
          onClick={() => {
            onClose();
            onDeleteCategory(cat.id);
          }}
        >
          <span>删除分类</span>
        </button>
      </>
    );
  } else if (target.type === 'board') {
    const board = boards.find((b) => b.id === target.boardId);
    if (!board) return null;
    const activeNode = board.nodes[getActiveNodeIndex(board)];
    const statusDefs: Array<[HealthOverride, string, string | null]> = [
      ['auto', '自动', null],
      ['green', '绿', 'green'],
      ['yellow', '黄', 'yellow'],
      ['red', '红', 'red']
    ];

    content = (
      <>
        <div className="ctx-header">{board.title.trim() || '新建空白项'}</div>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onOpenDetail(board.id);
          }}
        >
          <span>打开详细页</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onOpenFollowup(board.id, activeNode?.id ?? '', target.x, target.y);
          }}
        >
          <span>更新当前跟进</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onStartRenameBoard(board.id);
          }}
        >
          <span>重命名项目</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleCollapse(board.id);
          }}
        >
          <span>{board.collapsed ? '展开此列' : '折叠此列'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onCopySyncText(board.id);
          }}
        >
          <span>复制发群同步文案</span>
        </button>

        {board.recurrence && board.recurrence.frequency !== 'none' && !board.archived && (
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onAdvanceCycle(board.id);
            }}
          >
            <span>完成本期 → 进入下期</span>
          </button>
        )}

        <div className="ctx-sep" />
        <div className="ctx-sub-row">
          <span>排序位置</span>
          <div className="status-picks">
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveBoardOrder(board.id, -1);
                onClose();
              }}
            >
              ← 靠前
            </button>
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveBoardOrder(board.id, 1);
                onClose();
              }}
            >
              靠后 →
            </button>
          </div>
        </div>
        <div className="ctx-sub-row">
          <span>状态色</span>
          <div className="status-picks">
            {statusDefs.map(([key, label, dot]) => (
              <button
                key={key}
                type="button"
                className={`status-pick ${board.statusOverride === key ? 'active' : ''}`}
                onClick={() => {
                  onSetStatusOverride(board.id, key);
                  onClose();
                }}
              >
                {dot && <span className={`s-dot ${dot}`} />}
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="ctx-sub-row" style={{ paddingBottom: 2 }}>
          <span>移动到分类</span>
        </div>
        <div className="ctx-cat-chips">
          {categories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={`ctx-chip ${board.categoryId === cat.id ? 'active' : ''}`}
              onClick={() => {
                onMoveCategory(board.id, cat.id);
                onClose();
              }}
            >
              {cat.name}
            </button>
          ))}
        </div>

        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleArchive(board.id);
          }}
        >
          <span>{board.archived ? '恢复到主看板' : '归档此项目'}</span>
        </button>
        <button
          type="button"
          className="ctx-item danger"
          onClick={() => {
            onClose();
            onDeleteBoard(board.id);
          }}
        >
          <span>删除项目</span>
        </button>
      </>
    );
  } else if (target.type === 'node') {
    const board = boards.find((b) => b.id === target.boardId);
    const node = board?.nodes.find((n) => n.id === target.nodeId);
    if (!board || !node) return null;

    content = (
      <>
        <div className="ctx-header">节点：{node.name || '未命名节点'}</div>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleNodeDone(board.id, node.id);
          }}
        >
          <span>{node.done ? '取消完成标记' : '标记为已完成'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onOpenFollowup(board.id, node.id, target.x, target.y);
          }}
        >
          <span>更新此节点跟进</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleNodeWatch(board.id, node.id);
          }}
        >
          <span>{node.needWatch ? '移出「需盯进度」' : '加入首页「需盯进度」'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleNodeSync(board.id, node.id);
          }}
        >
          <span>{node.needSync ? '移出「需同步信息」' : '加入首页「需同步信息」'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onStartRenameNode(board.id, node.id);
          }}
        >
          <span>重命名节点</span>
        </button>
        <div className="ctx-sub-row">
          <span>节点排序</span>
          <div className="status-picks">
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveNodeOrder(board.id, node.id, -1);
                onClose();
              }}
            >
              ↑ 上移
            </button>
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveNodeOrder(board.id, node.id, 1);
                onClose();
              }}
            >
              ↓ 下移
            </button>
          </div>
        </div>
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item danger"
          onClick={() => {
            onClose();
            onDeleteNode(board.id, node.id);
          }}
        >
          <span>删除此节点</span>
        </button>
      </>
    );
  } else if (target.type === 'subnode') {
    const board = boards.find((b) => b.id === target.boardId);
    const node = board?.nodes.find((n) => n.id === target.nodeId);
    const sub = node?.subNodes?.find((s) => s.id === target.subId);
    if (!board || !node || !sub) return null;
    const today = new Date();
    const addD = (n: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
      return toYmd(d);
    };
    const datePresets: Array<[string, string]> = [
      ['无', ''],
      ['今天', addD(0)],
      ['明天', addD(1)],
      ['3天后', addD(3)]
    ];

    content = (
      <>
        <div className="ctx-header">小交付：{sub.name}</div>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleSubNodeDone(board.id, node.id, sub.id);
          }}
        >
          <span>{sub.done ? '取消完成标记' : '标记为已完成'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onOpenFollowup(board.id, node.id, target.x, target.y, sub.id);
          }}
        >
          <span>更新此小交付跟进</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleSubNodeWatch(board.id, node.id, sub.id);
          }}
        >
          <span>{sub.needWatch ? '移出「需盯进度」' : '加入首页「需盯进度」'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleSubNodeSync(board.id, node.id, sub.id);
          }}
        >
          <span>{sub.needSync ? '移出「需同步信息」' : '加入首页「需同步信息」'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onMoveBriefItem(
              { source: 'subnode', boardId: board.id, nodeId: node.id, subId: sub.id },
              'quick'
            );
          }}
        >
          <span>加入「随手小事」</span>
        </button>
        <div className="ctx-sep" />
        <div className="ctx-sub-row">
          <span>时间点</span>
          <div className="status-picks">
            {datePresets.map(([label, ymd]) => (
              <button
                key={label}
                type="button"
                className={`status-pick ${(sub.dueDate || '') === ymd ? 'active' : ''}`}
                onClick={() => {
                  onSetSubNodeDueDate(board.id, node.id, sub.id, ymd);
                  onClose();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onOpenDetail(board.id);
          }}
        >
          <span>打开项目详细页</span>
        </button>
      </>
    );
  } else if (target.type === 'quicktask') {
    const task = quickTasks.find((t) => t.id === target.taskId);
    if (!task) return null;
    const today = new Date();
    const addD = (n: number) => {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + n);
      return toYmd(d);
    };
    const datePresets: Array<[string, string]> = [
      ['无', ''],
      ['今天', addD(0)],
      ['明天', addD(1)],
      ['3天后', addD(3)]
    ];

    content = (
      <>
        <div className="ctx-header">小事：{task.title}</div>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleQuickTaskDone(task.id);
          }}
        >
          <span>{task.done ? '取消完成标记' : '标记为已完成'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onOpenQuickTaskFollowup(task.id, target.x, target.y);
          }}
        >
          <span>更新跟进备注</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleQuickTaskWatch(task.id);
          }}
        >
          <span>{task.needWatch ? '移出「需盯进度」' : '转到「需盯进度」'}</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onToggleQuickTaskSync(task.id);
          }}
        >
          <span>{task.needSync ? '移出「需同步信息」' : '转到「需同步信息」'}</span>
        </button>
        <div className="ctx-sep" />
        <div className="ctx-sub-row">
          <span>截止日</span>
          <div className="status-picks">
            {datePresets.map(([label, ymd]) => (
              <button
                key={label}
                type="button"
                className={`status-pick ${(task.dueDate || '') === ymd ? 'active' : ''}`}
                onClick={() => {
                  onSetQuickTaskDueDate(task.id, ymd);
                  onClose();
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="ctx-sub-row">
          <span>排序</span>
          <div className="status-picks">
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveQuickTaskOrder(task.id, -1);
                onClose();
              }}
            >
              ↑ 上移
            </button>
            <button
              type="button"
              className="status-pick"
              onClick={() => {
                onMoveQuickTaskOrder(task.id, 1);
                onClose();
              }}
            >
              ↓ 下移
            </button>
          </div>
        </div>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onStartRenameQuickTask(task.id);
          }}
        >
          <span>重命名</span>
        </button>
        <button
          type="button"
          className="ctx-item"
          onClick={() => {
            onClose();
            onPromoteQuickTask(task.id);
          }}
        >
          <span>转为新项目 →</span>
        </button>
        {boards.some((b) => !b.archived && b.title.trim()) && (
          <>
            <div className="ctx-sub-row">
              <span>移入现有项目</span>
            </div>
            <div className="ctx-cat-chips">
              {boards
                .filter((b) => !b.archived && b.title.trim())
                .map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="ctx-chip"
                    onClick={() => {
                      onMoveQuickTaskToBoard(task.id, b.id);
                      onClose();
                    }}
                  >
                    {b.title}
                  </button>
                ))}
            </div>
          </>
        )}
        <div className="ctx-sep" />
        <button
          type="button"
          className="ctx-item danger"
          onClick={() => {
            onClose();
            onDeleteQuickTask(task.id);
          }}
        >
          <span>删除小事</span>
        </button>
      </>
    );
  } else if (target.type === 'brief') {
    if (target.quickTaskId) {
      const task = quickTasks.find((t) => t.id === target.quickTaskId);
      if (!task) return null;
      content = (
        <>
          <div className="ctx-header">小事：{task.title}</div>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onToggleQuickTaskDone(task.id);
            }}
          >
            <span>{task.done ? '取消完成标记' : '标记为已完成'}</span>
          </button>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onOpenQuickTaskFollowup(task.id, target.x, target.y);
            }}
          >
            <span>更新跟进备注</span>
          </button>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onPromoteQuickTask(task.id);
            }}
          >
            <span>转为新项目 →</span>
          </button>
          {boards.some((b) => !b.archived && b.title.trim()) && (
            <>
              <div className="ctx-sub-row">
                <span>移入现有项目</span>
              </div>
              <div className="ctx-cat-chips">
                {boards
                  .filter((b) => !b.archived && b.title.trim())
                  .map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className="ctx-chip"
                      onClick={() => {
                        onMoveQuickTaskToBoard(task.id, b.id);
                        onClose();
                      }}
                    >
                      {b.title}
                    </button>
                  ))}
              </div>
            </>
          )}
          <div className="ctx-sep" />
          <div className="ctx-sub-row">
            <span>移到</span>
            <div className="status-picks">
              {target.briefKind !== 'watch' && (
                <button
                  type="button"
                  className="status-pick"
                  onClick={() => {
                    onMoveBriefItem(
                      { source: 'brief', fromBox: target.briefKind, quickTaskId: task.id },
                      'watch'
                    );
                    onClose();
                  }}
                >
                  需盯
                </button>
              )}
              {target.briefKind !== 'sync' && (
                <button
                  type="button"
                  className="status-pick"
                  onClick={() => {
                    onMoveBriefItem(
                      { source: 'brief', fromBox: target.briefKind, quickTaskId: task.id },
                      'sync'
                    );
                    onClose();
                  }}
                >
                  需同步
                </button>
              )}
              <button
                type="button"
                className="status-pick"
                onClick={() => {
                  onMoveBriefItem(
                    { source: 'brief', fromBox: target.briefKind, quickTaskId: task.id },
                    'quick'
                  );
                  onClose();
                }}
              >
                随手记
              </button>
            </div>
          </div>
          <div className="ctx-sep" />
          {target.briefKind === 'watch' ? (
            <button
              type="button"
              className="ctx-item"
              onClick={() => {
                onClose();
                onClearNeedWatch(undefined, undefined, undefined, task.id);
              }}
            >
              <span>移出「需盯进度」</span>
            </button>
          ) : (
            <button
              type="button"
              className="ctx-item"
              onClick={() => {
                onClose();
                onClearNeedSync(undefined, undefined, undefined, task.id);
              }}
            >
              <span>标记为已同步（移出）</span>
            </button>
          )}
        </>
      );
    } else {
      const board = boards.find((b) => b.id === target.boardId);
      if (!board) return null;
      const activeNode = board.nodes[getActiveNodeIndex(board)];

      content = (
        <>
          <div className="ctx-header">{board.title}</div>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onFocusBoard(board.id);
            }}
          >
            <span>定位并展开</span>
          </button>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onOpenDetail(board.id);
            }}
          >
            <span>打开详细页</span>
          </button>
          <button
            type="button"
            className="ctx-item"
            onClick={() => {
              onClose();
              onOpenFollowup(
                board.id,
                target.nodeId || activeNode?.id || '',
                target.x,
                target.y,
                target.subId
              );
            }}
          >
            <span>更新跟进状态</span>
          </button>
          <div className="ctx-sep" />
          <div className="ctx-sub-row">
            <span>移到</span>
            <div className="status-picks">
              {target.briefKind !== 'watch' && (
                <button
                  type="button"
                  className="status-pick"
                  onClick={() => {
                    onMoveBriefItem(
                      {
                        source: 'brief',
                        fromBox: target.briefKind,
                        boardId: board.id,
                        nodeId: target.nodeId,
                        subId: target.subId
                      },
                      'watch'
                    );
                    onClose();
                  }}
                >
                  需盯
                </button>
              )}
              {target.briefKind !== 'sync' && (
                <button
                  type="button"
                  className="status-pick"
                  onClick={() => {
                    onMoveBriefItem(
                      {
                        source: 'brief',
                        fromBox: target.briefKind,
                        boardId: board.id,
                        nodeId: target.nodeId,
                        subId: target.subId
                      },
                      'sync'
                    );
                    onClose();
                  }}
                >
                  需同步
                </button>
              )}
              <button
                type="button"
                className="status-pick"
                onClick={() => {
                  onMoveBriefItem(
                    {
                      source: 'brief',
                      fromBox: target.briefKind,
                      boardId: board.id,
                      nodeId: target.nodeId,
                      subId: target.subId
                    },
                    'quick'
                  );
                  onClose();
                }}
              >
                随手记
              </button>
            </div>
          </div>
          {target.briefKind === 'watch' && target.nodeId && (
            <>
              <div className="ctx-sep" />
              <button
                type="button"
                className="ctx-item"
                onClick={() => {
                  onClose();
                  onClearNeedWatch(board.id, target.nodeId, target.subId);
                }}
              >
                <span>移出「需盯进度」</span>
              </button>
            </>
          )}
          {target.briefKind === 'sync' && (
            <>
              <div className="ctx-sep" />
              <button
                type="button"
                className="ctx-item"
                onClick={() => {
                  onClose();
                  onClearNeedSync(board.id, target.nodeId, target.subId);
                }}
              >
                <span>标记为已同步（移出）</span>
              </button>
            </>
          )}
        </>
      );
    }
  }

  return (
    <div
      ref={menuRef}
      className="ctx-menu"
      style={{ left: pos.left, top: pos.top }}
      onClick={(e) => e.stopPropagation()}
    >
      {content}
    </div>
  );
}
