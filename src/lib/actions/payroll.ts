"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { payrollItems, payrollRuns, payrollSnapshots, projects, weeklySheetEntries, workers } from "@/lib/db/schema";
import { buildPayrollItems } from "@/lib/payroll-run";
import { payrollRunActionSchema, payrollRunCreateSchema, weeklySheetEntrySchema } from "@/lib/validation";
import { weekStartOf } from "@/lib/weekly-sheet";
import { loadWeeklySheet } from "@/lib/weekly-sheet-data";

function revalidatePayroll(runId?: string) {
  revalidatePath("/app/payroll");
  if (runId) revalidatePath(`/app/payroll/${runId}`);
  revalidatePath("/app");
  revalidatePath("/payslips");
}

export async function createPayrollRun(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.write");
    const input = parseInput(payrollRunCreateSchema, formToObject(formData));

    const { runId, workerCount } = await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");

      const [run] = await tx
        .insert(payrollRuns)
        .values({
          projectId: input.projectId,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          createdBy: actor.id,
        })
        .returning({ id: payrollRuns.id });

      const count = await buildPayrollItems(tx, {
        runId: run.id,
        projectId: input.projectId,
        periodStart: input.periodStart,
        periodEnd: input.periodEnd,
      });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "payroll.create",
        entityType: "payroll_run",
        entityId: run.id,
        detail: {
          projectId: input.projectId,
          periodStart: input.periodStart,
          periodEnd: input.periodEnd,
          workers: count,
        },
      });
      return { runId: run.id, workerCount: count };
    });

    revalidatePayroll(runId);
    return { ok: true, message: `Draft payroll prepared for ${workerCount} worker${workerCount === 1 ? "" : "s"}.` };
  });
}

export async function recalculatePayrollRun(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.write");
    const input = parseInput(payrollRunActionSchema, formToObject(formData));

    const workerCount = await db.transaction(async (tx) => {
      const [run] = await tx.select().from(payrollRuns).where(eq(payrollRuns.id, input.runId)).limit(1).for("update");
      if (!run) throw new ActionError("Payroll run not found.");
      if (run.status !== "draft") throw new ActionError("Only draft payroll runs can be recalculated.");

      await tx.delete(payrollItems).where(eq(payrollItems.runId, run.id));
      const count = await buildPayrollItems(tx, {
        runId: run.id,
        projectId: run.projectId,
        periodStart: run.periodStart,
        periodEnd: run.periodEnd,
      });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "payroll.recalculate",
        entityType: "payroll_run",
        entityId: run.id,
        detail: { workers: count },
      });
      return count;
    });

    revalidatePayroll(input.runId);
    return { ok: true, message: `Recalculated from current attendance: ${workerCount} worker${workerCount === 1 ? "" : "s"}.` };
  });
}

export async function lockPayrollRun(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.lock");
    const input = parseInput(payrollRunActionSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [run] = await tx.select().from(payrollRuns).where(eq(payrollRuns.id, input.runId)).limit(1).for("update");
      if (!run) throw new ActionError("Payroll run not found.");
      if (run.status !== "draft") throw new ActionError("Only draft payroll runs can be locked.");

      const items = await tx
        .select({ id: payrollItems.id })
        .from(payrollItems)
        .where(eq(payrollItems.runId, run.id))
        .limit(1);
      if (items.length === 0) throw new ActionError("This payroll run has no items to lock.");

      await tx
        .update(payrollRuns)
        .set({ status: "locked", lockedAt: new Date(), lockedBy: actor.id })
        .where(and(eq(payrollRuns.id, run.id), eq(payrollRuns.status, "draft")));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "payroll.lock",
        entityType: "payroll_run",
        entityId: run.id,
        detail: { projectId: run.projectId, periodStart: run.periodStart, periodEnd: run.periodEnd },
      });
    });

    revalidatePayroll(input.runId);
    return { ok: true, message: "Payroll locked. Workers can now see their payslips." };
  });
}

export async function markPayrollPaid(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.lock");
    const input = parseInput(payrollRunActionSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [run] = await tx.select().from(payrollRuns).where(eq(payrollRuns.id, input.runId)).limit(1).for("update");
      if (!run) throw new ActionError("Payroll run not found.");
      if (run.status !== "locked") throw new ActionError("Only locked payroll runs can be marked paid.");

      await tx
        .update(payrollRuns)
        .set({ status: "paid", paidAt: new Date(), paidBy: actor.id })
        .where(eq(payrollRuns.id, run.id));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "payroll.mark_paid",
        entityType: "payroll_run",
        entityId: run.id,
        detail: { projectId: run.projectId, periodStart: run.periodStart, periodEnd: run.periodEnd },
      });
    });

    revalidatePayroll(input.runId);
    return { ok: true, message: "Marked as paid." };
  });
}

export async function deletePayrollRun(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.write");
    const input = parseInput(payrollRunActionSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [run] = await tx.select().from(payrollRuns).where(eq(payrollRuns.id, input.runId)).limit(1).for("update");
      if (!run) throw new ActionError("Payroll run not found.");
      if (run.status !== "draft") throw new ActionError("Only draft payroll runs can be deleted.");

      await tx.delete(payrollItems).where(eq(payrollItems.runId, run.id));
      await tx.delete(payrollRuns).where(eq(payrollRuns.id, run.id));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "payroll.delete",
        entityType: "payroll_run",
        entityId: run.id,
        detail: { projectId: run.projectId, periodStart: run.periodStart, periodEnd: run.periodEnd, status: run.status },
      });
    });

    revalidatePayroll(input.runId);
    redirect("/app/payroll/weekly");
  });
}

export async function saveWeeklySheet(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.write");
    const rawWeek = formData.get("weekStart");
    if (
      typeof rawWeek !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(rawWeek) ||
      Number.isNaN(Date.parse(`${rawWeek}T00:00:00Z`))
    ) {
      throw new ActionError("Pick a valid week.");
    }
    const weekStart = weekStartOf(rawWeek);

    const raw = new Map<string, { ot?: string; allowance?: string; deduction?: string; ca?: string }>();
    for (const [key, value] of formData.entries()) {
      if (typeof value !== "string") continue;
      const match = /^(ot|allowance|deduction|ca):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(key);
      if (!match) continue;
      const fields = raw.get(match[2]) ?? {};
      if (match[1] === "ot") fields.ot = value;
      else if (match[1] === "allowance") fields.allowance = value;
      else if (match[1] === "deduction") fields.deduction = value;
      else fields.ca = value;
      raw.set(match[2], fields);
    }
    if (raw.size === 0) throw new ActionError("No worker rows to save.");

    const entries = [...raw.entries()].map(([workerId, fields]) => ({
      workerId,
      ...parseInput(weeklySheetEntrySchema, {
        overtimeHours: fields.ot ?? "",
        allowance: fields.allowance ?? "",
        deduction: fields.deduction ?? "",
        caLiquidation: fields.ca ?? "",
      }),
    }));

    await db.transaction(async (tx) => {
      const existing = await tx
        .select({ id: workers.userId })
        .from(workers)
        .where(inArray(workers.userId, entries.map((entry) => entry.workerId)));
      if (existing.length !== entries.length) {
        throw new ActionError("One of the workers on this sheet no longer exists.");
      }

      for (const entry of entries) {
        const values = {
          weekStart,
          workerId: entry.workerId,
          overtimeHours: entry.overtimeHours.toFixed(2),
          allowance: entry.allowance.toFixed(2),
          deduction: entry.deduction.toFixed(2),
          caLiquidation: entry.caLiquidation.toFixed(2),
          updatedBy: actor.id,
        };
        await tx
          .insert(weeklySheetEntries)
          .values(values)
          .onConflictDoUpdate({
            target: [weeklySheetEntries.weekStart, weeklySheetEntries.workerId],
            set: {
              overtimeHours: values.overtimeHours,
              allowance: values.allowance,
              deduction: values.deduction,
              caLiquidation: values.caLiquidation,
              updatedBy: actor.id,
              updatedAt: new Date(),
            },
          });
      }

      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "payroll.weekly_sheet_save",
        entityType: "weekly_sheet",
        entityId: weekStart,
        detail: {
          weekStart,
          workers: entries.length,
          entries: entries.map((entry) => ({
            workerId: entry.workerId,
            overtimeHours: entry.overtimeHours.toFixed(2),
            allowance: entry.allowance.toFixed(2),
            deduction: entry.deduction.toFixed(2),
            caLiquidation: entry.caLiquidation.toFixed(2),
          })),
        },
      });
    });

    const snapshot = await loadWeeklySheet(weekStart);
    await db
      .insert(payrollSnapshots)
      .values({ weekStart, payload: snapshot, savedBy: actor.id })
      .onConflictDoUpdate({
        target: payrollSnapshots.weekStart,
        set: { payload: snapshot, savedBy: actor.id, savedAt: new Date() },
      });

    revalidatePath("/app/payroll/weekly");
    return {
      ok: true,
      message: `Snapshot saved for ${entries.length} worker${entries.length === 1 ? "" : "s"} (${snapshot.rows.length} in preview).`,
    };
  });
}