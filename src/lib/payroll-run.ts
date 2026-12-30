import "server-only";
import { and, asc, eq, gte, isNull, lt, lte, or } from "drizzle-orm";
import { manilaDateKey, manilaDayRange, round2, summarizeDay, type PunchLike } from "@/lib/attendance";
import type { Tx } from "@/lib/db";
import {
  attendancePunches,
  attendanceReviews,
  groupMembers,
  groupSchedules,
  payComponents,
  payrollItems,
  projectAssignments,
  projects,
  users,
  workers,
} from "@/lib/db/schema";
import { computePayroll } from "@/lib/payroll";
import { resolvedProjectOn } from "@/lib/schedule-resolution";

export async function buildPayrollItems(
  tx: Tx,
  input: { runId: string; projectId: string; periodStart: string; periodEnd: string },
): Promise<number> {
  const [project] = await tx
    .select({ onsitePremium: projects.onsitePremium })
    .from(projects)
    .where(eq(projects.id, input.projectId))
    .limit(1);
  if (!project) return 0;

  const workerRows = await tx
    .select({
      id: users.id,
      fullName: users.fullName,
      workerCode: workers.workerCode,
      baseRate: workers.baseRate,
    })
    .from(workers)
    .innerJoin(users, eq(users.id, workers.userId))
    .where(isNull(workers.deletedAt));
  const workerById = new Map(workerRows.map((w) => [w.id, w]));

  const assignmentRows = await tx
    .select({
      projectId: projectAssignments.projectId,
      workerId: projectAssignments.workerId,
      dailyRate: projectAssignments.dailyRate,
      startDate: projectAssignments.startDate,
      endDate: projectAssignments.endDate,
    })
    .from(projectAssignments)
    .where(
      and(
        lte(projectAssignments.startDate, input.periodEnd),
        or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, input.periodStart)),
        isNull(projectAssignments.deletedAt),
      ),
    )
    .orderBy(asc(projectAssignments.startDate));

  const membershipRows = await tx
    .select({
      groupId: groupMembers.groupId,
      workerId: groupMembers.workerId,
      startDate: groupMembers.startDate,
      endDate: groupMembers.endDate,
    })
    .from(groupMembers)
    .where(
      and(
        lte(groupMembers.startDate, input.periodEnd),
        or(isNull(groupMembers.endDate), gte(groupMembers.endDate, input.periodStart)),
      ),
    );

  const scheduleRows = await tx
    .select({
      groupId: groupSchedules.groupId,
      workDate: groupSchedules.workDate,
      projectId: groupSchedules.projectId,
    })
    .from(groupSchedules)
    .where(and(gte(groupSchedules.workDate, input.periodStart), lte(groupSchedules.workDate, input.periodEnd)));

  const assignmentsByWorker = new Map<string, typeof assignmentRows>();
  for (const row of assignmentRows) {
    const list = assignmentsByWorker.get(row.workerId) ?? [];
    list.push(row);
    assignmentsByWorker.set(row.workerId, list);
  }

  const roster = new Map<
    string,
    { workerId: string; dailyRate: string; fullName: string; workerCode: string }
  >();
  for (const row of assignmentRows) {
    if (row.projectId !== input.projectId) continue;
    const worker = workerById.get(row.workerId);
    if (!worker) continue;
    roster.set(row.workerId, {
      workerId: row.workerId,
      dailyRate: row.dailyRate,
      fullName: worker.fullName,
      workerCode: worker.workerCode,
    });
  }
  for (const row of scheduleRows) {
    if (row.projectId !== input.projectId) continue;
    for (const membership of membershipRows) {
      if (membership.groupId !== row.groupId) continue;
      if (membership.startDate > row.workDate) continue;
      if (membership.endDate && membership.endDate < row.workDate) continue;
      if (roster.has(membership.workerId)) continue;
      const worker = workerById.get(membership.workerId);
      if (!worker) continue;
      roster.set(membership.workerId, {
        workerId: membership.workerId,
        dailyRate: round2(Number(worker.baseRate) + Number(project.onsitePremium)).toFixed(2),
        fullName: worker.fullName,
        workerCode: worker.workerCode,
      });
    }
  }

  const components = await tx
    .select({
      name: payComponents.name,
      kind: payComponents.kind,
      calcMethod: payComponents.calcMethod,
      amount: payComponents.amount,
    })
    .from(payComponents)
    .where(and(eq(payComponents.projectId, input.projectId), eq(payComponents.isActive, true)))
    .orderBy(asc(payComponents.name));

  const { start } = manilaDayRange(input.periodStart);
  const { end } = manilaDayRange(input.periodEnd);
  const punches = await tx
    .select({
      workerId: attendancePunches.workerId,
      kind: attendancePunches.kind,
      punchedAt: attendancePunches.punchedAt,
      withinGeofence: attendancePunches.withinGeofence,
      source: attendancePunches.source,
    })
    .from(attendancePunches)
    .where(
      and(
        eq(attendancePunches.projectId, input.projectId),
        gte(attendancePunches.punchedAt, start),
        lt(attendancePunches.punchedAt, end),
      ),
    );

  const reviews = await tx
    .select({
      workerId: attendanceReviews.workerId,
      workDate: attendanceReviews.workDate,
      status: attendanceReviews.status,
    })
    .from(attendanceReviews)
    .where(
      and(
        eq(attendanceReviews.projectId, input.projectId),
        gte(attendanceReviews.workDate, input.periodStart),
        lte(attendanceReviews.workDate, input.periodEnd),
      ),
    )
    .orderBy(asc(attendanceReviews.createdAt), asc(attendanceReviews.id));

  const latestReview = new Map<string, "approved" | "flagged">();
  for (const review of reviews) {
    latestReview.set(`${review.workerId}:${review.workDate}`, review.status);
  }

  const byWorkerDay = new Map<string, Map<string, PunchLike[]>>();
  for (const punch of punches) {
    const day = manilaDateKey(punch.punchedAt);
    let days = byWorkerDay.get(punch.workerId);
    if (!days) {
      days = new Map();
      byWorkerDay.set(punch.workerId, days);
    }
    const list = days.get(day) ?? [];
    list.push(punch);
    days.set(day, list);
  }

  let itemCount = 0;
  for (const entry of roster.values()) {
    const days = byWorkerDay.get(entry.workerId) ?? new Map<string, PunchLike[]>();
    const assignments = assignmentsByWorker.get(entry.workerId) ?? [];
    let daysWorked = 0;
    let hoursWorked = 0;
    for (const [day, list] of days) {
      if (latestReview.get(`${entry.workerId}:${day}`) !== "approved") continue;
      const resolved = resolvedProjectOn({
        workerId: entry.workerId,
        day,
        memberships: membershipRows,
        schedules: scheduleRows,
        assignments,
      });
      if (resolved !== input.projectId) continue;
      const summary = summarizeDay(day, list);
      if (summary && summary.firstIn && summary.lastOut && summary.hours > 0) {
        daysWorked += 1;
        hoursWorked += summary.hours;
      }
    }
    hoursWorked = round2(hoursWorked);
    if (daysWorked === 0) continue;

    const computation = computePayroll({
      dailyRate: Number(entry.dailyRate),
      daysWorked,
      hoursWorked,
      components,
    });

    await tx.insert(payrollItems).values({
      runId: input.runId,
      workerId: entry.workerId,
      workerName: entry.fullName,
      workerCode: entry.workerCode,
      dailyRate: entry.dailyRate,
      daysWorked: daysWorked.toFixed(2),
      hoursWorked: hoursWorked.toFixed(2),
      basicPay: computation.basicPay.toFixed(2),
      lines: computation.lines,
      grossPay: computation.grossPay.toFixed(2),
      totalDeductions: computation.totalDeductions.toFixed(2),
      netPay: computation.netPay.toFixed(2),
    });
    itemCount += 1;
  }

  return itemCount;
}
