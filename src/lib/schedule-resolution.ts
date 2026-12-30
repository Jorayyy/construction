import { assignedProjectOn, type WeeklyAssignmentSpan } from "./weekly-sheet";

export type GroupMembershipSpan = {
  groupId: string;
  workerId: string;
  startDate: string;
  endDate: string | null;
};

export type GroupScheduleDay = {
  groupId: string;
  workDate: string;
  projectId: string;
};

export function activeGroupOn(
  memberships: GroupMembershipSpan[],
  workerId: string,
  day: string,
): GroupMembershipSpan | null {
  let best: GroupMembershipSpan | null = null;
  for (const membership of memberships) {
    if (membership.workerId !== workerId) continue;
    if (membership.startDate > day) continue;
    if (membership.endDate && membership.endDate < day) continue;
    if (!best || membership.startDate > best.startDate) best = membership;
  }
  return best;
}

export function resolvedProjectOn(input: {
  workerId: string;
  day: string;
  memberships: GroupMembershipSpan[];
  schedules: GroupScheduleDay[];
  assignments: WeeklyAssignmentSpan[];
}): string | null {
  const membership = activeGroupOn(input.memberships, input.workerId, input.day);
  if (membership) {
    const scheduled = input.schedules.find(
      (row) => row.groupId === membership.groupId && row.workDate === input.day,
    );
    return scheduled?.projectId ?? null;
  }
  return assignedProjectOn(input.assignments, input.day);
}
