"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { hashSecret } from "@/lib/auth/crypto";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { sessions, users, workers } from "@/lib/db/schema";
import {
  workerCreateSchema,
  workerDeleteSchema,
  workerPinSchema,
  workerStatusSchema,
  workerUpdateSchema,
} from "@/lib/validation";

export async function createWorker(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerCreateSchema, formToObject(formData));
    const pinHash = await hashSecret(input.pin);

    await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          role: "worker",
          fullName: input.fullName,
          phone: input.phone,
          pinHash,
        })
        .returning({ id: users.id });
      await tx.insert(workers).values({
        userId: user.id,
        workerCode: input.workerCode,
        baseRate: input.baseRate.toFixed(2),
        trade: input.trade ?? "",
        dateHired: input.dateHired,
      });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "worker.create",
        entityType: "worker",
        entityId: user.id,
        detail: { workerCode: input.workerCode, fullName: input.fullName, phone: input.phone, baseRate: input.baseRate.toFixed(2) },
      });
    });

    revalidatePath("/app/workers");
    revalidatePath("/app");
    return { ok: true, message: `Crew member ${input.fullName} added.` };
  });
}

export async function updateWorker(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerUpdateSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          fullName: users.fullName,
          phone: users.phone,
          workerCode: workers.workerCode,
          baseRate: workers.baseRate,
          trade: workers.trade,
          dateHired: workers.dateHired,
          address: workers.address,
          emergencyContactName: workers.emergencyContactName,
          emergencyContactPhone: workers.emergencyContactPhone,
        })
        .from(workers)
        .innerJoin(users, eq(users.id, workers.userId))
        .where(eq(workers.userId, input.workerId))
        .limit(1);
      if (!current) throw new ActionError("Crew member not found.");

      const next = {
        fullName: input.fullName,
        phone: input.phone,
        workerCode: input.workerCode,
        baseRate: input.baseRate.toFixed(2),
        trade: input.trade ?? "",
        dateHired: input.dateHired,
        address: input.address,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
      };
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (current[key] !== next[key]) changes[key] = { from: current[key], to: next[key] };
      }
      if (Object.keys(changes).length === 0) {
        return;
      }

      await tx
        .update(users)
        .set({ fullName: next.fullName, phone: next.phone, updatedAt: new Date() })
        .where(eq(users.id, input.workerId));
      await tx
        .update(workers)
        .set({
          workerCode: next.workerCode,
          baseRate: next.baseRate,
          trade: next.trade,
          dateHired: next.dateHired,
          address: next.address,
          emergencyContactName: next.emergencyContactName,
          emergencyContactPhone: next.emergencyContactPhone,
        })
        .where(eq(workers.userId, input.workerId));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "worker.update",
        entityType: "worker",
        entityId: input.workerId,
        detail: { changes },
      });
    });

    revalidatePath("/app/workers");
    revalidatePath(`/app/workers/${input.workerId}`);
    return { ok: true, message: "Crew member record updated." };
  });
}

export async function resetWorkerPin(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerPinSchema, formToObject(formData));
    const pinHash = await hashSecret(input.pin);

    await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(and(eq(users.id, input.workerId), eq(users.role, "worker")))
        .limit(1);
      if (!target) throw new ActionError("Crew member not found.");
      await tx.update(users).set({ pinHash, updatedAt: new Date() }).where(eq(users.id, input.workerId));
      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, input.workerId), isNull(sessions.revokedAt)));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "worker.pin_reset",
        entityType: "worker",
        entityId: input.workerId,
        detail: {},
      });
    });

    revalidatePath(`/app/workers/${input.workerId}`);
    return { ok: true, message: "PIN reset. Use it at the kiosk and on the payslip page." };
  });
}

export async function setWorkerStatus(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerStatusSchema, formToObject(formData));
    const isActive = input.status === "active";

    await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, input.workerId), eq(users.role, "worker")))
        .limit(1);
      if (!target) throw new ActionError("Crew member not found.");
      await tx.update(workers).set({ status: input.status }).where(eq(workers.userId, input.workerId));
      await tx.update(users).set({ isActive, updatedAt: new Date() }).where(eq(users.id, input.workerId));
      if (!isActive) {
        await tx
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(and(eq(sessions.userId, input.workerId), isNull(sessions.revokedAt)));
      }
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: isActive ? "worker.activate" : "worker.deactivate",
        entityType: "worker",
        entityId: input.workerId,
        detail: { status: input.status },
      });
    });

    revalidatePath("/app/workers");
    revalidatePath(`/app/workers/${input.workerId}`);
    revalidatePath("/app");
    return { ok: true, message: isActive ? "Crew member reactivated." : "Crew member deactivated." };
  });
}

export async function deleteWorker(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerDeleteSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: users.id, fullName: users.fullName, workerCode: workers.workerCode, status: workers.status })
        .from(workers)
        .innerJoin(users, eq(users.id, workers.userId))
        .where(and(eq(workers.userId, input.workerId), isNull(workers.deletedAt)))
        .limit(1);
      if (!target) throw new ActionError("Crew member not found.");
      if (target.status !== "inactive") {
        throw new ActionError("Deactivate this crew member first, then delete them.");
      }

      await tx.update(workers).set({ deletedAt: new Date() }).where(eq(workers.userId, target.id));
      await tx.update(users).set({ isActive: false, updatedAt: new Date() }).where(eq(users.id, target.id));
      await tx
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.userId, target.id), isNull(sessions.revokedAt)));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "worker.delete",
        entityType: "worker",
        entityId: target.id,
        detail: { workerCode: target.workerCode, fullName: target.fullName, mode: "hidden", historyKept: true },
      });
    });

    revalidatePath("/app/workers");
    revalidatePath("/app");
    return { ok: true, message: "Crew member removed from the roster. Records stay intact." };
  });
}
