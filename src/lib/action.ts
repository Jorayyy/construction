import "server-only";
import type { z } from "zod";
import { ActionError } from "@/lib/auth/session";

export type ActionResult = { ok: true; message?: string; link?: string } | { ok: false; error: string };

export function isRedirectError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "digest" in error &&
    typeof (error as { digest: unknown }).digest === "string" &&
    (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
  );
}

function pgError(error: unknown): { code?: string; constraint?: string } | null {
  if (typeof error !== "object" || error === null) return null;
  const e = error as { code?: unknown; constraint_name?: unknown; constraint?: unknown };
  const constraint =
    typeof e.constraint_name === "string"
      ? e.constraint_name
      : typeof e.constraint === "string"
        ? e.constraint
        : undefined;
  return { code: typeof e.code === "string" ? e.code : undefined, constraint };
}

const UNIQUE_MESSAGES: Record<string, string> = {
  users_phone_unique: "That phone number is already registered.",
  users_email_unique: "That email is already registered.",
  workers_worker_code_unique: "That crew member code is already taken.",
  projects_code_unique: "That project code is already taken.",
  assignments_open_unique: "This crew member already has an open assignment on this project.",
  pay_components_project_name_unique: "A line item with that name already exists on this project.",
  payroll_runs_project_period_unique: "A payroll run already exists for this project and period.",
  groups_name_unique: "A crew with that name already exists.",
};

export async function runAction(fn: () => Promise<ActionResult | void>): Promise<ActionResult> {
  try {
    const result = await fn();
    return result ?? { ok: true };
  } catch (error) {
    if (isRedirectError(error)) throw error;
    if (error instanceof ActionError) return { ok: false, error: error.message };
    const pg = pgError(error);
    if (pg?.code === "23505") {
      return {
        ok: false,
        error: (pg.constraint && UNIQUE_MESSAGES[pg.constraint]) || "That value is already in use.",
      };
    }
    if (pg?.code === "23514") {
      return { ok: false, error: "That value is outside the allowed range." };
    }
    console.error("Action failed:", error);
    return { ok: false, error: "Something went wrong. Nothing was saved." };
  }
}

export function parseInput<T>(schema: z.ZodType<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new ActionError(result.error.issues[0]?.message ?? "Check the form values and try again.");
  }
  return result.data;
}

export function formToObject(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string") out[key] = value;
  }
  return out;
}
