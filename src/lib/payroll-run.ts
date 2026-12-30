import "server-only";
import { and, asc, eq, gte, isNull, lt, lte, or } from "drizzle-orm";
import { manilaDateKey, manilaDayRange, round2, summarizeDay, type PunchLike } from "@/lib/attendance";
import type { Tx } from "@/lib/db";
import { attendancePunches, attendanceReviews, payComponents, payrollItems, projectAssignments, users, workers } from "@/lib/db/schema";
import { computePayroll } from "@/lib/payroll";

export async function buildPayrollItems(
  tx: Tx,
  input: { runId: string; projectId: string; periodStart: string; periodEnd: string },
): Promise<number> {
  const assignments = await tx
    .select({
      workerId: projectAssignments.workerId,
      dailyRate: projectAssignments.dailyRate,
      startDate: projectAssignments.startDate,
      fullName: users.fullName,
      workerCode: workers.workerCode,
    })
    .from(projectAssignments)
    .innerJoin(users, eq(users.id, projectAssignments.workerId))
    .innerJoin(workers, eq(workers.userId, projectAssignments.workerId))
    .where(
      and(
        eq(projectAssignments.projectId, input.projectId),
        lte(projectAssignments.startDate, input.periodEnd),
        or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, input.periodStart)),
        isNull(projectAssignments.deletedAt),
        isNull(workers.deletedAt),
      ),
    )
    .orderBy(asc(projectAssignments.startDate));

  const byWorker = new Map<string, (typeof assignments)[number]>();
  for (const row of assignments) byWorker.set(row.workerId, row);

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

  for (const assignment of byWorker.values()) {
    const days = byWorkerDay.get(assignment.workerId) ?? new Map<string, PunchLike[]>();
    let daysWorked = 0;
    let hoursWorked = 0;
    for (const [day, list] of days) {
      if (latestReview.get(`${assignment.workerId}:${day}`) !== "approved") continue;
      const summary = summarizeDay(day, list);
      if (summary && summary.firstIn && summary.lastOut && summary.hours > 0) {
        daysWorked += 1;
        hoursWorked += summary.hours;
      }
    }
    hoursWorked = round2(hoursWorked);

    const computation = computePayroll({
      dailyRate: Number(assignment.dailyRate),
      daysWorked,
      hoursWorked,
      components,
    });

    await tx.insert(payrollItems).values({
      runId: input.runId,
      workerId: assignment.workerId,
      workerName: assignment.fullName,
      workerCode: assignment.workerCode,
      dailyRate: assignment.dailyRate,
      daysWorked: daysWorked.toFixed(2),
      hoursWorked: hoursWorked.toFixed(2),
      basicPay: computation.basicPay.toFixed(2),
      lines: computation.lines,
      grossPay: computation.grossPay.toFixed(2),
      totalDeductions: computation.totalDeductions.toFixed(2),
      netPay: computation.netPay.toFixed(2),
    });
  }

  return byWorker.size;
}
