import "server-only";
import { and, asc, eq, gte, isNull, lt, lte, or } from "drizzle-orm";
import { addDays, manilaDateKey, manilaDayRange, summarizeDay, type PunchLike } from "@/lib/attendance";
import { db } from "@/lib/db";
import { attendancePunches, attendanceReviews, projectAssignments, projects } from "@/lib/db/schema";
import { todayManila } from "@/lib/format";
import type { PublicAttendanceDay } from "@/lib/payslips";
import { computeScheduleDay, type WorkSchedule } from "@/lib/schedule";

export async function loadCrewAttendance(workerId: string): Promise<PublicAttendanceDay[]> {
  const endDate = todayManila();
  const startDate = addDays(endDate, -59);
  const { start: startAt } = manilaDayRange(startDate);
  const { end: endAt } = manilaDayRange(endDate);

  const [punchRows, reviewRows, assignmentRows] = await Promise.all([
    db
      .select({
        projectId: attendancePunches.projectId,
        kind: attendancePunches.kind,
        punchedAt: attendancePunches.punchedAt,
        withinGeofence: attendancePunches.withinGeofence,
        source: attendancePunches.source,
        projectCode: projects.code,
        projectName: projects.name,
        shiftStart: projects.shiftStart,
        shiftEnd: projects.shiftEnd,
        breakStart: projects.breakStart,
        breakEnd: projects.breakEnd,
      })
      .from(attendancePunches)
      .innerJoin(projects, eq(projects.id, attendancePunches.projectId))
      .where(
        and(
          eq(attendancePunches.workerId, workerId),
          gte(attendancePunches.punchedAt, startAt),
          lt(attendancePunches.punchedAt, endAt),
        ),
      )
      .orderBy(asc(attendancePunches.punchedAt)),
    db
      .select({
        projectId: attendanceReviews.projectId,
        workDate: attendanceReviews.workDate,
        status: attendanceReviews.status,
      })
      .from(attendanceReviews)
      .where(
        and(
          eq(attendanceReviews.workerId, workerId),
          gte(attendanceReviews.workDate, startDate),
          lte(attendanceReviews.workDate, endDate),
        ),
      )
      .orderBy(asc(attendanceReviews.createdAt), asc(attendanceReviews.id)),
    db
      .select({
        projectId: projectAssignments.projectId,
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
          eq(projectAssignments.workerId, workerId),
          isNull(projectAssignments.deletedAt),
          lte(projectAssignments.startDate, endDate),
          or(isNull(projectAssignments.endDate), gte(projectAssignments.endDate, startDate)),
        ),
      ),
  ]);

  type Slot = {
    day: string;
    projectId: string;
    projectCode: string;
    projectName: string;
    shiftStart: string | null;
    shiftEnd: string | null;
    breakStart: string | null;
    breakEnd: string | null;
    punches: PunchLike[];
  };

  const slots = new Map<string, Slot>();
  for (const row of punchRows) {
    const day = manilaDateKey(row.punchedAt);
    const key = `${day}:${row.projectId}`;
    let slot = slots.get(key);
    if (!slot) {
      slot = {
        day,
        projectId: row.projectId,
        projectCode: row.projectCode,
        projectName: row.projectName,
        shiftStart: row.shiftStart,
        shiftEnd: row.shiftEnd,
        breakStart: row.breakStart,
        breakEnd: row.breakEnd,
        punches: [],
      };
      slots.set(key, slot);
    }
    slot.punches.push({
      kind: row.kind,
      punchedAt: row.punchedAt,
      withinGeofence: row.withinGeofence,
      source: row.source,
    });
  }

  const latestReview = new Map<string, "approved" | "flagged">();
  for (const review of reviewRows) {
    latestReview.set(`${review.workDate}:${review.projectId}`, review.status);
  }

  function scheduleFor(slot: Slot): WorkSchedule | null {
    const assignment = assignmentRows
      .filter((a) => a.projectId === slot.projectId && a.startDate <= slot.day && (!a.endDate || a.endDate >= slot.day))
      .sort((a, b) => b.startDate.localeCompare(a.startDate))[0];
    if (assignment?.overrideShiftStart && assignment.overrideShiftEnd) {
      return {
        shiftStart: assignment.overrideShiftStart,
        shiftEnd: assignment.overrideShiftEnd,
        breakStart: assignment.overrideBreakStart,
        breakEnd: assignment.overrideBreakEnd,
      };
    }
    if (slot.shiftStart && slot.shiftEnd) {
      return {
        shiftStart: slot.shiftStart,
        shiftEnd: slot.shiftEnd,
        breakStart: slot.breakStart,
        breakEnd: slot.breakEnd,
      };
    }
    return null;
  }

  const rows: PublicAttendanceDay[] = [];
  for (const slot of slots.values()) {
    const summary = summarizeDay(slot.day, slot.punches);
    if (!summary) continue;
    const schedule = scheduleFor(slot);
    const complete = Boolean(summary.firstIn && summary.lastOut && summary.lastOut > summary.firstIn);
    let lateMinutes: number | null = null;
    let undertimeMinutes: number | null = null;
    if (schedule && complete && summary.firstIn && summary.lastOut) {
      const dayStart = manilaDayRange(slot.day).start.getTime();
      const calc = computeScheduleDay({
        schedule,
        firstInMin: (summary.firstIn.getTime() - dayStart) / 60000,
        lastOutMin: (summary.lastOut.getTime() - dayStart) / 60000,
        dailyRate: 0,
      });
      if (calc.hasSchedule) {
        lateMinutes = calc.lateMinutes;
        undertimeMinutes = calc.undertimeMinutes;
      }
    }
    rows.push({
      workDate: slot.day,
      projectId: slot.projectId,
      projectCode: slot.projectCode,
      projectName: slot.projectName,
      firstIn: summary.firstIn ? summary.firstIn.toISOString() : null,
      lastOut: summary.lastOut ? summary.lastOut.toISOString() : null,
      hours: summary.hours,
      lateMinutes,
      undertimeMinutes,
      hasSchedule: Boolean(schedule),
      complete,
      status: latestReview.get(`${slot.day}:${slot.projectId}`) ?? "pending",
    });
  }

  rows.sort((a, b) => b.workDate.localeCompare(a.workDate) || a.projectCode.localeCompare(b.projectCode));
  return rows;
}
