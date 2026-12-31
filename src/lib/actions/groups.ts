"use server";

import { and, eq, gte, isNull, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { ActionResult, formToObject, parseInput, runAction } from "@/lib/action";
import { appendAudit } from "@/lib/audit";
import { addDays } from "@/lib/attendance";
import { ActionError, authorize } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { groupMembers, groupSchedules, groups, projects, workers } from "@/lib/db/schema";
import {
  groupCreateSchema,
  groupDeleteSchema,
  groupScheduleClearSchema,
  groupScheduleSetSchema,
  workerGroupSetSchema,
} from "@/lib/validation";

function revalidateGroups() {
  revalidatePath("/app/workers");
  revalidatePath("/app/schedule");
  revalidatePath("/app/attendance");
  revalidatePath("/app/payroll/weekly");
  revalidatePath("/app");
}

export async function createGroup(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(groupCreateSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [group] = await tx
        .insert(groups)
        .values({ name: input.name, createdBy: actor.id })
        .returning({ id: groups.id });
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "group.create",
        entityType: "group",
        entityId: group.id,
        detail: { name: input.name },
      });
    });

    revalidateGroups();
    return { ok: true, message: `Crew ${input.name} created.` };
  });
}

export async function deleteGroup(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(groupDeleteSchema, formToObject(formData));

    let groupName = "";
    await db.transaction(async (tx) => {
      const [group] = await tx
        .select({ id: groups.id, name: groups.name })
        .from(groups)
        .where(eq(groups.id, input.groupId))
        .limit(1);
      if (!group) throw new ActionError("Crew not found.");
      groupName = group.name;

      const removedMembers = await tx
        .delete(groupMembers)
        .where(eq(groupMembers.groupId, group.id))
        .returning({ id: groupMembers.id });
      const removedSchedules = await tx
        .delete(groupSchedules)
        .where(eq(groupSchedules.groupId, group.id))
        .returning({ id: groupSchedules.id });
      await tx.delete(groups).where(eq(groups.id, group.id));

      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "group.delete",
        entityType: "group",
        entityId: group.id,
        detail: {
          name: group.name,
          membersRemoved: removedMembers.length,
          schedulesRemoved: removedSchedules.length,
        },
      });
    });

    revalidateGroups();
    return { ok: true, message: `Crew ${groupName} deleted.` };
  });
}

export async function setWorkerGroup(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(workerGroupSetSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [worker] = await tx
        .select({ id: workers.userId })
        .from(workers)
        .where(and(eq(workers.userId, input.workerId), isNull(workers.deletedAt)))
        .limit(1);
      if (!worker) throw new ActionError("Crew member not found.");

      if (input.groupId) {
        const [group] = await tx
          .select({ id: groups.id, name: groups.name })
          .from(groups)
          .where(eq(groups.id, input.groupId))
          .limit(1);
        if (!group) throw new ActionError("Crew not found.");
      }

      const overlapping = await tx
        .select({ id: groupMembers.id, startDate: groupMembers.startDate, endDate: groupMembers.endDate })
        .from(groupMembers)
        .where(
          and(
            eq(groupMembers.workerId, input.workerId),
            or(isNull(groupMembers.endDate), gte(groupMembers.endDate, input.effectiveDate)),
          ),
        );

      const previousEnd = addDays(input.effectiveDate, -1);
      for (const membership of overlapping) {
        if (membership.startDate >= input.effectiveDate) {
          await tx.delete(groupMembers).where(eq(groupMembers.id, membership.id));
        } else {
          await tx
            .update(groupMembers)
            .set({ endDate: previousEnd, updatedAt: new Date() })
            .where(eq(groupMembers.id, membership.id));
        }
      }

      if (input.groupId) {
        await tx.insert(groupMembers).values({
          groupId: input.groupId,
          workerId: input.workerId,
          startDate: input.effectiveDate,
          createdBy: actor.id,
        });
      }

      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: input.groupId ? "worker.group_set" : "worker.group_clear",
        entityType: "worker",
        entityId: input.workerId,
        detail: {
          groupId: input.groupId || null,
          effectiveDate: input.effectiveDate,
          endedMemberships: overlapping.length,
        },
      });
    });

    revalidateGroups();
    return { ok: true, message: input.groupId ? "Crew member crew updated." : "Crew member removed from crew." };
  });
}

export async function setGroupSchedule(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(groupScheduleSetSchema, formToObject(formData));

    const days = (() => {
      const end = input.endDate ?? input.startDate;
      const list: string[] = [];
      for (let day = input.startDate; day <= end; day = addDays(day, 1)) list.push(day);
      return list;
    })();

    await db.transaction(async (tx) => {
      const [group] = await tx
        .select({ id: groups.id, name: groups.name })
        .from(groups)
        .where(eq(groups.id, input.groupId))
        .limit(1);
      if (!group) throw new ActionError("Crew not found.");

      const [project] = await tx
        .select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status })
        .from(projects)
        .where(and(eq(projects.id, input.projectId), isNull(projects.deletedAt)))
        .limit(1);
      if (!project) throw new ActionError("Project not found.");
      if (project.status !== "active") throw new ActionError("Archived projects cannot be scheduled.");

      for (const day of days) {
        await tx
          .insert(groupSchedules)
          .values({
            groupId: input.groupId,
            projectId: input.projectId,
            workDate: day,
            createdBy: actor.id,
          })
          .onConflictDoUpdate({
            target: [groupSchedules.groupId, groupSchedules.workDate],
            set: { projectId: input.projectId, updatedAt: new Date() },
          });
      }

      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "group.schedule",
        entityType: "group",
        entityId: input.groupId,
        detail: {
          groupName: group.name,
          projectId: project.id,
          projectCode: project.code,
          startDate: input.startDate,
          endDate: input.endDate ?? input.startDate,
        },
      });
    });

    revalidateGroups();
    return {
      ok: true,
      message: `${days.length} day${days.length === 1 ? "" : "s"} scheduled.`,
    };
  });
}

export async function clearGroupSchedule(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await authorize("assignments.write");
    const input = parseInput(groupScheduleClearSchema, formToObject(formData));

    await db.transaction(async (tx) => {
      const [removed] = await tx
        .delete(groupSchedules)
        .where(and(eq(groupSchedules.groupId, input.groupId), eq(groupSchedules.workDate, input.workDate)))
        .returning({ id: groupSchedules.id });
      if (!removed) throw new ActionError("That crew is not scheduled on this day.");
      await appendAudit(tx, {
        actorUserId: actor.id,
        actorRole: actor.role,
        action: "group.schedule_clear",
        entityType: "group",
        entityId: input.groupId,
        detail: { workDate: input.workDate },
      });
    });

    revalidateGroups();
    return { ok: true, message: "Crew removed from that day." };
  });
}
