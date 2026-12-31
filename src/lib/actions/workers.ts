"use server";

import { and, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { hashSecret } from "@/lib/auth/crypto";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAssignments, projects, sessions, users, workers } from "@/lib/db/schema";
import { todayManila } from "@/lib/format";
import {
  workerCreateSchema,
  workerDeleteSchema,
  workerPinSchema,
  workerStatusSchema,
  workerUpdateSchema,
} from "@/lib/validation";

function projectIdsFrom(formData: FormData): string[] {
  return formData.getAll("projectIds").filter((value): value is string => typeof value === "string");
}

export async function createWorker(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerCreateSchema, {
      ...formToObject(formData),
      projectIds: projectIdsFrom(formData),
    });
    const pinHash = await hashSecret(input.pin);
    let assignedProjectIds: string[] = [];

    await db.transaction(async (tx) => {
      const selectedProjects =
        input.projectIds.length > 0
          ? await tx
              .select({ id: projects.id })
              .from(projects)
              .where(and(inArray(projects.id, input.projectIds), eq(projects.status, "active"), isNull(projects.deletedAt)))
          : [];
      if (selectedProjects.length !== input.projectIds.length) {
        throw new ActionError("One of the selected projects is not active.");
      }
      assignedProjectIds = selectedProjects.map((project) => project.id);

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
        photo: input.photo,
        dateHired: input.dateHired,
      });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "worker.create",
        entityType: "worker",
        entityId: user.id,
        detail: {
          workerCode: input.workerCode,
          fullName: input.fullName,
          phone: input.phone,
          baseRate: input.baseRate.toFixed(2),
          hasPhoto: Boolean(input.photo),
          projectIds: assignedProjectIds,
        },
      });

      const startDate = todayManila();
      for (const project of selectedProjects) {
        const [assignment] = await tx
          .insert(projectAssignments)
          .values({
            projectId: project.id,
            workerId: user.id,
            dailyRate: input.baseRate.toFixed(2),
            startDate,
            createdBy: actor.id,
          })
          .returning({ id: projectAssignments.id });
        await appendAudit(tx, {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: "assignment.create",
          entityType: "project_assignment",
          entityId: assignment.id,
          detail: {
            projectId: project.id,
            workerId: user.id,
            dailyRate: input.baseRate.toFixed(2),
            startDate,
            source: "worker.create",
          },
        });
      }
    });

    revalidatePath("/app/workers");
    revalidatePath("/app");
    if (assignedProjectIds.length > 0) {
      revalidatePath("/app/projects");
      revalidatePath("/app/payroll/weekly");
      for (const projectId of assignedProjectIds) revalidatePath(`/app/projects/${projectId}`);
    }
    return { ok: true, message: `Crew member ${input.fullName} added.` };
  });
}

export async function updateWorker(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("workers.write");
    const input = parseInput(workerUpdateSchema, {
      ...formToObject(formData),
      projectIds: projectIdsFrom(formData),
    });
    const touchedProjectIds: string[] = [];

    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({
          fullName: users.fullName,
          phone: users.phone,
          workerCode: workers.workerCode,
          baseRate: workers.baseRate,
          trade: workers.trade,
          photo: workers.photo,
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

      const selectedProjects =
        input.projectIds.length > 0
          ? await tx
              .select({ id: projects.id })
              .from(projects)
              .where(and(inArray(projects.id, input.projectIds), eq(projects.status, "active"), isNull(projects.deletedAt)))
          : [];
      if (selectedProjects.length !== input.projectIds.length) {
        throw new ActionError("One of the selected projects is not active.");
      }

      const openAssignments = await tx
        .select({
          id: projectAssignments.id,
          projectId: projectAssignments.projectId,
          startDate: projectAssignments.startDate,
          projectStatus: projects.status,
          projectDeletedAt: projects.deletedAt,
        })
        .from(projectAssignments)
        .innerJoin(projects, eq(projects.id, projectAssignments.projectId))
        .where(
          and(
            eq(projectAssignments.workerId, input.workerId),
            isNull(projectAssignments.endDate),
            isNull(projectAssignments.deletedAt),
          ),
        );
      const desired = new Set(selectedProjects.map((project) => project.id));
      const openActive = openAssignments.filter((a) => a.projectStatus === "active" && a.projectDeletedAt === null);
      const openActiveIds = new Set(openActive.map((a) => a.projectId));
      const toEnd = openActive.filter((a) => !desired.has(a.projectId));
      const toStart = selectedProjects.filter((project) => !openActiveIds.has(project.id));

      const next = {
        fullName: input.fullName,
        phone: input.phone,
        workerCode: input.workerCode,
        baseRate: input.baseRate.toFixed(2),
        trade: input.trade ?? "",
        photo: input.photo,
        dateHired: input.dateHired,
        address: input.address,
        emergencyContactName: input.emergencyContactName,
        emergencyContactPhone: input.emergencyContactPhone,
      };
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (key === "photo") {
          if (current.photo !== next.photo) {
            changes.photo = { from: current.photo ? "set" : null, to: next.photo ? "set" : null };
          }
          continue;
        }
        if (current[key] !== next[key]) changes[key] = { from: current[key], to: next[key] };
      }
      if (Object.keys(changes).length === 0 && toEnd.length === 0 && toStart.length === 0) {
        return;
      }

      if (Object.keys(changes).length > 0) {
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
            photo: next.photo,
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
      }

      const today = todayManila();
      for (const assignment of toEnd) {
        const endDate = assignment.startDate > today ? assignment.startDate : today;
        await tx
          .update(projectAssignments)
          .set({ endDate, updatedAt: new Date() })
          .where(eq(projectAssignments.id, assignment.id));
        await appendAudit(tx, {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: "assignment.end",
          entityType: "project_assignment",
          entityId: assignment.id,
          detail: {
            projectId: assignment.projectId,
            workerId: input.workerId,
            startDate: assignment.startDate,
            endDate,
            source: "worker.update",
          },
        });
        touchedProjectIds.push(assignment.projectId);
      }

      for (const project of toStart) {
        const [assignment] = await tx
          .insert(projectAssignments)
          .values({
            projectId: project.id,
            workerId: input.workerId,
            dailyRate: input.baseRate.toFixed(2),
            startDate: today,
            createdBy: actor.id,
          })
          .returning({ id: projectAssignments.id });
        await appendAudit(tx, {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: "assignment.create",
          entityType: "project_assignment",
          entityId: assignment.id,
          detail: {
            projectId: project.id,
            workerId: input.workerId,
            dailyRate: input.baseRate.toFixed(2),
            startDate: today,
            source: "worker.update",
          },
        });
        touchedProjectIds.push(project.id);
      }
    });

    revalidatePath("/app/workers");
    revalidatePath(`/app/workers/${input.workerId}`);
    if (touchedProjectIds.length > 0) {
      revalidatePath("/app/projects");
      revalidatePath("/app/payroll/weekly");
      revalidatePath("/app");
      for (const projectId of touchedProjectIds) revalidatePath(`/app/projects/${projectId}`);
    }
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
    return { ok: true, message: "PIN reset. Use it at the kiosk and on the attendance and payslips page." };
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
