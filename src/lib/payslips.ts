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

export type PayslipLookupResult =
  | { ok: true; workerName: string; payslips: PublicPayslip[] }
  | { ok: false; error: string };

export function normalizeWorkerName(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toLowerCase();
}
