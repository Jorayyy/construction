"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import { addDays } from "@/lib/attendance";
import { WEEKDAYS, monthLabel } from "@/lib/calendar";
import { todayManila } from "@/lib/format";

function sundayOf(dateKey: string): string {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return addDays(dateKey, -day);
}

function monthCells(month: string): { date: string; inMonth: boolean }[] {
  const first = `${month}-01`;
  const start = addDays(first, -new Date(`${first}T00:00:00Z`).getUTCDay());
  return Array.from({ length: 42 }, (_, index) => {
    const date = addDays(start, index);
    return { date, inMonth: date.startsWith(month) };
  });
}

function dayNumber(dateKey: string): string {
  return String(Number(dateKey.slice(8)));
}

function IconChevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path
        d={direction === "left" ? "M12.5 4.5 7 10l5.5 5.5" : "M7.5 4.5 13 10l-5.5 5.5"}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function WeekPicker({ weekStart, label }: { weekStart: string; label: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [viewMonth, setViewMonth] = useState(weekStart.slice(0, 7));
  const [focusDate, setFocusDate] = useState(weekStart);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const today = todayManila();
  const selectedWeekEnd = addDays(weekStart, 6);

  function openPicker() {
    setViewMonth(weekStart.slice(0, 7));
    setFocusDate(weekStart);
    setOpen(true);
  }

  function closePicker(restoreFocus: boolean) {
    setOpen(false);
    if (restoreFocus) triggerRef.current?.focus();
  }

  function choose(dateKey: string) {
    setOpen(false);
    const next = sundayOf(dateKey);
    if (next !== weekStart) router.push(`/app/payroll/weekly?start=${next}`);
  }

  function shiftMonth(delta: number) {
    const [year, month] = viewMonth.split("-").map(Number);
    const date = new Date(Date.UTC(year, month - 1 + delta, 1));
    setViewMonth(`${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`);
  }

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${focusDate}"]`)?.focus();
  }, [open, focusDate, viewMonth]);

  function onGridKeyDown(event: ReactKeyboardEvent) {
    const delta =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" ? -7 : event.key === "ArrowDown" ? 7 : 0;
    if (!delta) return;
    event.preventDefault();
    const next = addDays(focusDate, delta);
    if (next.slice(0, 7) !== viewMonth) setViewMonth(next.slice(0, 7));
    setFocusDate(next);
  }

  return (
    <div ref={rootRef} className="relative">
      <input type="hidden" name="start" value={weekStart} />
      <button
        ref={triggerRef}
        type="button"
        className="field-input flex w-auto min-w-[13.5rem] items-center justify-between gap-3 text-left font-medium"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Week starting ${label}. Change week`}
        onClick={() => (open ? closePicker(false) : openPicker())}
      >
        <span className="tabular-nums">{label}</span>
        <svg viewBox="0 0 20 20" className="h-[18px] w-[18px] shrink-0 text-ink-soft" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
          <rect x="3" y="4.5" width="14" height="12.5" rx="2" />
          <path d="M3 8.5h14M7 2.75v3M13 2.75v3" strokeLinecap="round" />
        </svg>
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Choose payroll week"
          className="absolute left-0 top-[calc(100%+6px)] z-30 w-[19.5rem] max-w-[calc(100vw-2rem)] rounded-xl border border-line bg-surface p-3 shadow-lg"
        >
          <div className="mb-2 flex items-center justify-between">
            <p className="font-display text-[15px] font-semibold tracking-tight" aria-live="polite">
              {monthLabel(`${viewMonth}-01`)}
            </p>
            <div className="flex items-center gap-1">
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
              >
                <IconChevron direction="left" />
              </button>
              <button
                type="button"
                className="flex size-11 items-center justify-center rounded-lg text-ink-soft hover:bg-paper hover:text-ink"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
              >
                <IconChevron direction="right" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-y-1" ref={gridRef} onKeyDown={onGridKeyDown}>
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className={`pb-1 text-center text-[11px] font-semibold uppercase tracking-wide ${
                  day === "Sun" ? "text-ink" : "text-ink-soft"
                }`}
              >
                {day.slice(0, 2)}
              </div>
            ))}
            {monthCells(viewMonth).map(({ date, inMonth }) => {
              const inWeek = date >= weekStart && date <= selectedWeekEnd;
              const isStart = date === weekStart;
              const isToday = date === today;
              const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
              const bandEdge =
                inWeek && weekday === 0 ? "rounded-l-md" : inWeek && weekday === 6 ? "rounded-r-md" : "";
              const tone = isStart
                ? "bg-ink font-semibold text-white hover:bg-ink"
                : inWeek
                  ? `bg-accent text-accent-ink hover:bg-[var(--accent-hover)] ${bandEdge}`
                  : inMonth
                    ? "text-ink hover:bg-paper"
                    : "text-ink-soft/60 hover:bg-paper";
              return (
                <button
                  key={date}
                  type="button"
                  data-date={date}
                  aria-label={`${date}${isStart ? ", selected week start" : inWeek ? ", in selected week" : ""}`}
                  aria-current={isToday ? "date" : undefined}
                  tabIndex={date === focusDate ? 0 : -1}
                  className={`relative flex h-10 items-center justify-center text-sm tabular-nums transition-colors duration-100 ${tone} ${
                    isToday && !inWeek ? "ring-1 ring-inset ring-ink/50" : ""
                  }`}
                  onClick={() => choose(date)}
                >
                  {dayNumber(date)}
                  {isToday && inWeek ? (
                    <span
                      className={`absolute bottom-1 size-1 rounded-full ${isStart ? "bg-white" : "bg-ink"}`}
                      aria-hidden="true"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between border-t border-line pt-2">
            <span className="text-xs text-ink-soft">Sundays start the week</span>
            <button
              type="button"
              className="rounded-md px-2 py-1.5 text-sm font-semibold text-ink hover:bg-paper"
              onClick={() => choose(today)}
            >
              This week
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
