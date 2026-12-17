import type { BoardItem, HealthLevel, ProjectNode, RecurrenceRule } from '../types/board';

export interface HealthEvaluation {
  level: HealthLevel;
  isManual: boolean;
  progress: number;
  daysLeft: number | null;
  reason: string;
  staleDays: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAY_LABELS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];

export function toYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function parseYmd(dateStr: string): Date | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function startOfToday(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function clampDayOfMonth(year: number, monthIndex: number, day: number): Date {
  const maxDay = new Date(year, monthIndex + 1, 0).getDate();
  return new Date(year, monthIndex, Math.min(Math.max(1, day), maxDay));
}

export function getValidSubNodes(node: ProjectNode) {
  return (node.subNodes ?? []).filter((s) => s.name.trim().length > 0);
}

export function isNodeCompleted(node: ProjectNode): boolean {
  const subs = getValidSubNodes(node);
  if (subs.length > 0) {
    return node.done || subs.every((s) => s.done);
  }
  return node.done;
}

export function calcProgress(board: BoardItem): number {
  const valid = board.nodes.filter((n) => n.name.trim().length > 0);
  if (!valid.length) return 0;

  let totalWeight = 0;
  for (const node of valid) {
    const subs = getValidSubNodes(node);
    if (subs.length > 0) {
      if (node.done) {
        totalWeight += 1;
      } else {
        const subDone = subs.filter((s) => s.done).length;
        totalWeight += subDone / subs.length;
      }
    } else {
      totalWeight += node.done ? 1 : 0;
    }
  }
  return Math.round((totalWeight / valid.length) * 100);
}

export function getActiveNodeIndex(board: BoardItem): number {
  const idx = board.nodes.findIndex((n) => !isNodeCompleted(n) && n.name.trim().length > 0);
  if (idx !== -1) return idx;
  const anyUndone = board.nodes.findIndex((n) => !isNodeCompleted(n));
  return anyUndone !== -1 ? anyUndone : Math.max(0, board.nodes.length - 1);
}

export function getCurrentFollowup(board: BoardItem): string {
  const idx = getActiveNodeIndex(board);
  const node = board.nodes[idx];
  return node && node.followup.trim() ? node.followup.trim() : '待更新';
}

export function isBlankBoard(board: BoardItem): boolean {
  const hasContract = Boolean(
    board.contractInfo &&
      (board.contractInfo.counterparty.trim() ||
        board.contractInfo.summary.trim() ||
        board.contractInfo.deliverablesSummary.trim())
  );
  return (
    !board.title.trim() &&
    !board.deliverables.trim() &&
    !board.notes.trim() &&
    !hasContract &&
    (!board.attachments || board.attachments.length === 0) &&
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

export function formatRecurrenceLabel(rule?: RecurrenceRule): string {
  if (!rule || rule.frequency === 'none') return '';
  if (rule.frequency === 'weekly') {
    const d = rule.dayOfWeek ?? 5;
    return `每周${WEEKDAY_LABELS[d] || '五'}`;
  }
  if (rule.frequency === 'monthly') {
    return `每月 ${rule.dayOfMonth ?? 15} 号`;
  }
  if (rule.frequency === 'quarterly') {
    return `每季 ${rule.dayOfMonth ?? 15} 号`;
  }
  return '';
}

/** 计算某个定期规则从今天（或指定基准日之后）起的最近一期日期 */
export function computeNextRecurrenceDate(
  rule: RecurrenceRule,
  fromDate: Date = new Date(),
  strictlyAfter = false
): string {
  const base = startOfToday(fromDate);
  if (rule.frequency === 'weekly') {
    const targetDow = rule.dayOfWeek ?? 5; // 1=Mon .. 7=Sun
    const curDow = base.getDay() === 0 ? 7 : base.getDay();
    let diff = (targetDow - curDow + 7) % 7;
    if (diff === 0 && strictlyAfter) diff = 7;
    const next = new Date(base);
    next.setDate(base.getDate() + diff);
    return toYmd(next);
  }

  if (rule.frequency === 'monthly') {
    const dom = rule.dayOfMonth ?? 15;
    let candidate = clampDayOfMonth(base.getFullYear(), base.getMonth(), dom);
    if (strictlyAfter ? candidate.getTime() <= base.getTime() : candidate.getTime() < base.getTime()) {
      candidate = clampDayOfMonth(base.getFullYear(), base.getMonth() + 1, dom);
    }
    return toYmd(candidate);
  }

  if (rule.frequency === 'quarterly') {
    const dom = rule.dayOfMonth ?? 15;
    if (strictlyAfter) {
      const candidate = clampDayOfMonth(base.getFullYear(), base.getMonth() + 3, dom);
      return toYmd(candidate);
    }
    let candidate = clampDayOfMonth(base.getFullYear(), base.getMonth(), dom);
    if (candidate.getTime() < base.getTime()) {
      candidate = clampDayOfMonth(base.getFullYear(), base.getMonth() + 1, dom);
    }
    return toYmd(candidate);
  }

  return '';
}

/** 将项目整体推进到下一个周期（如本月完成 -> 下月 15 号），同时重置节点与子交付勾选 */
export function advanceBoardToNextCycle(board: BoardItem): BoardItem {
  const rule = board.recurrence;
  if (!rule || rule.frequency === 'none') return board;

  const anchor = parseYmd(board.ddlDate) ?? new Date();
  const today = startOfToday(new Date());
  const baseDate = anchor.getTime() > today.getTime() ? anchor : today;
  const nextDdl = computeNextRecurrenceDate(rule, baseDate, true);
  const nowIso = new Date().toISOString();

  // 若旧 DDL 和子节点日期都存在，按同样天数顺延节点日期
  const oldDdlDate = parseYmd(board.ddlDate);
  const nextDdlDate = parseYmd(nextDdl);
  const deltaDays =
    oldDdlDate && nextDdlDate
      ? Math.round((nextDdlDate.getTime() - oldDdlDate.getTime()) / MS_PER_DAY)
      : 0;

  return {
    ...board,
    ddlDate: nextDdl,
    statusOverride: 'auto',
    updatedAt: nowIso,
    nodes: board.nodes.map((node) => {
      let nextNodeDue = node.dueDate;
      const parsedNodeDue = parseYmd(node.dueDate);
      if (parsedNodeDue && deltaDays > 0) {
        const shifted = new Date(parsedNodeDue);
        shifted.setDate(shifted.getDate() + deltaDays);
        nextNodeDue = toYmd(shifted);
      }
      return {
        ...node,
        done: false,
        dueDate: nextNodeDue,
        followupUpdatedAt: nowIso,
        subNodes: node.subNodes?.map((s) => {
          let nextSubDue = s.dueDate;
          const parsedSubDue = s.dueDate ? parseYmd(s.dueDate) : null;
          if (parsedSubDue && deltaDays > 0) {
            const shiftedSub = new Date(parsedSubDue);
            shiftedSub.setDate(shiftedSub.getDate() + deltaDays);
            nextSubDue = toYmd(shiftedSub);
          }
          return { ...s, done: false, dueDate: nextSubDue };
        })
      };
    })
  };
}

export function formatDateRange(startDate: string, ddlDate: string, recurrence?: RecurrenceRule): string {
  const recLabel = formatRecurrenceLabel(recurrence);
  const s = formatShortDate(startDate);
  const e = formatShortDate(ddlDate);
  if (recLabel) {
    return e ? `${recLabel} · 本期 ${e}` : recLabel;
  }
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
  const isRecurring = Boolean(board.recurrence && board.recurrence.frequency !== 'none');
  const remindDays = board.recurrence?.remindDaysBefore ?? 3;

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
    reason = isRecurring ? '本期已完成，可切入下期' : '全部节点已完成';
  } else if (ddl && daysLeft !== null) {
    let timeRatio: number | null = null;
    if (!isRecurring && start && ddl.getTime() > start.getTime()) {
      timeRatio = (today.getTime() - start.getTime()) / (ddl.getTime() - start.getTime());
    }

    if (daysLeft < 0) {
      autoLevel = 'red';
      reason = isRecurring ? `定期任务已超期 ${Math.abs(daysLeft)} 天` : `已超期 ${Math.abs(daysLeft)} 天`;
    } else if (daysLeft <= 1 && progress < 90) {
      autoLevel = 'red';
      reason =
        daysLeft === 0
          ? isRecurring
            ? '定期任务今日到期'
            : '今日截止，进度未完成'
          : `剩 1 天 · 进度 ${progress}%`;
    } else if (isRecurring && daysLeft <= remindDays) {
      autoLevel = 'yellow';
      reason = `定期提醒 · 距本期还有 ${daysLeft} 天`;
    } else if (timeRatio !== null && timeRatio >= 0.82 && progress < 60) {
      autoLevel = 'red';
      reason = `周期已过 ${Math.min(99, Math.round(timeRatio * 100))}% · 进度 ${progress}%`;
    } else if (!isRecurring && daysLeft <= 3) {
      autoLevel = 'yellow';
      reason = `临近截止（剩 ${daysLeft} 天）`;
    } else if (timeRatio !== null && timeRatio >= 0.5 && timeRatio - progress / 100 >= 0.22) {
      autoLevel = 'yellow';
      reason = `进度略慢于计划 · 剩 ${daysLeft} 天`;
    } else {
      autoLevel = 'green';
      reason = isRecurring ? `距下期还有 ${daysLeft} 天` : `剩 ${daysLeft} 天 · 状态从容`;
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
