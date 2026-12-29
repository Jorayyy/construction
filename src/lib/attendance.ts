export const MANILA_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function manilaDateKey(value: Date): string {
  return new Date(value.getTime() + MANILA_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(dateKey: string, days: number): string {
  const start = new Date(`${dateKey}T00:00:00Z`).getTime();
  return new Date(start + days * DAY_MS).toISOString().slice(0, 10);
}

export function manilaDayRange(dateKey: string): { start: Date; end: Date } {
  const start = new Date(`${dateKey}T00:00:00+08:00`);
  return { start, end: new Date(start.getTime() + DAY_MS) };
}

export function manilaDateTime(dateKey: string, timeHHMM: string): Date {
  return new Date(`${dateKey}T${timeHHMM}:00+08:00`);
}

export type PunchKind = "clock_in" | "clock_out";
export type PunchSource = "kiosk" | "phone" | "manual";

export type PunchLike = {
  kind: PunchKind;
  punchedAt: Date;
  withinGeofence: boolean | null;
  source: PunchSource;
};

export type DaySummary = {
  workDate: string;
  firstIn: Date | null;
  lastOut: Date | null;
  hours: number;
  punches: number;
  outsideGeofence: number;
  manualCount: number;
  open: boolean;
};

export function summarizeDay(workDate: string, punches: PunchLike[]): DaySummary | null {
  if (punches.length === 0) return null;
  const sorted = [...punches].sort((a, b) => a.punchedAt.getTime() - b.punchedAt.getTime());
  const firstIn = sorted.find((p) => p.kind === "clock_in") ?? null;
  const lastOut = [...sorted].reverse().find((p) => p.kind === "clock_out") ?? null;
  let hours = 0;
  if (firstIn && lastOut && lastOut.punchedAt > firstIn.punchedAt) {
    hours = round2((lastOut.punchedAt.getTime() - firstIn.punchedAt.getTime()) / 3600000);
  }
  return {
    workDate,
    firstIn: firstIn?.punchedAt ?? null,
    lastOut: lastOut?.punchedAt ?? null,
    hours,
    punches: sorted.length,
    outsideGeofence: sorted.filter((p) => p.withinGeofence === false).length,
    manualCount: sorted.filter((p) => p.source === "manual").length,
    open: sorted[sorted.length - 1].kind === "clock_in",
  };
}

export function nextPunchKind(last: PunchKind | null | undefined): PunchKind {
  return last === "clock_in" ? "clock_out" : "clock_in";
}

export function punchKindLabel(kind: PunchKind): string {
  return kind === "clock_in" ? "Clocked in" : "Clocked out";
}
