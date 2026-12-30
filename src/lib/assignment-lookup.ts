import "server-only";
import { and, eq, gte, isNull, lte, or } from "drizzle-orm";
import { assignedProjectOn } from "@/lib/weekly-sheet";
import type { Db, Tx } from "@/lib/db";
import { groupMembers, groupSchedules, projectAssignments } from "@/lib/db/schema";
import { activeGroupOn } from "@/lib/schedule-resolution";

export async function resolveWorkerProject(
  client: Db | Tx,
  workerId: string,
  day: string,
): Promise<string | null> {
  const memberships = await client
    .select({
      groupId: groupMembers.groupId,
      workerId: groupMembers.workerId,
      startDate: groupMembers.startDate,
      endDate: groupMembers.endDate,
    })
    .from(groupMembers)
    .where(eq(groupMembers.workerId, workerId));

  const membership = activeGroupOn(memberships, workerId, day);
  if (membership) {
    const [scheduled] = await client
      .select({ projectId: groupSchedules.projectId })
      .from(groupSchedules)
      .where(and(eq(groupSchedules.groupId, membership.groupId), eq(groupSchedules.workDate, day)))
      .limit(1);
    return scheduled?.projectId ?? null;
  }

  const assignments = await client
    .select({
      projectId: projectAssignments.projectId,
      startDate: projectAssignments.startDate,
      endDate: projectAssignments.endDate,
    })
    .from(projectAssignments)
    .where(
      and(
        eq(projectAssignments.workerId, workerId),
        isNull(projectAssignments.deletedAt),
        lte(projectAssignments.startDate, day),
        or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, day)),
      ),
    );

  return assignedProjectOn(assignments, day);
}
