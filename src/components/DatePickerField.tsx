import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatShortDate } from '../services/healthEngine';

export type DateFieldMode = 'start' | 'ddl' | 'node';

interface DatePickerFieldProps {
  value: string; // YYYY-MM-DD or ''
  mode: DateFieldMode;
  label?: string;
  emptyText: string;
  compact?: boolean;
  onChange: (nextYmd: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function toYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseYmd(val: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) return null;
  const [y, m, d] = val.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function addDays(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function nextFriday(base: Date): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  const day = d.getDay(); // 0 Sun .. 5 Fri .. 6 Sat
  let diff = (5 - day + 7) % 7;
  if (diff === 0) diff = 7;
  d.setDate(d.getDate() + diff);
  return d;
}

function buildCalendarGrid(year: number, monthIndex: number) {
  const firstDay = new Date(year, monthIndex, 1);
  // 周一=0 ... 周日=6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIndex, 0).getDate();

  const cells: Array<{ ymd: string; day: number; inMonth: boolean }> = [];

  for (let i = startOffset - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const prevDate = new Date(year, monthIndex - 1, d);
    cells.push({ ymd: toYmd(prevDate), day: d, inMonth: false });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    const cur = new Date(year, monthIndex, d);
    cells.push({ ymd: toYmd(cur), day: d, inMonth: true });
  }
  const remain = (7 - (cells.length % 7)) % 7;
  for (let d = 1; d <= remain; d++) {
    const nextDate = new Date(year, monthIndex + 1, d);
    cells.push({ ymd: toYmd(nextDate), day: d, inMonth: false });
  }
  return cells;
}

export function DatePickerField({
  value,
  mode,
  label,
  emptyText,
  compact = false,
  onChange
}: DatePickerFieldProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const initialDate = parseYmd(value) ?? new Date();
  const [viewYear, setViewYear] = useState(initialDate.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialDate.getMonth());
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const target = parseYmd(value) ?? new Date();
    setViewYear(target.getFullYear());
    setViewMonth(target.getMonth());
  }, [open, value]);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current || !panelRef.current) return;
    if (window.innerWidth <= 640) {
      setPos(null); // 移动端使用居中弹层，绝不被裁切
      return;
    }
    const tr = triggerRef.current.getBoundingClientRect();
    const pr = panelRef.current.getBoundingClientRect();
    const pad = 12;
    let left = tr.left;
    let top = tr.bottom + 6;
    if (left + pr.width > window.innerWidth - pad) {
      left = window.innerWidth - pr.width - pad;
    }
    if (top + pr.height > window.innerHeight - pad) {
      top = tr.top - pr.height - 6;
    }
    setPos({ left: Math.max(pad, left), top: Math.max(pad, top) });
  }, [open, viewYear, viewMonth]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onDown = (e: MouseEvent) => {
      if (
        panelRef.current &&
        !panelRef.current.contains(e.target as Node) &&
        triggerRef.current &&
        !triggerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  const today = new Date();
  const todayYmd = toYmd(today);
  const cells = buildCalendarGrid(viewYear, viewMonth);

  const presets: Array<{ label: string; ymd: string }> =
    mode === 'start'
      ? [
          { label: '已在进行中（不填）', ymd: '' },
          { label: '今天', ymd: todayYmd },
          { label: '一周前', ymd: toYmd(addDays(today, -7)) },
          { label: '两周前', ymd: toYmd(addDays(today, -14)) },
          { label: '一个月前', ymd: toYmd(addDays(today, -30)) }
        ]
      : [
          { label: mode === 'ddl' ? '无固定 DDL' : '待定', ymd: '' },
          { label: '今天', ymd: todayYmd },
          { label: '3 天后', ymd: toYmd(addDays(today, 3)) },
          { label: '本周五', ymd: toYmd(nextFriday(today)) },
          { label: '1 周后', ymd: toYmd(addDays(today, 7)) },
          { label: '1 个月后', ymd: toYmd(addDays(today, 30)) }
        ];

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const displayText = value
    ? compact
      ? formatShortDate(value)
      : value
    : emptyText;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`dp-trigger ${compact ? 'compact' : ''} ${value ? 'has-value' : 'is-empty'}`}
        onClick={() => setOpen((v) => !v)}
      >
        {label && <span className="dp-trigger-label">{label}</span>}
        <span className="dp-trigger-val">{displayText}</span>
        {value && !compact && (
          <span
            className="dp-clear-x"
            title="清除日期"
            onClick={(e) => {
              e.stopPropagation();
              onChange('');
            }}
          >
            ×
          </span>
        )}
      </button>

      {open && (
        <div className="dp-portal-layer" onClick={() => setOpen(false)}>
          <div
            ref={panelRef}
            className="dp-panel"
            style={pos ? { position: 'fixed', left: pos.left, top: pos.top } : undefined}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dp-presets">
              {presets.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  className={`dp-preset-chip ${value === p.ymd ? 'active' : ''}`}
                  onClick={() => {
                    onChange(p.ymd);
                    setOpen(false);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <div className="dp-cal-header">
              <div className="dp-nav-group">
                <button
                  type="button"
                  className="dp-nav-btn"
                  title="上一年"
                  onClick={() => setViewYear((y) => y - 1)}
                >
                  «
                </button>
                <button
                  type="button"
                  className="dp-nav-btn"
                  title="上一月"
                  onClick={() => shiftMonth(-1)}
                >
                  ‹
                </button>
              </div>

              <span className="dp-month-title">
                {viewYear} 年 {viewMonth + 1} 月
              </span>

              <div className="dp-nav-group">
                <button
                  type="button"
                  className="dp-nav-btn"
                  title="下一月"
                  onClick={() => shiftMonth(1)}
                >
                  ›
                </button>
                <button
                  type="button"
                  className="dp-nav-btn"
                  title="下一年"
                  onClick={() => setViewYear((y) => y + 1)}
                >
                  »
                </button>
              </div>
            </div>

            <div className="dp-weekdays">
              {WEEKDAYS.map((w) => (
                <span key={w}>{w}</span>
              ))}
            </div>

            <div className="dp-days-grid">
              {cells.map((cell) => {
                const isSelected = value === cell.ymd;
                const isToday = todayYmd === cell.ymd;
                return (
                  <button
                    key={cell.ymd}
                    type="button"
                    className={[
                      'dp-day-cell',
                      cell.inMonth ? '' : 'outside',
                      isToday ? 'today' : '',
                      isSelected ? 'selected' : ''
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => {
                      onChange(cell.ymd);
                      setOpen(false);
                    }}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
