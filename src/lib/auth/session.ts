import "server-only";
import { and, eq, gt, isNull } from "drizzle-orm";
import { cache } from "react";
import { io } from "next/cache";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { sessions, users, workers } from "@/lib/db/schema";
import { can, type Permission, type Role } from "@/lib/rbac";
import { newSessionToken, sha256Hex } from "./crypto";

const COOKIE_NAME = "site_session";
const SESSION_TTL_MS = 1000 * 60 * 60 * 12;

export type SessionUser = {
  id: string;
  role: Role;
  fullName: string;
  email: string | null;
  phone: string | null;
  workerCode: string | null;
};

export class ActionError extends Error {}

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  await io();
  const token = (await cookies()).get(COOKIE_NAME)?.value;
  if (!token) return null;
  const tokenHash = sha256Hex(token);
  const rows = await db
    .select({
      id: users.id,
      role: users.role,
      fullName: users.fullName,
      email: users.email,
      phone: users.phone,
      workerCode: workers.workerCode,
      sessionId: sessions.id,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .leftJoin(workers, eq(workers.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, new Date()),
        eq(users.isActive, true),
      ),
    )
    .limit(1);
  const row = rows[0];
  if (!row) return null;
  return {
    id: row.id,
    role: row.role,
    fullName: row.fullName,
    email: row.email,
    phone: row.phone,
    workerCode: row.workerCode ?? null,
  };
});

export async function authorize(permission: Permission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) throw new ActionError("Your session expired. Sign in again.");
  if (!can(user.role, permission)) throw new ActionError("Your role cannot do this.");
  return user;
}

export function homeFor(role: Role): string {
  return role === "worker" ? "/payslips" : "/app";
}

export async function requirePageUser(permission?: Permission): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (permission && !can(user.role, permission)) redirect(homeFor(user.role));
  return user;
}

export async function createSession(userId: string): Promise<void> {
  const token = newSessionToken();
  const tokenHash = sha256Hex(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  const userAgent = h.get("user-agent")?.slice(0, 300) ?? null;
  await db.insert(sessions).values({ userId, tokenHash, expiresAt, ip, userAgent });
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function destroyCurrentSession(): Promise<void> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (token) {
    await db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.tokenHash, sha256Hex(token)));
  }
  store.delete(COOKIE_NAME);
}

export async function revokeUserSessions(userId: string): Promise<void> {
  await db
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)));
}
