import type { PayLine } from "./payroll";

export type PublicPayslip = {
  id: string;
  daysWorked: string;
  hoursWorked: string;
  basicPay: string;
  lines: PayLine[];
  grossPay: string;
  totalDeductions: string;
  netPay: string;
  periodStart: string;
  periodEnd: string;
  status: "locked" | "paid";
  projectName: string;
  projectCode: string;
};

export type PublicAttendanceDay = {
  workDate: string;
  projectId: string;
  projectCode: string;
  projectName: string;
  firstIn: string | null;
  lastOut: string | null;
  hours: number;
  lateMinutes: number | null;
  undertimeMinutes: number | null;
  hasSchedule: boolean;
  complete: boolean;
  status: "approved" | "flagged" | "pending";
};

export type PayslipLookupResult =
  | { ok: true; workerName: string; payslips: PublicPayslip[]; attendance: PublicAttendanceDay[] }
  | { ok: false; error: string };

export function normalizeWorkerName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}
