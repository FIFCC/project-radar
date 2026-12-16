import type { BoardItem, HealthLevel } from '../types/board';

export interface HealthEvaluation {
  level: HealthLevel;
  isManual: boolean;
  progress: number;
  daysLeft: number | null;
  reason: string;
  staleDays: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseYmd(dateStr: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function startOfToday(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function calcProgress(board: BoardItem): number {
  const valid = board.nodes.filter((n) => n.name.trim().length > 0);
  if (!valid.length) return 0;
  const doneCount = valid.filter((n) => n.done).length;
  return Math.round((doneCount / valid.length) * 100);
}

export function getActiveNodeIndex(board: BoardItem): number {
  const idx = board.nodes.findIndex((n) => !n.done && n.name.trim().length > 0);
  if (idx !== -1) return idx;
  const anyUndone = board.nodes.findIndex((n) => !n.done);
  return anyUndone !== -1 ? anyUndone : Math.max(0, board.nodes.length - 1);
}

export function getCurrentFollowup(board: BoardItem): string {
  const idx = getActiveNodeIndex(board);
  const node = board.nodes[idx];
  return node && node.followup.trim() ? node.followup.trim() : '待更新';
}

export function isBlankBoard(board: BoardItem): boolean {
  return (
    !board.title.trim() &&
    !board.deliverables.trim() &&
    !board.notes.trim() &&
    board.nodes.every((n) => !n.name.trim())
  );
}

export function formatShortDate(dateStr: string): string {
  if (!dateStr) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return `${dateStr.slice(5, 7)}/${dateStr.slice(8, 10)}`;
  }
  return dateStr;
}

export function formatDateRange(startDate: string, ddlDate: string): string {
  const s = formatShortDate(startDate);
  const e = formatShortDate(ddlDate);
  if (s && e) return `${s} → ${e}`;
  if (e) return `截止 ${e}`;
  if (s) return `${s} 起 · 无固定DDL`;
  return '无固定DDL';
}

export function evaluateBoardHealth(board: BoardItem, now = new Date()): HealthEvaluation {
  const progress = calcProgress(board);
  const today = startOfToday(now);
  const start = parseYmd(board.startDate);
  const ddl = parseYmd(board.ddlDate);

  const daysLeft = ddl ? Math.round((ddl.getTime() - today.getTime()) / MS_PER_DAY) : null;

  const activeIdx = getActiveNodeIndex(board);
  const activeNode = board.nodes[activeIdx];
  const lastTouchIso = activeNode?.followupUpdatedAt || board.updatedAt || board.createdAt;
  const lastTouchMs = Date.parse(lastTouchIso);
  const staleDays = Number.isFinite(lastTouchMs)
    ? Math.max(0, Math.floor((now.getTime() - lastTouchMs) / MS_PER_DAY))
    : 0;

  let autoLevel: HealthLevel = 'green';
  let reason = '进度与周期匹配';

  const hasValidNodes = board.nodes.some((n) => n.name.trim().length > 0);

  if (hasValidNodes && progress === 100) {
    autoLevel = 'green';
    reason = '全部节点已完成';
  } else if (ddl && daysLeft !== null) {
    let timeRatio: number | null = null;
    if (start && ddl.getTime() > start.getTime()) {
      timeRatio = (today.getTime() - start.getTime()) / (ddl.getTime() - start.getTime());
    }

    if (daysLeft < 0) {
      autoLevel = 'red';
      reason = `已超期 ${Math.abs(daysLeft)} 天`;
    } else if (daysLeft <= 1 && progress < 90) {
      autoLevel = 'red';
      reason = daysLeft === 0 ? '今日截止，进度未完成' : `剩 1 天 · 进度 ${progress}%`;
    } else if (timeRatio !== null && timeRatio >= 0.82 && progress < 60) {
      autoLevel = 'red';
      reason = `周期已过 ${Math.min(99, Math.round(timeRatio * 100))}% · 进度 ${progress}%`;
    } else if (daysLeft <= 3) {
      autoLevel = 'yellow';
      reason = `临近截止（剩 ${daysLeft} 天）`;
    } else if (timeRatio !== null && timeRatio >= 0.5 && timeRatio - progress / 100 >= 0.22) {
      autoLevel = 'yellow';
      reason = `进度略慢于计划 · 剩 ${daysLeft} 天`;
    } else {
      autoLevel = 'green';
      reason = `剩 ${daysLeft} 天 · 状态从容`;
    }
  } else {
    if (staleDays >= 6) {
      autoLevel = 'red';
      reason = `已 ${staleDays} 天未更新跟进`;
    } else if (staleDays >= 3) {
      autoLevel = 'yellow';
      reason = `已 ${staleDays} 天未更新跟进`;
    } else {
      autoLevel = 'green';
      reason = staleDays === 0 ? '今日已更新' : `${staleDays} 天前更新`;
    }
  }

  if (board.statusOverride !== 'auto') {
    return {
      level: board.statusOverride,
      isManual: true,
      progress,
      daysLeft,
      reason: `手动标色 · ${reason}`,
      staleDays
    };
  }

  return {
    level: autoLevel,
    isManual: false,
    progress,
    daysLeft,
    reason,
    staleDays
  };
}
