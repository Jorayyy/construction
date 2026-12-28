import "server-only";
import { sql } from "drizzle-orm";
import { db } from "@/lib/db";

export const MAX_FAILURES = 5;
export const WINDOW_MINUTES = 15;
export const LOCK_MINUTES = 15;

export async function getLockedUntil(key: string): Promise<Date | null> {
  const rows = await db.execute<{ locked_until: Date | string | null }>(
    sql`select locked_until from login_throttle where key = ${key}`,
  );
  const value = rows[0]?.locked_until;
  if (!value) return null;
  const lockedUntil = value instanceof Date ? value : new Date(value);
  return lockedUntil.getTime() > Date.now() ? lockedUntil : null;
}

export async function recordFailure(key: string): Promise<void> {
  await db.execute(sql`
    insert into login_throttle (key, fail_count, first_fail_at, locked_until)
    values (${key}, 1, now(), null)
    on conflict (key) do update set
      fail_count = case
        when login_throttle.first_fail_at < now() - make_interval(mins => ${WINDOW_MINUTES}) then 1
        else login_throttle.fail_count + 1
      end,
      first_fail_at = case
        when login_throttle.first_fail_at < now() - make_interval(mins => ${WINDOW_MINUTES}) then now()
        else login_throttle.first_fail_at
      end,
      locked_until = case
        when (case
          when login_throttle.first_fail_at < now() - make_interval(mins => ${WINDOW_MINUTES}) then 1
          else login_throttle.fail_count + 1
        end) >= ${MAX_FAILURES}
        then now() + make_interval(mins => ${LOCK_MINUTES})
        else login_throttle.locked_until
      end
  `);
}

export async function clearThrottle(key: string): Promise<void> {
  await db.execute(sql`delete from login_throttle where key = ${key}`);
}
