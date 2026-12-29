"use server";

import { and, count, eq, inArray, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import {
  attendancePunches,
  attendanceReviews,
  devices,
  payComponents,
  payrollRuns,
  projectAssignments,
  projects,
  users,
  workers,
} from "@/lib/db/schema";
import {
  assignmentCreateSchema,
  assignmentDeleteSchema,
  assignmentEndSchema,
  payComponentCreateSchema,
  payComponentToggleSchema,
  projectCreateSchema,
  projectDeleteSchema,
  projectStatusSchema,
  projectUpdateSchema,
} from "@/lib/validation";

function revalidateProject(projectId: string) {
  revalidatePath("/app/projects");
  revalidatePath(`/app/projects/${projectId}`);
  revalidatePath("/app");
}

export async function createProject(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("projects.write");
    const input = parseInput(projectCreateSchema, formToObject(formData));

    const projectId = await db.transaction(async (tx) => {
      const [project] = await tx
        .insert(projects)
        .values({
          code: input.code,
          name: input.name,
          client: input.client,
          locationText: input.locationText,
          latitude: input.latitude,
          longitude: input.longitude,
          geofenceRadiusM: input.geofenceRadiusM,
          onsitePremium: input.onsitePremium.toFixed(2),
          createdBy: actor.id,
        })
        .returning({ id: projects.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "project.create",
        entityType: "project",
        entityId: project.id,
        detail: {
          code: input.code,
          name: input.name,
          latitude: input.latitude,
          longitude: input.longitude,
          geofenceRadiusM: input.geofenceRadiusM,
          onsitePremium: input.onsitePremium.toFixed(2),
        },
      });
      return project.id;
    });

    revalidateProject(projectId);
    return { ok: true, message: `Project ${input.code} created.` };
  });
}

export async function updateProject(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("projects.write");
    const input = parseInput(projectUpdateSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!current) throw new ActionError("Project not found.");

      const next = {
        code: input.code,
        name: input.name,
        client: input.client,
        locationText: input.locationText,
        latitude: input.latitude,
        longitude: input.longitude,
        geofenceRadiusM: input.geofenceRadiusM,
        onsitePremium: input.onsitePremium.toFixed(2),
      };
      const changes: Record<string, { from: unknown; to: unknown }> = {};
      for (const key of Object.keys(next) as (keyof typeof next)[]) {
        if (current[key] !== next[key]) changes[key] = { from: current[key], to: next[key] };
      }
      if (Object.keys(changes).length === 0) return;

      await tx
        .update(projects)
        .set({ ...next, updatedAt: new Date() })
        .where(eq(projects.id, input.projectId));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: changes.latitude || changes.longitude || changes.geofenceRadiusM
          ? "project.geofence_update"
          : "project.update",
        entityType: "project",
        entityId: input.projectId,
        detail: { changes },
      });
    });

    revalidateProject(input.projectId);
    return { ok: true, message: "Project updated." };
  });
}

export async function setProjectStatus(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("projects.write");
    const input = parseInput(projectStatusSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: projects.id, status: projects.status })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!current) throw new ActionError("Project not found.");
      if (current.status === input.status) return;
      await tx
        .update(projects)
        .set({ status: input.status, updatedAt: new Date() })
        .where(eq(projects.id, input.projectId));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: input.status === "active" ? "project.activate" : "project.archive",
        entityType: "project",
        entityId: input.projectId,
        detail: { from: current.status, to: input.status },
      });
    });

    revalidateProject(input.projectId);
    return { ok: true, message: input.status === "active" ? "Project reactivated." : "Project archived." };
  });
}

export async function deleteProject(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("projects.write");
    const input = parseInput(projectDeleteSchema, formToObject(formData));
    let keptHistory = false;

    await db.transaction(async (tx) => {
      const [target] = await tx
        .select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!target) throw new ActionError("Project not found.");

      const deviceIds = (
        await tx.select({ id: devices.id }).from(devices).where(eq(devices.projectId, target.id))
      ).map((row) => row.id);
      const punchFilter = deviceIds.length
        ? or(eq(attendancePunches.projectId, target.id), inArray(attendancePunches.deviceId, deviceIds))
        : eq(attendancePunches.projectId, target.id);
      const references = [
        await tx.select({ id: attendancePunches.id }).from(attendancePunches).where(punchFilter).limit(1),
        await tx.select({ id: attendanceReviews.id }).from(attendanceReviews).where(eq(attendanceReviews.projectId, target.id)).limit(1),
        await tx.select({ id: payrollRuns.id }).from(payrollRuns).where(eq(payrollRuns.projectId, target.id)).limit(1),
      ];
      const hidden = references.some((rows) => rows.length > 0);

      if (hidden) {
        keptHistory = true;
        if (target.status !== "archived") {
          throw new ActionError("Archive this project first. Archived projects with history can then be deleted from the list while keeping their attendance and payroll records.");
        }
        await tx
          .update(projects)
          .set({ deletedAt: new Date(), updatedAt: new Date() })
          .where(eq(projects.id, target.id));
        await appendAudit(tx, {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: "project.delete",
          entityType: "project",
          entityId: target.id,
          detail: { code: target.code, name: target.name, mode: "hidden", historyKept: true },
        });
      } else {
        const [assignmentCount] = await tx
          .select({ value: count() })
          .from(projectAssignments)
          .where(eq(projectAssignments.projectId, target.id));
        await tx.delete(projectAssignments).where(eq(projectAssignments.projectId, target.id));
        await tx.delete(payComponents).where(eq(payComponents.projectId, target.id));
        await tx.delete(devices).where(eq(devices.projectId, target.id));
        await tx.delete(projects).where(eq(projects.id, target.id));
        await appendAudit(tx, {
          actorUserId: actor.id,
          actorRole: actor.role,
          action: "project.delete",
          entityType: "project",
          entityId: target.id,
          detail: { code: target.code, name: target.name, assignmentsDeleted: Number(assignmentCount?.value ?? 0) },
        });
      }
    });

    revalidatePath("/app/projects");
    revalidatePath("/app/attendance");
    revalidatePath("/app");
    return {
      ok: true,
      message: keptHistory ? "Project removed from the list. Past attendance and payroll records stay intact." : "Project deleted.",
    };
  });
}

export async function createAssignment(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(assignmentCreateSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id, status: projects.status })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");
      if (project.status !== "active") throw new ActionError("Archived projects cannot take new assignments.");

      const [worker] = await tx
        .select({ id: workers.userId, status: workers.status })
        .from(workers)
        .innerJoin(users, eq(users.id, workers.userId))
        .where(eq(workers.userId, input.workerId))
        .limit(1);
      if (!worker) throw new ActionError("Worker not found.");
      if (worker.status !== "active") throw new ActionError("Inactive workers cannot be assigned.");

      const [assignment] = await tx
        .insert(projectAssignments)
        .values({
          projectId: input.projectId,
          workerId: input.workerId,
          dailyRate: input.dailyRate.toFixed(2),
          startDate: input.startDate,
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
          projectId: input.projectId,
          workerId: input.workerId,
          dailyRate: input.dailyRate.toFixed(2),
          startDate: input.startDate,
        },
      });
    });

    revalidateProject(input.projectId);
    revalidatePath(`/app/workers/${input.workerId}`);
    return { ok: true, message: "Worker assigned to project." };
  });
}

export async function endAssignment(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(assignmentEndSchema, formToObject(formData));

    let projectId = "";
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(projectAssignments)
        .where(eq(projectAssignments.id, input.assignmentId))
        .limit(1);
      if (!current) throw new ActionError("Assignment not found.");
      if (current.endDate) throw new ActionError("This assignment is already ended.");
      if (input.endDate < current.startDate) {
        throw new ActionError("End date cannot be before the start date.");
      }
      projectId = current.projectId;
      await tx
        .update(projectAssignments)
        .set({ endDate: input.endDate, updatedAt: new Date() })
        .where(eq(projectAssignments.id, input.assignmentId));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "assignment.end",
        entityType: "project_assignment",
        entityId: input.assignmentId,
        detail: {
          projectId: current.projectId,
          workerId: current.workerId,
          startDate: current.startDate,
          endDate: input.endDate,
        },
      });
    });

    revalidateProject(projectId);
    revalidatePath("/app/workers");
    return { ok: true, message: "Assignment ended." };
  });
}

export async function deleteAssignment(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(assignmentDeleteSchema, formToObject(formData));

    let projectId = "";
    let workerId = "";
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select()
        .from(projectAssignments)
        .where(eq(projectAssignments.id, input.assignmentId))
        .limit(1)
        .for("update");
      if (!current) throw new ActionError("Assignment not found.");
      if (!current.endDate) throw new ActionError("End this assignment before deleting it.");
      projectId = current.projectId;
      workerId = current.workerId;

      await tx.delete(projectAssignments).where(eq(projectAssignments.id, current.id));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "assignment.delete",
        entityType: "project_assignment",
        entityId: current.id,
        detail: {
          projectId: current.projectId,
          workerId: current.workerId,
          dailyRate: current.dailyRate,
          startDate: current.startDate,
          endDate: current.endDate,
        },
      });
    });

    revalidateProject(projectId);
    revalidatePath(`/app/workers/${workerId}`);
    revalidatePath("/app/workers");
    return { ok: true, message: "Assignment deleted." };
  });
}

export async function createPayComponent(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("pay_components.write");
    const input = parseInput(payComponentCreateSchema, formToObject(formData));
    if (input.calcMethod === "percent_of_basic" && input.amount > 100) {
      throw new ActionError("Percent of basic pay cannot be more than 100.");
    }

    await db.transaction(async (tx) => {
      const [project] = await tx
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");
      const [component] = await tx
        .insert(payComponents)
        .values({
          projectId: input.projectId,
          name: input.name,
          kind: input.kind,
          calcMethod: input.calcMethod,
          amount: input.amount.toFixed(4),
          createdBy: actor.id,
        })
        .returning({ id: payComponents.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "pay_component.create",
        entityType: "pay_component",
        entityId: component.id,
        detail: {
          projectId: input.projectId,
          name: input.name,
          kind: input.kind,
          calcMethod: input.calcMethod,
          amount: input.amount.toFixed(4),
        },
      });
    });

    revalidateProject(input.projectId);
    return { ok: true, message: `Line item "${input.name}" added.` };
  });
}

export async function setPayComponentActive(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("pay_components.write");
    const input = parseInput(payComponentToggleSchema, formToObject(formData));

    let projectId = "";
    await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ id: payComponents.id, projectId: payComponents.projectId, name: payComponents.name, isActive: payComponents.isActive })
        .from(payComponents)
        .where(eq(payComponents.id, input.componentId))
        .limit(1);
      if (!current) throw new ActionError("Line item not found.");
      if (current.isActive === input.isActive) return;
      projectId = current.projectId;
      await tx
        .update(payComponents)
        .set({ isActive: input.isActive, updatedAt: new Date() })
        .where(eq(payComponents.id, input.componentId));
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: input.isActive ? "pay_component.activate" : "pay_component.deactivate",
        entityType: "pay_component",
        entityId: input.componentId,
        detail: { projectId: current.projectId, name: current.name, isActive: input.isActive },
      });
    });

    if (projectId) revalidateProject(projectId);
    return { ok: true, message: input.isActive ? "Line item reactivated." : "Line item deactivated." };
  });
}
