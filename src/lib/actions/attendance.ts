"use server";

import { and, eq, isNull } from "drizzle-orm";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { randomUUID } from "node:crypto";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { resolveWorkerProject } from "@/lib/assignment-lookup";
import { appendAudit } from "@/lib/audit";
import { newSessionToken, sha256Hex } from "@/lib/auth/crypto";
import { ActionError, authorize } from "@/lib/auth/session";
import { manilaDateTime } from "@/lib/attendance";
import { db } from "@/lib/db";
import {
  attendancePunches,
  attendanceReviews,
  devices,
  kioskAssignments,
  projects,
  users,
  workers,
} from "@/lib/db/schema";
import { todayManila } from "@/lib/format";
import {
  attendanceReviewSchema,
  deviceAssignSchema,
  deviceRegisterSchema,
  deviceRevokeSchema,
  deviceUnassignSchema,
  manualPunchSchema,
} from "@/lib/validation";

function revalidateAttendance(projectId?: string) {
  revalidatePath("/app/attendance");
  revalidatePath("/app/payroll/weekly");
  revalidatePath("/app");
  if (projectId) revalidatePath(`/app/projects/${projectId}`);
}

function revalidateKiosks(projectIds: string[] = []) {
  revalidatePath("/app/kiosks");
  revalidatePath("/app");
  for (const projectId of new Set(projectIds)) revalidatePath(`/app/projects/${projectId}`);
}

export async function registerDevice(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("devices.manage");
    const input = parseInput(deviceRegisterSchema, formToObject(formData));

    const token = newSessionToken();
    await db.transaction(async (tx) => {
      const [device] = await tx
        .insert(devices)
        .values({
          label: input.label,
          tokenHash: sha256Hex(token),
          createdBy: actor.id,
        })
        .returning({ id: devices.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "device.register",
        entityType: "device",
        entityId: device.id,
        detail: { label: input.label },
      });
    });

    revalidateKiosks();
    const h = await headers();
    const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    return {
      ok: true,
      message: "Kiosk link ready. Copy it now; it is shown only once.",
      link: `${proto}://${host}/kiosk?d=${token}`,
    };
  });
}

export async function assignDevice(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("devices.manage");
    const input = parseInput(deviceAssignSchema, formToObject(formData));
    const workDate = todayManila();

    const project = await db.transaction(async (tx) => {
      const [device] = await tx
        .select({ id: devices.id, label: devices.label })
        .from(devices)
        .where(and(eq(devices.id, input.deviceId), eq(devices.isActive, true)))
        .limit(1);
      if (!device) throw new ActionError("Kiosk device not found or already revoked.");

      const [projectRow] = await tx
        .select({ id: projects.id, code: projects.code, name: projects.name })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt), eq(projects.status, "active")))
        .limit(1);
      if (!projectRow) throw new ActionError("Pick an active project.");

      const [existing] = await tx
        .select({ id: kioskAssignments.id })
        .from(kioskAssignments)
        .where(
          and(
            eq(kioskAssignments.deviceId, device.id),
            eq(kioskAssignments.workDate, workDate),
            isNull(kioskAssignments.unassignedAt),
          ),
        )
        .limit(1);
      if (existing) throw new ActionError("This kiosk is already assigned today. Unassign it first.");

      await tx.insert(kioskAssignments).values({
        deviceId: device.id,
        projectId: projectRow.id,
        workDate,
        assignedBy: actor.id,
      });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "device.assign",
        entityType: "device",
        entityId: device.id,
        detail: {
          label: device.label,
          projectId: projectRow.id,
          projectCode: projectRow.code,
          projectName: projectRow.name,
          workDate,
        },
      });
      return projectRow;
    });

    revalidateKiosks([project.id]);
    return { ok: true, message: `Kiosk assigned to ${project.name} for today.` };
  });
}

export async function unassignDevice(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("devices.manage");
    const input = parseInput(deviceUnassignSchema, formToObject(formData));
    const workDate = todayManila();

    const projectIds = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          id: kioskAssignments.id,
          deviceId: kioskAssignments.deviceId,
          projectId: kioskAssignments.projectId,
          workDate: kioskAssignments.workDate,
          unassignedAt: kioskAssignments.unassignedAt,
          deviceLabel: devices.label,
          projectCode: projects.code,
          projectName: projects.name,
        })
        .from(kioskAssignments)
        .innerJoin(devices, eq(devices.id, kioskAssignments.deviceId))
        .innerJoin(projects, eq(projects.id, kioskAssignments.projectId))
        .where(eq(kioskAssignments.id, input.assignmentId))
        .limit(1);
      if (!current) throw new ActionError("Kiosk assignment not found.");
      if (current.unassignedAt) throw new ActionError("This kiosk is already unassigned.");
      if (current.workDate !== workDate) {
        throw new ActionError("Only today's kiosk assignments can be unassigned.");
      }

      await tx
        .update(kioskAssignments)
        .set({ unassignedAt: new Date(), unassignedBy: actor.id })
        .where(eq(kioskAssignments.id, current.id));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "device.unassign",
        entityType: "device",
        entityId: current.deviceId,
        detail: {
          label: current.deviceLabel,
          projectId: current.projectId,
          projectCode: current.projectCode,
          projectName: current.projectName,
          workDate: current.workDate,
        },
      });
      return [current.projectId];
    });

    revalidateKiosks(projectIds);
    return { ok: true, message: "Kiosk unassigned." };
  });
}

export async function revokeDevice(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("devices.manage");
    const input = parseInput(deviceRevokeSchema, formToObject(formData));

    const projectIds = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: devices.id, label: devices.label, isActive: devices.isActive })
        .from(devices)
        .where(eq(devices.id, input.deviceId))
        .limit(1);
      if (!current) throw new ActionError("Device not found.");
      if (!current.isActive) return [] as string[];

      const activeAssignments = await tx
        .select({ projectId: kioskAssignments.projectId })
        .from(kioskAssignments)
        .where(and(eq(kioskAssignments.deviceId, current.id), isNull(kioskAssignments.unassignedAt)));
      const now = new Date();
      await tx
        .update(devices)
        .set({ isActive: false, revokedAt: now })
        .where(eq(devices.id, current.id));
      if (activeAssignments.length > 0) {
        await tx
          .update(kioskAssignments)
          .set({ unassignedAt: now, unassignedBy: actor.id })
          .where(and(eq(kioskAssignments.deviceId, current.id), isNull(kioskAssignments.unassignedAt)));
      }
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "device.revoke",
        entityType: "device",
        entityId: current.id,
        detail: {
          label: current.label,
          projectIds: [...new Set(activeAssignments.map((a) => a.projectId))],
        },
      });
      return activeAssignments.map((a) => a.projectId);
    });

    revalidateKiosks(projectIds);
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
      if (!worker) throw new ActionError("Crew member not found.");

      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");

      const assignedProjectId = await resolveWorkerProject(tx, input.workerId, input.date);
      if (assignedProjectId !== input.projectId) {
        throw new ActionError("That crew member was not assigned to this project on that date.");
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
      if (!worker) throw new ActionError("Crew member not found.");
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
