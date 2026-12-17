import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { BoardItem, HealthOverride, QuickTask } from '../types/board';

export interface FollowupPopoverTarget {
  boardId?: string;
  nodeId?: string;
  subId?: string;
  quickTaskId?: string;
  x: number;
  y: number;
}

interface FollowupPopoverProps {
  target: FollowupPopoverTarget | null;
  boards: BoardItem[];
  quickTasks: QuickTask[];
  onClose: () => void;
  onUpdateFollowup: (boardId: string, nodeId: string, value: string, subId?: string) => void;
  onUpdateQuickTaskFollowup: (taskId: string, value: string) => void;
  onSetStatusOverride: (boardId: string, override: HealthOverride) => void;
}

const PRESETS = [
  '等客户反馈',
  '等客户法务',
  '等老板审批',
  '等研发排期',
  '等财务处理',
  '内部推进中'
];

export function FollowupPopover({
  target,
  boards,
  quickTasks,
  onClose,
  onUpdateFollowup,
  onUpdateQuickTaskFollowup,
  onSetStatusOverride
}: FollowupPopoverProps) {
  const popRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState({ left: -9999, top: -9999 });

  const quickTask = target?.quickTaskId
    ? quickTasks.find((t) => t.id === target.quickTaskId)
    : undefined;
  const board = target?.boardId ? boards.find((b) => b.id === target.boardId) : undefined;
  const node =
    board && target?.nodeId
      ? board.nodes.find((n) => n.id === target.nodeId) ?? board.nodes[0]
      : board?.nodes[0];
  const subNode = node && target?.subId ? node.subNodes?.find((s) => s.id === target.subId) : undefined;

  useLayoutEffect(() => {
    if (!target || !popRef.current) return;
    const rect = popRef.current.getBoundingClientRect();
    const pad = 12;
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

  useEffect(() => {
    if (target) {
      setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [target]);

  if (!target || (!board && !quickTask)) return null;

  const activeNodeId = node?.id ?? '';
  const activeSubId = subNode?.id;
  const currentVal = quickTask
    ? (quickTask.followup ?? '')
    : subNode
    ? (subNode.followup ?? '')
    : (node?.followup ?? '');
  const headerSubject = quickTask
    ? quickTask.title
    : subNode
    ? subNode.name
    : (board?.title.trim() || '未命名');

  const handleValChange = (val: string) => {
    if (quickTask) {
      onUpdateQuickTaskFollowup(quickTask.id, val);
    } else if (board) {
      onUpdateFollowup(board.id, activeNodeId, val, activeSubId);
    }
  };

  const statusDefs: Array<[HealthOverride, string, string | null]> = [
    ['auto', '自动', null],
    ['green', '绿', 'green'],
    ['yellow', '黄', 'yellow'],
    ['red', '红', 'red']
  ];

  return (
    <div
      ref={popRef}
      className="popover"
      style={{ left: pos.left, top: pos.top }}
      onClick={(e) => e.stopPropagation()}
    >
      <div className="pop-head">
        <span>更新跟进 · {headerSubject}</span>
        <button type="button" className="icon-btn" onClick={onClose}>
          ×
        </button>
      </div>

      <input
        ref={inputRef}
        className="pop-input"
        placeholder="输入等待对象或最新进展（实时自动保存）…"
        value={currentVal}
        onChange={(e) => handleValChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === 'Escape') onClose();
        }}
      />

      <div className="pop-presets">
        {PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            className="preset-chip"
            onClick={() => handleValChange(preset)}
          >
            {preset}
          </button>
        ))}
      </div>

      {board && (
        <div className="pop-status-row">
          <span>状态色</span>
          <div className="status-picks">
            {statusDefs.map(([key, label, dot]) => (
              <button
                key={key}
                type="button"
                className={`status-pick ${board.statusOverride === key ? 'active' : ''}`}
                onClick={() => onSetStatusOverride(board.id, key)}
              >
                {dot && <span className={`s-dot ${dot}`} />}
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
