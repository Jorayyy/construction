"use server";

import { and, eq, ne } from "drizzle-orm";
import { redirect } from "next/navigation";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { verifySecret } from "@/lib/auth/crypto";
import { createSession, destroyCurrentSession, getCurrentUser } from "@/lib/auth/session";
import { clearThrottle, getLockedUntil, recordFailure } from "@/lib/auth/throttle";
import { db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { staffLoginSchema, workerLoginSchema } from "@/lib/validation";

function lockMessage(until: Date): string {
  const minutes = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 60000));
  return `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
}

export async function staffLogin(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const input = parseInput(staffLoginSchema, formToObject(formData));
    const key = `staff:${input.email}`;
    const lockedUntil = await getLockedUntil(key);
    if (lockedUntil) {
      return { ok: false, error: lockMessage(lockedUntil) };
    }

    const [user] = await db
      .select({
        id: users.id,
        role: users.role,
        passwordHash: users.passwordHash,
        isActive: users.isActive,
      })
      .from(users)
      .where(and(eq(users.email, input.email), ne(users.role, "worker")))
      .limit(1);

    const valid = user ? await verifySecret(input.password, user.passwordHash) : false;
    if (!user || !valid || !user.isActive) {
      await recordFailure(key);
      return { ok: false, error: "Email or password is incorrect." };
    }

    await clearThrottle(key);
    await db.transaction(async (tx) => {
      await appendAudit(tx, {
        actorUserId: user.id,
        actorRole: user.role,
        action: "auth.login",
        entityType: "user",
        entityId: user.id,
        detail: { role: user.role },
      });
    });
    await createSession(user.id);
    redirect("/app");
  });
}

export async function workerLogin(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const input = parseInput(workerLoginSchema, formToObject(formData));
    const key = `worker:${input.phone}`;
    const lockedUntil = await getLockedUntil(key);
    if (lockedUntil) {
      return { ok: false, error: lockMessage(lockedUntil) };
    }

    const [user] = await db
      .select({
        id: users.id,
        pinHash: users.pinHash,
        isActive: users.isActive,
      })
      .from(users)
      .where(and(eq(users.phone, input.phone), eq(users.role, "worker")))
      .limit(1);

    const valid = user ? await verifySecret(input.pin, user.pinHash) : false;
    if (!user || !valid || !user.isActive) {
      await recordFailure(key);
      return { ok: false, error: "Mobile number or PIN is incorrect." };
    }

    await clearThrottle(key);
    await db.transaction(async (tx) => {
      await appendAudit(tx, {
        actorUserId: user.id,
        actorRole: "worker",
        action: "auth.login",
        entityType: "user",
        entityId: user.id,
        detail: { role: "worker" },
      });
    });
    await createSession(user.id);
    redirect("/me");
  });
}

export async function logoutAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) {
    await db.transaction(async (tx) => {
      await appendAudit(tx, {
        actorUserId: user.id,
        actorRole: user.role,
        action: "auth.logout",
        entityType: "user",
        entityId: user.id,
        detail: {},
      });
    });
  }
  await destroyCurrentSession();
  redirect("/login");
}
