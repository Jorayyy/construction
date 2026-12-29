"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { payrollItems, payrollRuns, projects } from "@/lib/db/schema";
import { buildPayrollItems } from "@/lib/payroll-run";
import { payrollRunActionSchema, payrollRunCreateSchema } from "@/lib/validation";

function revalidatePayroll(runId?: string) {
  revalidatePath("/app/payroll");
  if (runId) revalidatePath(`/app/payroll/${runId}`);
  revalidatePath("/app");
  revalidatePath("/me");
}

export async function createPayrollRun(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("payroll.write");
    const input = parseInput(payrollRunCreateSchema, formToObject(formData));

    const { runId, workerCount } = await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(eq(projects.id, input.projectId))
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
