import { round2 } from "./attendance";

export type WorkSchedule = {
  shiftStart: string;
  shiftEnd: string;
  breakStart: string | null;
  breakEnd: string | null;
};

export type ScheduleDayResult = {
  hasSchedule: boolean;
  scheduledMinutes: number;
  lateMinutes: number;
  undertimeMinutes: number;
  lostMinutes: number;
  deduction: number;
};

export function parseTimeMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function normalizeRange(start: number, end: number): [number, number] {
  return end <= start ? [start, end + 1440] : [start, end];
}

export function scheduleLabel(schedule: WorkSchedule): string {
  const breakText =
    schedule.breakStart && schedule.breakEnd ? ` · break ${schedule.breakStart}–${schedule.breakEnd}` : "";
  return `${schedule.shiftStart}–${schedule.shiftEnd}${breakText}`;
}

export function computeScheduleDay(input: {
  schedule: WorkSchedule | null;
  firstInMin: number;
  lastOutMin: number;
  dailyRate: number;
}): ScheduleDayResult {
  const empty: ScheduleDayResult = {
    hasSchedule: false,
    scheduledMinutes: 0,
    lateMinutes: 0,
    undertimeMinutes: 0,
    lostMinutes: 0,
    deduction: 0,
  };
  if (!input.schedule) return empty;

  const start = parseTimeMinutes(input.schedule.shiftStart);
  const rawEnd = parseTimeMinutes(input.schedule.shiftEnd);
  if (start === null || rawEnd === null) return empty;
  const [shiftStart, shiftEnd] = normalizeRange(start, rawEnd);

  let segments: [number, number][] = [[shiftStart, shiftEnd]];
  if (input.schedule.breakStart && input.schedule.breakEnd) {
    const rawBreakStart = parseTimeMinutes(input.schedule.breakStart);
    const rawBreakEnd = parseTimeMinutes(input.schedule.breakEnd);
    if (rawBreakStart !== null && rawBreakEnd !== null) {
      let breakStart = rawBreakStart;
      while (breakStart < shiftStart) breakStart += 1440;
      let breakEnd = rawBreakEnd;
      if (breakEnd <= breakStart) breakEnd += 1440;
      if (breakStart >= shiftStart && breakEnd <= shiftEnd && breakEnd > breakStart) {
        segments = [
          [shiftStart, breakStart],
          [breakEnd, shiftEnd],
        ];
      }
    }
  }

  const scheduledMinutes = segments.reduce((sum, [a, b]) => sum + (b - a), 0);
  if (scheduledMinutes <= 0) return empty;

  const presenceStart = input.firstInMin;
  const presenceEnd = Math.max(input.lastOutMin, presenceStart);
  let late = 0;
  let undertime = 0;
  for (const [a, b] of segments) {
    const required = b - a;
    if (presenceEnd <= a) {
      undertime += required;
    } else if (presenceStart >= b) {
      late += required;
    } else {
      if (presenceStart > a) late += presenceStart - a;
      if (presenceEnd < b) undertime += b - presenceEnd;
    }
  }

  const lateMinutes = Math.max(0, Math.ceil(late - 1e-6));
  const undertimeMinutes = Math.max(0, Math.ceil(undertime - 1e-6));
  const lostMinutes = Math.min(scheduledMinutes, lateMinutes + undertimeMinutes);
  const deduction =
    lostMinutes > 0 && input.dailyRate > 0
      ? round2((input.dailyRate / scheduledMinutes) * lostMinutes)
      : 0;

  return {
    hasSchedule: true,
    scheduledMinutes,
    lateMinutes,
    undertimeMinutes,
    lostMinutes,
    deduction,
  };
}
