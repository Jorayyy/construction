import type { Metadata } from "next";
import { and, asc, desc, eq, gte, isNull, lt, lte } from "drizzle-orm";
import Link from "next/link";
import { requirePageUser } from "@/lib/auth/session";
import { addDays, manilaDateKey, manilaDayRange, summarizeDay, type PunchLike } from "@/lib/attendance";
import { db } from "@/lib/db";
import {
  attendancePunches,
  attendanceReviews,
  auditLog,
  devices,
  projectAssignments,
  projects,
  users,
  workers,
} from "@/lib/db/schema";
import { formatDateTime, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { weekLabel, weekStartOf } from "@/lib/weekly-sheet";

export const metadata: Metadata = { title: "Overview" };
export const instant = false;

type Tone = "ok" | "warn" | "danger";

const TONE_BORDER: Record<Tone, string> = {
  ok: "border-l-ok",
  warn: "border-l-warn",
  danger: "border-l-danger",
};

const TONE_TOP: Record<Tone, string> = {
  ok: "border-t-ok",
  warn: "border-t-warn",
  danger: "border-t-danger",
};

export default async function DashboardPage() {
  const user = await requirePageUser("dashboard.read");
  const canReadAudit = can(user.role, "audit.read");
  const canReadPayroll = can(user.role, "payroll.read");

  const today = todayManila();
  const weekStart = weekStartOf(today);
  const weekEnd = addDays(weekStart, 6);
  const todayRange = manilaDayRange(today);
  const weekRange = manilaDayRange(weekStart);
  const nextWeekRange = manilaDayRange(addDays(weekStart, 7));
  const todayHref = `/app/attendance?m=${today.slice(0, 7)}&d=${today}`;

  const [
    projectRows,
    workerRows,
    openAssignmentRows,
    activeDeviceRows,
    todayPunchRows,
    todayReviewRows,
    weekPunchRows,
    weekReviewRows,
    recent,
  ] = await Promise.all([
    db
      .select({ id: projects.id, shiftStart: projects.shiftStart, shiftEnd: projects.shiftEnd })
      .from(projects)
      .where(and(eq(projects.status, "active"), isNull(projects.deletedAt))),
    db
      .select({ userId: workers.userId })
      .from(workers)
      .where(and(eq(workers.status, "active"), isNull(workers.deletedAt))),
    db.select({ workerId: projectAssignments.workerId }).from(projectAssignments).where(isNull(projectAssignments.endDate)),
    db.select({ projectId: devices.projectId }).from(devices).where(eq(devices.isActive, true)),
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
      .innerJoin(workers, eq(workers.userId, attendancePunches.workerId))
      .innerJoin(projects, eq(projects.id, attendancePunches.projectId))
      .where(
        and(
          gte(attendancePunches.punchedAt, todayRange.start),
          lt(attendancePunches.punchedAt, todayRange.end),
          isNull(workers.deletedAt),
          isNull(projects.deletedAt),
        ),
      ),
    db
      .select({
        workerId: attendanceReviews.workerId,
        projectId: attendanceReviews.projectId,
        status: attendanceReviews.status,
      })
      .from(attendanceReviews)
      .where(eq(attendanceReviews.workDate, today))
      .orderBy(asc(attendanceReviews.createdAt)),
    db
      .select({
        workerId: attendancePunches.workerId,
        projectId: attendancePunches.projectId,
        punchedAt: attendancePunches.punchedAt,
      })
      .from(attendancePunches)
      .innerJoin(workers, eq(workers.userId, attendancePunches.workerId))
      .innerJoin(projects, eq(projects.id, attendancePunches.projectId))
      .where(
        and(
          gte(attendancePunches.punchedAt, weekRange.start),
          lt(attendancePunches.punchedAt, nextWeekRange.start),
          isNull(workers.deletedAt),
          isNull(projects.deletedAt),
        ),
      ),
    db
      .select({
        workerId: attendanceReviews.workerId,
        projectId: attendanceReviews.projectId,
        workDate: attendanceReviews.workDate,
        status: attendanceReviews.status,
      })
      .from(attendanceReviews)
      .where(and(gte(attendanceReviews.workDate, weekStart), lte(attendanceReviews.workDate, weekEnd)))
      .orderBy(asc(attendanceReviews.createdAt)),
    canReadAudit
      ? db
          .select({
            seq: auditLog.seq,
            occurredAt: auditLog.occurredAt,
            actorName: users.fullName,
            action: auditLog.action,
          })
          .from(auditLog)
          .leftJoin(users, eq(users.id, auditLog.actorUserId))
          .orderBy(desc(auditLog.seq))
          .limit(6)
      : Promise.resolve([]),
  ]);

  const activeProjects = projectRows.length;
  const activeWorkers = workerRows.length;
  const openAssignments = openAssignmentRows.length;
  const assignedWorkers = new Set(openAssignmentRows.map((row) => row.workerId));
  const unassignedWorkers = workerRows.filter((row) => !assignedWorkers.has(row.userId)).length;
  const missingSchedules = projectRows.filter((row) => !row.shiftStart || !row.shiftEnd).length;
  const activeProjectIds = new Set(projectRows.map((row) => row.id));
  const pairedProjects = new Set(activeDeviceRows.map((row) => row.projectId).filter((id) => activeProjectIds.has(id)));
  const unpairedProjects = activeProjects - pairedProjects.size;

  const todaySlots = new Map<string, { workerId: string; projectId: string; punches: PunchLike[] }>();
  for (const punch of todayPunchRows) {
    const key = `${punch.workerId}:${punch.projectId}`;
    let slot = todaySlots.get(key);
    if (!slot) {
      slot = { workerId: punch.workerId, projectId: punch.projectId, punches: [] };
      todaySlots.set(key, slot);
    }
    slot.punches.push({
      kind: punch.kind,
      punchedAt: punch.punchedAt,
      withinGeofence: punch.withinGeofence,
      source: punch.source,
    });
  }
  const todayReviews = new Map<string, "approved" | "flagged">();
  for (const review of todayReviewRows) {
    todayReviews.set(`${review.workerId}:${review.projectId}`, review.status);
  }
  const todayWorkerIds = new Set<string>();
  let todayApproved = 0;
  let todayPending = 0;
  let todayFlagged = 0;
  let openShifts = 0;
  for (const [key, slot] of todaySlots) {
    todayWorkerIds.add(slot.workerId);
    const status = todayReviews.get(key);
    if (status === "approved") todayApproved++;
    else if (status === "flagged") todayFlagged++;
    else todayPending++;
    if (summarizeDay(today, slot.punches)?.open) openShifts++;
  }
  const todayWorkers = todayWorkerIds.size;
  const todayPunches = todayPunchRows.length;

  const weekReviews = new Map<string, "approved" | "flagged">();
  for (const review of weekReviewRows) {
    weekReviews.set(`${review.workDate}:${review.workerId}:${review.projectId}`, review.status);
  }
  const weekSlots = new Set<string>();
  for (const punch of weekPunchRows) {
    weekSlots.add(`${manilaDateKey(punch.punchedAt)}:${punch.workerId}:${punch.projectId}`);
  }
  let weekApproved = 0;
  let weekPending = 0;
  let weekFlagged = 0;
  for (const slot of weekSlots) {
    const status = weekReviews.get(slot);
    if (status === "approved") weekApproved++;
    else if (status === "flagged") weekFlagged++;
    else weekPending++;
  }

  const isEmpty = activeWorkers === 0 && activeProjects === 0;

  const attention: {
    label: string;
    count: number;
    detail: string;
    href: string;
    tone: Tone;
  }[] = [
    {
      label: "Pending reviews today",
      count: todayPending,
      detail: "Worker days waiting for approval or a flag.",
      href: todayHref,
      tone: todayPending > 0 ? "warn" : "ok",
    },
    {
      label: "Flagged days this week",
      count: weekFlagged,
      detail: "Flagged days do not count on the weekly sheet.",
      href: "/app/attendance",
      tone: weekFlagged > 0 ? "danger" : "ok",
    },
    {
      label: "Open shifts today",
      count: openShifts,
      detail: "Clocked in without a matching clock-out.",
      href: todayHref,
      tone: openShifts > 0 ? "warn" : "ok",
    },
    {
      label: "Projects missing shift times",
      count: missingSchedules,
      detail: "Late and undertime cannot be computed for them.",
      href: "/app/projects",
      tone: missingSchedules > 0 ? "warn" : "ok",
    },
    {
      label: "Unassigned active workers",
      count: unassignedWorkers,
      detail: "Active workers with no open project assignment.",
      href: "/app/workers",
      tone: unassignedWorkers > 0 ? "warn" : "ok",
    },
    {
      label: "Active projects without a kiosk",
      count: unpairedProjects,
      detail: "No active kiosk tablet paired for crew punches.",
      href: "/app/projects",
      tone: unpairedProjects > 0 ? "warn" : "ok",
    },
  ];

  const pipeline: {
    step: string;
    title: string;
    metric: number;
    unit: string;
    detail: string;
    cta: string;
    href: string;
    tone: Tone;
  }[] = [
    {
      step: "01",
      title: "Sites",
      metric: activeProjects,
      unit: "active project",
      detail: `${pairedProjects.size} with kiosk · ${missingSchedules} missing shift times`,
      cta: "Manage projects",
      href: "/app/projects",
      tone: missingSchedules > 0 || unpairedProjects > 0 ? "warn" : "ok",
    },
    {
      step: "02",
      title: "Crew",
      metric: activeWorkers,
      unit: "active worker",
      detail: `${openAssignments} open assignment${openAssignments === 1 ? "" : "s"} · ${unassignedWorkers} unassigned`,
      cta: "Manage workers",
      href: "/app/workers",
      tone: unassignedWorkers > 0 ? "warn" : "ok",
    },
    {
      step: "03",
      title: "Today on site",
      metric: todayWorkers,
      unit: "worker",
      detail: `${todayPunches} punch${todayPunches === 1 ? "" : "es"} · ${openShifts} open shift${openShifts === 1 ? "" : "s"}`,
      cta: "Open today",
      href: todayHref,
      tone: openShifts > 0 ? "warn" : "ok",
    },
    {
      step: "04",
      title: "Review",
      metric: todayPending,
      unit: "awaiting review today",
      detail: `${todayApproved} approved · ${todayFlagged} flagged today`,
      cta: "Review day",
      href: todayHref,
      tone: todayFlagged > 0 ? "danger" : todayPending > 0 ? "warn" : "ok",
    },
    {
      step: "05",
      title: "Payroll week",
      metric: weekApproved,
      unit: "approved day",
      detail: `${weekPending} pending · ${weekFlagged} flagged · ${weekLabel(weekStart)}`,
      cta: canReadPayroll ? "Open weekly sheet" : "Open attendance",
      href: canReadPayroll ? `/app/payroll/weekly?start=${weekStart}` : "/app/attendance",
      tone: weekPending > 0 || missingSchedules > 0 ? "warn" : "ok",
    },
  ];

  const portfolio = [
    { label: "Active workers", value: activeWorkers },
    { label: "Active projects", value: activeProjects },
    { label: "Open assignments", value: openAssignments },
    { label: "Paired kiosks", value: pairedProjects.size },
    { label: "Approved days this week", value: weekApproved },
    { label: "Pending days this week", value: weekPending },
  ];

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-soft">
            {new Intl.DateTimeFormat("en-PH", {
              weekday: "long",
              month: "long",
              day: "numeric",
              year: "numeric",
              timeZone: "Asia/Manila",
            }).format(new Date())}{" "}
            · {weekLabel(weekStart)}
          </p>
          <h1 className="mt-1 font-display text-3xl font-semibold">Operations dashboard</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
            Live view of sites, crew, attendance review, and the payroll week. Everything here updates as records are
            recorded or reviewed.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/app/attendance" className="btn">
            Attendance calendar
          </Link>
          {canReadPayroll ? (
            <Link href={`/app/payroll/weekly?start=${weekStart}`} className="btn btn-ink">
              Open weekly sheet
            </Link>
          ) : null}
        </div>
      </header>

      {isEmpty ? (
        <section className="panel p-5 sm:p-6">
          <h2 className="font-display text-2xl font-semibold">Set up the site office</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Nothing is recorded yet. Work through these steps in order.
          </p>
          <ol className="mt-4 flex flex-col gap-3">
            <li className="flex gap-3">
              <span className="font-mono text-sm text-ink-soft">01</span>
              <p>
                <Link href="/app/projects" className="font-semibold text-accent-dark underline">
                  Add a project
                </Link>{" "}
                with its map pin and geofence radius. Punches will only count inside that radius.
              </p>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-sm text-ink-soft">02</span>
              <p>
                <Link href="/app/workers" className="font-semibold text-accent-dark underline">
                  Add workers
                </Link>{" "}
                with their mobile number, trade, and 6-digit PIN.
              </p>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-sm text-ink-soft">03</span>
              <p>Open a project to assign workers, set daily rates, define payroll line items, and pair a kiosk tablet.</p>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-sm text-ink-soft">04</span>
              <p>
                Crew punch on the paired kiosk tablet. Review{" "}
                <Link href="/app/attendance" className="font-semibold text-accent-dark underline">
                  Attendance
                </Link>{" "}
                and prepare the weekly payroll sheet.
              </p>
            </li>
          </ol>
        </section>
      ) : (
        <>
          <section aria-labelledby="attention-heading">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="attention-heading" className="font-display text-xl font-semibold">
                Needs attention
              </h2>
              <p className="font-mono text-xs text-ink-soft">Live blockers · updated on every load</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {attention.map((item) => (
                <Link
                  key={item.label}
                  href={item.href}
                  className={`panel flex items-start justify-between gap-3 border-l-4 p-4 transition-colors duration-150 hover:bg-paper ${TONE_BORDER[item.tone]}`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">{item.label}</p>
                    <p className="mt-0.5 text-xs text-ink-soft">{item.detail}</p>
                    {item.count === 0 ? (
                      <span className="status-chip mt-2" data-tone="ok">
                        Clear
                      </span>
                    ) : null}
                  </div>
                  <p className="font-display text-3xl font-semibold leading-none">{item.count}</p>
                </Link>
              ))}
            </div>
          </section>

          <section aria-labelledby="pipeline-heading" className="panel">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <h2 id="pipeline-heading" className="font-display text-xl font-semibold">
                  Operations pipeline
                </h2>
                <p className="text-sm text-ink-soft">
                  Sites → Crew → Time on site → Attendance review → Payroll week
                </p>
              </div>
            </div>
            <div className="grid gap-px bg-line lg:grid-cols-5">
              {pipeline.map((stage) => (
                <div key={stage.step} className={`flex flex-col gap-2 border-t-4 bg-surface p-4 ${TONE_TOP[stage.tone]}`}>
                  <p className="flex items-baseline justify-between gap-2 font-mono text-[11px] font-semibold uppercase tracking-wide text-ink-soft">
                    <span>{stage.step}</span>
                    <span>{stage.title}</span>
                  </p>
                  <p className="font-display text-3xl font-semibold leading-none">
                    {stage.metric}
                    <span className="ml-1.5 font-sans text-xs font-normal text-ink-soft">
                      {stage.unit}
                      {stage.metric === 1 ? "" : "s"}
                    </span>
                  </p>
                  <p className="font-mono text-[11px] leading-snug text-ink-soft">{stage.detail}</p>
                  <Link
                    href={stage.href}
                    className="mt-auto inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline"
                  >
                    {stage.cta}
                  </Link>
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="portfolio-heading">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 id="portfolio-heading" className="font-display text-xl font-semibold">
                Portfolio
              </h2>
              <p className="font-mono text-xs text-ink-soft">Workforce, sites, and payroll week totals</p>
            </div>
            <div className="panel grid gap-px overflow-hidden bg-line sm:grid-cols-3 xl:grid-cols-6">
              {portfolio.map((stat) => (
                <div key={stat.label} className="bg-surface px-4 py-4">
                  <p className="font-mono text-[11px] text-ink-soft">{stat.label.toUpperCase()}</p>
                  <p className="mt-1 font-display text-3xl font-semibold">{stat.value}</p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}

      {canReadAudit ? (
        <section aria-labelledby="recent-heading" className="panel">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
            <h2 id="recent-heading" className="font-display text-xl font-semibold">
              Latest recorded changes
            </h2>
            <Link href="/app/ledger" className="text-sm font-semibold text-accent-dark underline">
              Open the full ledger
            </Link>
          </div>
          {recent.length === 0 ? (
            <p className="px-4 py-5 text-[15px] text-ink-soft">
              No changes recorded yet. Adding a worker or project writes the first ledger entry.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((entry) => (
                <li
                  key={entry.seq}
                  className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4"
                >
                  <p className="text-[15px]">
                    <span className="font-semibold">{entry.actorName ?? "System"}</span>{" "}
                    <span className="font-mono text-xs text-ink-soft">{entry.action}</span>
                  </p>
                  <p className="font-mono text-xs text-ink-soft">{formatDateTime(entry.occurredAt)}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section className="panel p-5">
          <h2 className="font-display text-xl font-semibold">Your workspace</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Open{" "}
            <Link href="/app/workers" className="font-semibold text-accent-dark underline">
              Workers
            </Link>
            ,{" "}
            <Link href="/app/projects" className="font-semibold text-accent-dark underline">
              Projects
            </Link>
            , or{" "}
            <Link href="/app/attendance" className="font-semibold text-accent-dark underline">
              Attendance
            </Link>{" "}
            to review punches, record manual corrections, and approve days for payroll.
          </p>
        </section>
      )}
    </div>
  );
}
