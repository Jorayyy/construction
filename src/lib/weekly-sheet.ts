import { addDays, round2 } from "./attendance";
import { computePayroll, type PayComponentLike } from "./payroll";

const MONTHS = ["JAN.", "FEB.", "MAR.", "APR.", "MAY", "JUN.", "JUL.", "AUG.", "SEP.", "OCT.", "NOV.", "DEC."];

function dateParts(dateKey: string): { year: number; month: number; day: number } {
  const [year, month, day] = dateKey.split("-").map(Number);
  return { year, month, day };
}

export function weekStartOf(dateKey: string): string {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return addDays(dateKey, -day);
}

export function weekEndOf(weekStart: string): string {
  return addDays(weekStart, 6);
}

export function weekLabel(weekStart: string): string {
  const start = dateParts(weekStart);
  const end = dateParts(weekEndOf(weekStart));
  if (start.year === end.year && start.month === end.month) {
    return `${MONTHS[start.month - 1]} ${start.day}\u2013${end.day}, ${end.year}`;
  }
  if (start.year === end.year) {
    return `${MONTHS[start.month - 1]} ${start.day} \u2013 ${MONTHS[end.month - 1]} ${end.day}, ${end.year}`;
  }
  return `${MONTHS[start.month - 1]} ${start.day}, ${start.year} \u2013 ${MONTHS[end.month - 1]} ${end.day}, ${end.year}`;
}

export type WeeklyAssignmentSpan = {
  projectId: string;
  startDate: string;
  endDate: string | null;
};

export function assignedProjectOn(assignments: WeeklyAssignmentSpan[], day: string): string | null {
  let best: WeeklyAssignmentSpan | null = null;
  for (const assignment of assignments) {
    if (assignment.startDate > day) continue;
    if (assignment.endDate && assignment.endDate < day) continue;
    if (
      !best ||
      assignment.startDate > best.startDate ||
      (assignment.startDate === best.startDate &&
        ((assignment.endDate === null && best.endDate !== null) ||
          (assignment.endDate !== null &&
            best.endDate !== null &&
            assignment.endDate > best.endDate)))
    ) {
      best = assignment;
    }
  }
  return best?.projectId ?? null;
}

export type WeeklySheetProjectColumn = {
  projectId: string;
  projectCode: string;
  projectName: string;
  onsitePremium: number;
};

export type WeeklySheetSiteInput = WeeklySheetProjectColumn & {
  daysWorked: number;
  hoursWorked: number;
};

export type WeeklySheetEntryInput = {
  overtimeHours: number;
  allowance: number;
  deduction: number;
  caLiquidation: number;
};

export type WeeklySheetSite = {
  projectId: string;
  rate: number;
  days: number;
  hours: number;
  basic: number;
};

export type WeeklyDtrDay = {
  workDate: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  rate: number;
  firstIn: Date;
  lastOut: Date;
  hours: number;
  scheduleLabel: string | null;
  hasSchedule: boolean;
  lateMinutes: number;
  undertimeMinutes: number;
  deduction: number;
};

export type WeeklySheetRow = {
  workerId: string;
  workerName: string;
  workerCode: string;
  baseRate: number;
  sites: WeeklySheetSite[];
  dtr: WeeklyDtrDay[];
  basicPay: number;
  lateUndertimeDeduction: number;
  overtimeRate: number;
  overtimeHours: number;
  overtimePay: number;
  defaultAllowance: number;
  defaultDeduction: number;
  allowance: number;
  deduction: number;
  caLiquidation: number;
  total: number;
};

export type WeeklySheetTotals = {
  caLiquidation: number;
  basicPay: number;
  lateUndertimeDeduction: number;
  sites: { projectId: string; days: number; basic: number }[];
  overtimeHours: number;
  overtimePay: number;
  allowance: number;
  deduction: number;
  total: number;
};

export function computeWeeklySheetRow(input: {
  worker: { id: string; fullName: string; workerCode: string; baseRate: number };
  sites: WeeklySheetSiteInput[];
  componentsByProject: Map<string, PayComponentLike[]>;
  entry: WeeklySheetEntryInput | null;
  lateUndertimeDeduction?: number;
  dtr?: WeeklyDtrDay[];
}): WeeklySheetRow {
  const sites: WeeklySheetSite[] = [];
  let basicPay = 0;
  let defaultAllowance = 0;
  let defaultDeduction = 0;

  for (const site of input.sites) {
    const rate = round2(input.worker.baseRate + site.onsitePremium);
    const basic = round2(rate * site.daysWorked);
    const computation = computePayroll({
      dailyRate: rate,
      daysWorked: site.daysWorked,
      hoursWorked: site.hoursWorked,
      components: input.componentsByProject.get(site.projectId) ?? [],
    });
    for (const line of computation.lines) {
      if (line.kind === "earning") defaultAllowance += line.computed;
      else defaultDeduction += line.computed;
    }
    basicPay += basic;
    sites.push({
      projectId: site.projectId,
      rate,
      days: round2(site.daysWorked),
      hours: round2(site.hoursWorked),
      basic,
    });
  }

  basicPay = round2(basicPay);
  defaultAllowance = round2(defaultAllowance);
  defaultDeduction = round2(defaultDeduction);
  const overtimeHours = round2(input.entry?.overtimeHours ?? 0);
  const overtimeRate = round2(input.worker.baseRate / 8);
  const overtimePay = round2((input.worker.baseRate / 8) * overtimeHours);
  const allowance = input.entry ? round2(input.entry.allowance) : defaultAllowance;
  const deduction = input.entry ? round2(input.entry.deduction) : defaultDeduction;
  const caLiquidation = round2(input.entry?.caLiquidation ?? 0);
  const lateUndertimeDeduction = round2(input.lateUndertimeDeduction ?? 0);

  return {
    workerId: input.worker.id,
    workerName: input.worker.fullName,
    workerCode: input.worker.workerCode,
    baseRate: round2(input.worker.baseRate),
    sites,
    dtr: input.dtr ?? [],
    basicPay,
    lateUndertimeDeduction,
    overtimeRate,
    overtimeHours,
    overtimePay,
    defaultAllowance,
    defaultDeduction,
    allowance,
    deduction,
    caLiquidation,
    total: round2(basicPay - lateUndertimeDeduction + overtimePay + allowance - deduction),
  };
}

export function computeWeeklySheetTotals(
  rows: WeeklySheetRow[],
  columns: WeeklySheetProjectColumn[],
): WeeklySheetTotals {
  const siteTotals = new Map(columns.map((c) => [c.projectId, { projectId: c.projectId, days: 0, basic: 0 }]));
  let caLiquidation = 0;
  let basicPay = 0;
  let lateUndertimeDeduction = 0;
  let overtimeHours = 0;
  let overtimePay = 0;
  let allowance = 0;
  let deduction = 0;
  let total = 0;

  for (const row of rows) {
    caLiquidation += row.caLiquidation;
    basicPay += row.basicPay;
    lateUndertimeDeduction += row.lateUndertimeDeduction;
    overtimeHours += row.overtimeHours;
    overtimePay += row.overtimePay;
    allowance += row.allowance;
    deduction += row.deduction;
    total += row.total;
    for (const site of row.sites) {
      const target = siteTotals.get(site.projectId);
      if (!target) continue;
      target.days += site.days;
      target.basic += site.basic;
    }
  }

  return {
    caLiquidation: round2(caLiquidation),
    basicPay: round2(basicPay),
    lateUndertimeDeduction: round2(lateUndertimeDeduction),
    sites: columns.map((c) => {
      const target = siteTotals.get(c.projectId)!;
      return { projectId: c.projectId, days: round2(target.days), basic: round2(target.basic) };
    }),
    overtimeHours: round2(overtimeHours),
    overtimePay: round2(overtimePay),
    allowance: round2(allowance),
    deduction: round2(deduction),
    total: round2(total),
  };
}