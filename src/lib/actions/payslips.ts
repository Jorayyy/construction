"use server";

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { formToObject, parseInput } from "@/lib/action";
import { ActionError } from "@/lib/auth/session";
import { verifySecret } from "@/lib/auth/crypto";
import { clearThrottle, getLockedUntil, recordFailure } from "@/lib/auth/throttle";
import { loadCrewAttendance } from "@/lib/crew-attendance";
import { db } from "@/lib/db";
import { payrollItems, payrollRuns, projects, users } from "@/lib/db/schema";
import { normalizeWorkerName, type PayslipLookupResult, type PublicPayslip } from "@/lib/payslips";
import { payslipLookupSchema } from "@/lib/validation";

function lockMessage(until: Date): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
  return `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function lookupPayslips(
  _prev: PayslipLookupResult | null,
  formData: FormData,
): Promise<PayslipLookupResult> {
  try {
    const input = parseInput(payslipLookupSchema, formToObject(formData));
    const name = normalizeWorkerName(input.fullName);
    const h = await headers();
    const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim().slice(0, 64) ?? null;
    const key = `payslip:${ip ?? "local"}:${name}`;
    const lockedUntil = await getLockedUntil(key);
    if (lockedUntil) {
      return { ok: false, error: lockMessage(lockedUntil) };
    }

    const candidates = await db
      .select({ id: users.id, fullName: users.fullName, pinHash: users.pinHash })
      .from(users)
      .where(
        and(
          eq(users.role, "worker"),
          eq(users.isActive, true),
          sql`regexp_replace(lower(btrim(${users.fullName})), '[[:space:]]+', ' ', 'g') = ${name}`,
        ),
      );

    let worker: { id: string; fullName: string } | null = null;
    for (const candidate of candidates) {
      if (await verifySecret(input.pin, candidate.pinHash)) {
        if (worker) {
          await recordFailure(key);
          return { ok: false, error: "Name or PIN is incorrect." };
        }
        worker = { id: candidate.id, fullName: candidate.fullName };
      }
    }

    if (!worker) {
      await recordFailure(key);
      return { ok: false, error: "Name or PIN is incorrect." };
    }
    await clearThrottle(key);

    const [rows, attendance] = await Promise.all([
      db
        .select({
          id: payrollItems.id,
          daysWorked: payrollItems.daysWorked,
          hoursWorked: payrollItems.hoursWorked,
          basicPay: payrollItems.basicPay,
          lines: payrollItems.lines,
          grossPay: payrollItems.grossPay,
          totalDeductions: payrollItems.totalDeductions,
          netPay: payrollItems.netPay,
          periodStart: payrollRuns.periodStart,
          periodEnd: payrollRuns.periodEnd,
          status: payrollRuns.status,
          projectName: projects.name,
          projectCode: projects.code,
        })
        .from(payrollItems)
        .innerJoin(payrollRuns, eq(payrollRuns.id, payrollItems.runId))
        .innerJoin(projects, eq(projects.id, payrollRuns.projectId))
        .where(and(eq(payrollItems.workerId, worker.id), inArray(payrollRuns.status, ["locked", "paid"])))
        .orderBy(desc(payrollRuns.periodStart)),
      loadCrewAttendance(worker.id),
    ]);

    const payslips: PublicPayslip[] = rows.map((row) => ({
      ...row,
      status: row.status === "paid" ? "paid" : "locked",
    }));
    return { ok: true, workerName: worker.fullName, payslips, attendance };
  } catch (error) {
    if (error instanceof ActionError) {
      return { ok: false, error: error.message };
    }
    console.error("Payslip lookup failed:", error);
    return { ok: false, error: "Something went wrong. Try again." };
  }
}
