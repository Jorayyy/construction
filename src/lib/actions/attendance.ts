"use server";

import { and, eq, isNull, or, gte, lte } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { newSessionToken, sha256Hex } from "@/lib/auth/crypto";
import { ActionError, authorize } from "@/lib/auth/session";
import { manilaDateTime } from "@/lib/attendance";
import { db } from "@/lib/db";
import { attendancePunches, attendanceReviews, devices, projectAssignments, projects, users, workers } from "@/lib/db/schema";
import {
  attendanceReviewSchema,
  deviceCreateSchema,
  deviceRevokeSchema,
  manualPunchSchema,
} from "@/lib/validation";

function revalidateAttendance(projectId?: string) {
  revalidatePath("/app/attendance");
  revalidatePath("/app");
  if (projectId) revalidatePath(`/app/projects/${projectId}`);
}

export async function createDevice(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("devices.manage");
    const input = parseInput(deviceCreateSchema, formToObject(formData));

    const token = newSessionToken();
    await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");

      const [activeDevice] = await tx
        .select({ id: devices.id })
        .from(devices)
        .where(and(eq(devices.projectId, input.projectId), eq(devices.isActive, true)))
        .limit(1);
      if (activeDevice) {
        throw new ActionError("This project already has an active kiosk. Revoke it before pairing a new one.");
      }

      const [device] = await tx
        .insert(devices)
        .values({
          projectId: input.projectId,
          label: input.label,
          tokenHash: sha256Hex(token),
          createdBy: actor.id,
        })
        .returning({ id: devices.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "device.create",
        entityType: "device",
        entityId: device.id,
        detail: { projectId: input.projectId, label: input.label },
      });
    });

    revalidateAttendance(input.projectId);
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    return {
      ok: true,
      message: "Kiosk link ready. Copy it now — it is shown only once.",
      link: `${proto}://${host}/kiosk?d=${token}`,
    };
  });
}

export async function revokeDevice(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("devices.manage");
    const input = parseInput(deviceRevokeSchema, formToObject(formData));

    let projectId = "";
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: devices.id, projectId: devices.projectId, label: devices.label, isActive: devices.isActive })
        .from(devices)
        .where(eq(devices.id, input.deviceId))
        .limit(1);
      if (!current) throw new ActionError("Device not found.");
      if (!current.isActive) return;
      projectId = current.projectId;
      await tx
        .update(devices)
        .set({ isActive: false, revokedAt: new Date() })
        .where(eq(devices.id, current.id));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "device.revoke",
        entityType: "device",
        entityId: current.id,
        detail: { projectId: current.projectId, label: current.label },
      });
    });

    revalidateAttendance(projectId || undefined);
    return { ok: true, message: "Kiosk device revoked." };
  });
}

export async function createManualPunch(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("attendance.adjust");
    const input = parseInput(manualPunchSchema, formToObject(formData));

    const punchedAt = manilaDateTime(input.date, input.time);
    if (Number.isNaN(punchedAt.getTime())) throw new ActionError("Enter a valid work date and time.");
    if (punchedAt.getTime() > Date.now() + 5 * 60 * 1000) {
      throw new ActionError("A manual punch cannot be in the future.");
    }

    await db.transaction(async (tx) => {
      const [worker] = await tx
        .select({ id: workers.userId })
        .from(workers)
        .innerJoin(users, eq(users.id, workers.userId))
        .where(and(eq(workers.userId, input.workerId), isNull(workers.deletedAt)))
        .limit(1);
      if (!worker) throw new ActionError("Worker not found.");

      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");

      const [assignment] = await tx
        .select({ id: projectAssignments.id })
        .from(projectAssignments)
        .where(
          and(
            eq(projectAssignments.projectId, input.projectId),
            eq(projectAssignments.workerId, input.workerId),
            lte(projectAssignments.startDate, input.date),
            or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, input.date)),
            isNull(projectAssignments.deletedAt),
          ),
        )
        .limit(1);
      if (!assignment) {
        throw new ActionError("That worker was not assigned to this project on that date.");
      }

      const [punch] = await tx
        .insert(attendancePunches)
        .values({
          clientId: randomUUID(),
          workerId: input.workerId,
          projectId: input.projectId,
          kind: input.kind,
          source: "manual",
          punchedAt,
          note: input.note,
          createdBy: actor.id,
        })
        .returning({ id: attendancePunches.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "attendance.manual_punch",
        entityType: "attendance_punch",
        entityId: punch.id,
        detail: {
          workerId: input.workerId,
          projectId: input.projectId,
          kind: input.kind,
          punchedAt: punchedAt.toISOString(),
          note: input.note,
        },
      });
    });

    revalidateAttendance(input.projectId);
    revalidatePath(`/app/workers/${input.workerId}`);
    return { ok: true, message: "Manual punch recorded with your name and reason." };
  });
}

export async function reviewAttendanceDay(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("attendance.adjust");
    const input = parseInput(attendanceReviewSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [worker] = await tx.select({ id: workers.userId }).from(workers).where(eq(workers.userId, input.workerId)).limit(1);
      if (!worker) throw new ActionError("Worker not found.");
      const [project] = await tx.select({ id: projects.id }).from(projects).where(eq(projects.id, input.projectId)).limit(1);
      if (!project) throw new ActionError("Project not found.");

      const [review] = await tx
        .insert(attendanceReviews)
        .values({
          workerId: input.workerId,
          projectId: input.projectId,
          workDate: input.workDate,
          status: input.status,
          note: input.note,
          reviewedBy: actor.id,
        })
        .returning({ id: attendanceReviews.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: input.status === "flagged" ? "attendance.flag" : "attendance.approve",
        entityType: "attendance_review",
        entityId: review.id,
        detail: {
          workerId: input.workerId,
          projectId: input.projectId,
          workDate: input.workDate,
          note: input.note,
        },
      });
    });

    revalidateAttendance(input.projectId);
    return {
      ok: true,
      message: input.status === "flagged" ? "Day flagged for follow-up." : "Day approved.",
    };
  });
}
