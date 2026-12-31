import "server-only";
import { and, asc, eq, gte, isNull, lte, lt, or } from "drizzle-orm";
import { addDays, manilaDateKey, manilaDayRange, round2, summarizeDay, type PunchLike } from "@/lib/attendance";
import { db } from "@/lib/db";
import {
  attendancePunches,
  attendanceReviews,
  groupMembers,
  groupSchedules,
  payComponents,
  projectAssignments,
  projects,
  users,
  weeklySheetEntries,
  workers,
} from "@/lib/db/schema";
import type { PayComponentLike } from "@/lib/payroll";
import { resolvedProjectOn } from "@/lib/schedule-resolution";
import { computeScheduleDay, scheduleLabel, type WorkSchedule } from "@/lib/schedule";
import {
  computeWeeklySheetRow,
  computeWeeklySheetTotals,
  weekEndOf,
  weekStartOf,
  type WeeklyDtrDay,
  type WeeklySheetProjectColumn,
  type WeeklySheetRow,
  type WeeklySheetTotals,
} from "@/lib/weekly-sheet";

export type WeeklySheetData = {
  weekStart: string;
  weekEnd: string;
  columns: WeeklySheetProjectColumn[];
  rows: WeeklySheetRow[];
  totals: WeeklySheetTotals;
};

export async function loadWeeklySheet(rawWeekStart: string): Promise<WeeklySheetData> {
  const weekStart = weekStartOf(rawWeekStart);
  const weekEnd = weekEndOf(weekStart);
  const { start } = manilaDayRange(weekStart);
  const { end } = manilaDayRange(addDays(weekStart, 7));

  const [
    punches,
    reviews,
    workerRows,
    projectRows,
    componentRows,
    entryRows,
    assignmentRows,
    membershipRows,
    scheduleRows,
  ] = await Promise.all([
    db
      .select({
        workerId: attendancePunches.workerId,
        projectId: attendancePunches.projectId,
        kind: attendancePunches.kind,
        punchedAt: attendancePunches.punchedAt,
        withinGeofence: attendancePunches.withinGeofence,
        source: attendancePunches.source,
      })
      .from(attendancePunches)
      .where(and(gte(attendancePunches.punchedAt, start), lt(attendancePunches.punchedAt, end))),
    db
      .select({
        workerId: attendanceReviews.workerId,
        projectId: attendanceReviews.projectId,
        workDate: attendanceReviews.workDate,
        status: attendanceReviews.status,
      })
      .from(attendanceReviews)
      .where(and(gte(attendanceReviews.workDate, weekStart), lte(attendanceReviews.workDate, weekEnd)))
      .orderBy(asc(attendanceReviews.createdAt), asc(attendanceReviews.id)),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        workerCode: workers.workerCode,
        baseRate: workers.baseRate,
      })
      .from(workers)
      .innerJoin(users, eq(users.id, workers.userId))
      .where(isNull(workers.deletedAt)),
    db
      .select({
        id: projects.id,
        code: projects.code,
        name: projects.name,
        onsitePremium: projects.onsitePremium,
        shiftStart: projects.shiftStart,
        shiftEnd: projects.shiftEnd,
        breakStart: projects.breakStart,
        breakEnd: projects.breakEnd,
      })
      .from(projects)
      .where(isNull(projects.deletedAt)),
    db
      .select({
        projectId: payComponents.projectId,
        name: payComponents.name,
        kind: payComponents.kind,
        calcMethod: payComponents.calcMethod,
        amount: payComponents.amount,
      })
      .from(payComponents)
      .where(eq(payComponents.isActive, true))
      .orderBy(asc(payComponents.name)),
    db.select().from(weeklySheetEntries).where(eq(weeklySheetEntries.weekStart, weekStart)),
    db
      .select({
        projectId: projectAssignments.projectId,
        workerId: projectAssignments.workerId,
        startDate: projectAssignments.startDate,
        endDate: projectAssignments.endDate,
        overrideShiftStart: projectAssignments.overrideShiftStart,
        overrideShiftEnd: projectAssignments.overrideShiftEnd,
        overrideBreakStart: projectAssignments.overrideBreakStart,
        overrideBreakEnd: projectAssignments.overrideBreakEnd,
      })
      .from(projectAssignments)
      .where(
        and(
          lte(projectAssignments.startDate, weekEnd),
          or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, weekStart)),
          isNull(projectAssignments.deletedAt),
        ),
      ),
    db
      .select({
        groupId: groupMembers.groupId,
        workerId: groupMembers.workerId,
        startDate: groupMembers.startDate,
        endDate: groupMembers.endDate,
      })
      .from(groupMembers)
      .where(
        and(
          lte(groupMembers.startDate, weekEnd),
          or(isNull(groupMembers.endDate), gte(groupMembers.endDate, weekStart)),
        ),
      ),
    db
      .select({
        groupId: groupSchedules.groupId,
        workDate: groupSchedules.workDate,
        projectId: groupSchedules.projectId,
      })
      .from(groupSchedules)
      .where(and(gte(groupSchedules.workDate, weekStart), lte(groupSchedules.workDate, weekEnd))),
  ]);

  const latestReview = new Map<string, "approved" | "flagged">();
  for (const review of reviews) {
    latestReview.set(`${review.workerId}:${review.projectId}:${review.workDate}`, review.status);
  }

  const punchesBySlot = new Map<string, { workerId: string; projectId: string; day: string; punches: PunchLike[] }>();
  for (const punch of punches) {
    const day = manilaDateKey(punch.punchedAt);
    const key = `${punch.workerId}:${punch.projectId}:${day}`;
    let slot = punchesBySlot.get(key);
    if (!slot) {
      slot = { workerId: punch.workerId, projectId: punch.projectId, day, punches: [] };
      punchesBySlot.set(key, slot);
    }
    slot.punches.push({
      kind: punch.kind,
      punchedAt: punch.punchedAt,
      withinGeofence: punch.withinGeofence,
      source: punch.source,
    });
  }

  const assignmentsByWorker = new Map<string, typeof assignmentRows>();
  for (const assignment of assignmentRows) {
    const list = assignmentsByWorker.get(assignment.workerId) ?? [];
    list.push(assignment);
    assignmentsByWorker.set(assignment.workerId, list);
  }

  const approvedByWorker = new Map<string, Map<string, { days: number; hours: number }>>();
  const approvedDays: {
    workerId: string;
    projectId: string;
    day: string;
    firstIn: Date;
    lastOut: Date;
    hours: number;
  }[] = [];
  for (const slot of punchesBySlot.values()) {
    if (latestReview.get(`${slot.workerId}:${slot.projectId}:${slot.day}`) !== "approved") continue;
    const assigned = resolvedProjectOn({
      workerId: slot.workerId,
      day: slot.day,
      memberships: membershipRows,
      schedules: scheduleRows,
      assignments: assignmentsByWorker.get(slot.workerId) ?? [],
    });
    if (assigned !== slot.projectId) continue;
    const summary = summarizeDay(slot.day, slot.punches);
    if (!summary || !summary.firstIn || !summary.lastOut || summary.hours <= 0) continue;
    approvedDays.push({
      workerId: slot.workerId,
      projectId: slot.projectId,
      day: slot.day,
      firstIn: summary.firstIn,
      lastOut: summary.lastOut,
      hours: summary.hours,
    });
    let byProject = approvedByWorker.get(slot.workerId);
    if (!byProject) {
      byProject = new Map();
      approvedByWorker.set(slot.workerId, byProject);
    }
    const current = byProject.get(slot.projectId) ?? { days: 0, hours: 0 };
    current.days += 1;
    current.hours += summary.hours;
    byProject.set(slot.projectId, current);
  }

  const workerById = new Map(workerRows.map((w) => [w.id, w]));
  const projectById = new Map(projectRows.map((p) => [p.id, p]));
  const componentsByProject = new Map<string, PayComponentLike[]>();
  for (const component of componentRows) {
    const list = componentsByProject.get(component.projectId) ?? [];
    list.push({
      name: component.name,
      kind: component.kind,
      calcMethod: component.calcMethod,
      amount: component.amount,
    });
    componentsByProject.set(component.projectId, list);
  }
  const entryByWorker = new Map(entryRows.map((e) => [e.workerId, e]));
  const assignmentsByWorkerProject = new Map<string, typeof assignmentRows>();
  for (const assignment of assignmentRows) {
    const key = `${assignment.workerId}:${assignment.projectId}`;
    const list = assignmentsByWorkerProject.get(key) ?? [];
    list.push(assignment);
    assignmentsByWorkerProject.set(key, list);
  }

  const scheduleFor = (workerId: string, projectId: string, day: string): WorkSchedule | null => {
    const assignment = (assignmentsByWorkerProject.get(`${workerId}:${projectId}`) ?? [])
      .filter((a) => a.startDate <= day && (!a.endDate || a.endDate >= day))
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    if (assignment?.overrideShiftStart && assignment.overrideShiftEnd) {
      return {
        shiftStart: assignment.overrideShiftStart,
        shiftEnd: assignment.overrideShiftEnd,
        breakStart: assignment.overrideBreakStart,
        breakEnd: assignment.overrideBreakEnd,
      };
    }
    const project = projectById.get(projectId);
    if (project?.shiftStart && project.shiftEnd) {
      return {
        shiftStart: project.shiftStart,
        shiftEnd: project.shiftEnd,
        breakStart: project.breakStart,
        breakEnd: project.breakEnd,
      };
    }
    return null;
  };

  const dtrByWorker = new Map<string, WeeklyDtrDay[]>();
  const lateByWorker = new Map<string, number>();
  for (const day of approvedDays) {
    const worker = workerById.get(day.workerId);
    const project = projectById.get(day.projectId);
    if (!worker || !project) continue;
    const rate = round2(Number(worker.baseRate) + Number(project.onsitePremium));
    const schedule = scheduleFor(day.workerId, day.projectId, day.day);
    const dayStart = manilaDayRange(day.day).start.getTime();
    const calc = computeScheduleDay({
      schedule,
      firstInMin: (day.firstIn.getTime() - dayStart) / 60000,
      lastOutMin: (day.lastOut.getTime() - dayStart) / 60000,
      dailyRate: rate,
    });
    const list = dtrByWorker.get(day.workerId) ?? [];
    list.push({
      workDate: day.day,
      projectId: project.id,
      projectCode: project.code,
      projectName: project.name,
      rate,
      firstIn: day.firstIn,
      lastOut: day.lastOut,
      hours: round2(day.hours),
      scheduleLabel: schedule ? scheduleLabel(schedule) : null,
      hasSchedule: calc.hasSchedule,
      lateMinutes: calc.lateMinutes,
      undertimeMinutes: calc.undertimeMinutes,
      deduction: calc.deduction,
    });
    dtrByWorker.set(day.workerId, list);
    lateByWorker.set(day.workerId, round2((lateByWorker.get(day.workerId) ?? 0) + calc.deduction));
  }
  for (const list of dtrByWorker.values()) {
    list.sort(
      (a, b) =>
        a.workDate.localeCompare(b.workDate) ||
        a.projectCode.localeCompare(b.projectCode) ||
        a.projectName.localeCompare(b.projectName),
    );
  }

  const usedProjectIds = new Set<string>();
  for (const byProject of approvedByWorker.values()) {
    for (const projectId of byProject.keys()) usedProjectIds.add(projectId);
  }
  const columns: WeeklySheetProjectColumn[] = [...usedProjectIds]
    .map((projectId) => projectById.get(projectId))
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => ({
      projectId: p.id,
      projectCode: p.code,
      projectName: p.name,
      onsitePremium: Number(p.onsitePremium),
    }))
    .sort(
      (a, b) =>
        a.onsitePremium - b.onsitePremium ||
        a.projectName.localeCompare(b.projectName) ||
        a.projectCode.localeCompare(b.projectCode),
    );

  const rows: WeeklySheetRow[] = [];
  for (const [workerId, byProject] of approvedByWorker) {
    const worker = workerById.get(workerId);
    if (!worker) continue;
    const entry = entryByWorker.get(workerId);
    const sites = columns
      .filter((c) => byProject.has(c.projectId))
      .map((c) => {
        const agg = byProject.get(c.projectId)!;
        return {
          projectId: c.projectId,
          projectCode: c.projectCode,
          projectName: c.projectName,
          onsitePremium: c.onsitePremium,
          daysWorked: agg.days,
          hoursWorked: round2(agg.hours),
        };
      });
    rows.push(
      computeWeeklySheetRow({
        worker: {
          id: worker.id,
          fullName: worker.fullName,
          workerCode: worker.workerCode,
          baseRate: Number(worker.baseRate),
        },
        sites,
        componentsByProject,
        entry: entry
          ? {
              overtimeHours: Number(entry.overtimeHours),
              allowance: Number(entry.allowance),
              deduction: Number(entry.deduction),
              caLiquidation: Number(entry.caLiquidation),
            }
          : null,
        lateUndertimeDeduction: lateByWorker.get(workerId) ?? 0,
        dtr: dtrByWorker.get(workerId) ?? [],
      }),
    );
  }
  rows.sort((a, b) => a.workerName.localeCompare(b.workerName) || a.workerCode.localeCompare(b.workerCode));

  return {
    weekStart,
    weekEnd,
    columns,
    rows,
    totals: computeWeeklySheetTotals(rows, columns),
  };
}