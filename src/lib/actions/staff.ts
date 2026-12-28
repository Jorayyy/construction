"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { hashSecret } from "@/lib/auth/crypto";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { sessions, users } from "@/lib/db/schema";
import { staffCreateSchema, staffPasswordSchema, staffStatusSchema } from "@/lib/validation";

export async function createStaff(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("users.manage");
    const input = parseInput(staffCreateSchema, formToObject(formData));
    const passwordHash = await hashSecret(input.password);

    await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          role: input.role,
          fullName: input.fullName,
          email: input.email,
          passwordHash,
        })
        .returning({ id: users.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "staff.create",
        entityType: "user",
        entityId: user.id,
        detail: { email: input.email, role: input.role, fullName: input.fullName },
      });
    });

    revalidatePath("/app/access");
    return { ok: true, message: `${input.fullName} can now sign in as ${input.role}.` };
  });
}

export async function resetStaffPassword(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("users.manage");
    const input = parseInput(staffPasswordSchema, formToObject(formData));
    const passwordHash = await hashSecret(input.password);

    await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(and(eq(users.id, input.userId), ne(users.role, "worker")))
        .limit(1);
      if (!target) throw new ActionError("Staff account not found.");
      await tx.update(users).set({ passwordHash, updatedAt: new Date() }).where(eq(users.id, input.userId));
      await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, input.userId));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "staff.password_reset",
        entityType: "user",
        entityId: input.userId,
        detail: { role: target.role, self: input.userId === actor.id },
      });
    });

    revalidatePath("/app/access");
    return {
      ok: true,
      message: input.userId === actor.id ? "Password changed. Sign in again with the new password." : "Password reset. Their sessions were signed out.",
    };
  });
}

export async function setStaffActive(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("users.manage");
    const input = parseInput(staffStatusSchema, formToObject(formData));
    if (input.userId === actor.id && !input.isActive) {
      throw new ActionError("You cannot deactivate your own account.");
    }

    await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: users.id, role: users.role, isActive: users.isActive })
        .from(users)
        .where(and(eq(users.id, input.userId), ne(users.role, "worker")))
        .limit(1);
      if (!target) throw new ActionError("Staff account not found.");
      if (target.isActive === input.isActive) return;

      if (!input.isActive && target.role === "owner") {
        const others = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.role, "owner"), eq(users.isActive, true), ne(users.id, input.userId)));
        if (others.length === 0) throw new ActionError("Keep at least one active owner account.");
      }

      await tx.update(users).set({ isActive: input.isActive, updatedAt: new Date() }).where(eq(users.id, input.userId));
      if (!input.isActive) {
        await tx.update(sessions).set({ revokedAt: new Date() }).where(eq(sessions.userId, input.userId));
      }
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: input.isActive ? "staff.activate" : "staff.deactivate",
        entityType: "user",
        entityId: input.userId,
        detail: { role: target.role },
      });
    });

    revalidatePath("/app/access");
    return { ok: true, message: input.isActive ? "Account reactivated." : "Account deactivated and signed out." };
  });
}
