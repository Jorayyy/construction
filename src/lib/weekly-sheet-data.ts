import "server-only";
import { and, asc, eq, gte, lte, lt } from "drizzle-orm";
import { addDays, manilaDateKey, manilaDayRange, round2, summarizeDay, type PunchLike } from "@/lib/attendance";
import { db } from "@/lib/db";
import {
  attendancePunches,
  attendanceReviews,
  payComponents,
  projects,
  users,
  weeklySheetEntries,
  workers,
} from "@/lib/db/schema";
import type { PayComponentLike } from "@/lib/payroll";
import {
  computeWeeklySheetRow,
  computeWeeklySheetTotals,
  weekEndOf,
  weekStartOf,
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

  const [punches, reviews, workerRows, projectRows, componentRows, entryRows] = await Promise.all([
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
      .innerJoin(users, eq(users.id, workers.userId)),
    db
      .select({
        id: projects.id,
        code: projects.code,
        name: projects.name,
        onsitePremium: projects.onsitePremium,
      })
      .from(projects),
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

  const approvedByWorker = new Map<string, Map<string, { days: number; hours: number }>>();
  for (const slot of punchesBySlot.values()) {
    if (latestReview.get(`${slot.workerId}:${slot.projectId}:${slot.day}`) !== "approved") continue;
    const summary = summarizeDay(slot.day, slot.punches);
    if (!summary || !summary.firstIn || !summary.lastOut || summary.hours <= 0) continue;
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