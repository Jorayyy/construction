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
  kioskAssignments,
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

const SEVERITY: Record<Tone, number> = { danger: 0, warn: 1, ok: 2 };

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
    db
      .select({ workerId: projectAssignments.workerId })
      .from(projectAssignments)
      .where(and(isNull(projectAssignments.endDate), isNull(projectAssignments.deletedAt))),
    db
      .select({ projectId: kioskAssignments.projectId })
      .from(kioskAssignments)
      .innerJoin(devices, eq(devices.id, kioskAssignments.deviceId))
      .where(
        and(
          eq(kioskAssignments.workDate, today),
          isNull(kioskAssignments.unassignedAt),
          eq(devices.isActive, true),
        ),
      ),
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
  const kioskHref = can(user.role, "devices.manage") ? "/app/kiosks" : "/app/projects";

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

  const todayLabel = new Intl.DateTimeFormat("en-PH", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "Asia/Manila",
  }).format(new Date());
  const shortTodayLabel = new Intl.DateTimeFormat("en-PH", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "Asia/Manila",
  }).format(new Date());

  const attention: {
    label: string;
    count: number;
    detail: string;
    href: string;
    tone: Tone;
  }[] = [
    {
      label: "Flagged days this week",
      count: weekFlagged,
      detail: "Flagged days do not count on the weekly sheet.",
      href: "/app/attendance",
      tone: weekFlagged > 0 ? "danger" : "ok",
    },
    {
      label: "Pending reviews today",
      count: todayPending,
      detail: "Days waiting for approval or a flag.",
      href: todayHref,
      tone: todayPending > 0 ? "warn" : "ok",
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
      label: "Unassigned active crew members",
      count: unassignedWorkers,
      detail: "Active crew members with no open project assignment.",
      href: "/app/workers",
      tone: unassignedWorkers > 0 ? "warn" : "ok",
    },
    {
      label: "Active projects without a kiosk today",
      count: unpairedProjects,
      detail: "No kiosk tablet assigned for crew punches today.",
      href: kioskHref,
      tone: unpairedProjects > 0 ? "warn" : "ok",
    },
  ];
  const blockers = attention.filter((item) => item.count > 0).sort((a, b) => SEVERITY[a.tone] - SEVERITY[b.tone]);
  const clearItems = attention.filter((item) => item.count === 0);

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
      step: "1",
      title: "Sites",
      metric: activeProjects,
      unit: "active project",
      detail: `${pairedProjects.size} with kiosk today, ${missingSchedules} missing shift times`,
      cta: "Manage projects",
      href: "/app/projects",
      tone: missingSchedules > 0 || unpairedProjects > 0 ? "warn" : "ok",
    },
    {
      step: "2",
      title: "Crew",
      metric: activeWorkers,
      unit: "active crew member",
      detail: `${openAssignments} open assignment${openAssignments === 1 ? "" : "s"}, ${unassignedWorkers} unassigned`,
      cta: "Manage crew",
      href: "/app/workers",
      tone: unassignedWorkers > 0 ? "warn" : "ok",
    },
    {
      step: "3",
      title: "Today on site",
      metric: todayWorkers,
      unit: "crew member",
      detail: `${todayPunches} punch${todayPunches === 1 ? "" : "es"}, ${openShifts} open shift${openShifts === 1 ? "" : "s"}`,
      cta: "Open today",
      href: todayHref,
      tone: openShifts > 0 ? "warn" : "ok",
    },
    {
      step: "4",
      title: "Review",
      metric: todayPending,
      unit: "awaiting review today",
      detail: `${todayApproved} approved, ${todayFlagged} flagged today`,
      cta: "Review day",
      href: todayHref,
      tone: todayFlagged > 0 ? "danger" : todayPending > 0 ? "warn" : "ok",
    },
    {
      step: "5",
      title: "Payroll week",
      metric: weekApproved,
      unit: "approved day",
      detail: `${weekPending} pending, ${weekFlagged} flagged this week`,
      cta: canReadPayroll ? "Open weekly sheet" : "Open attendance",
      href: canReadPayroll ? `/app/payroll/weekly?start=${weekStart}` : "/app/attendance",
      tone: weekPending > 0 || missingSchedules > 0 ? "warn" : "ok",
    },
  ];

  const portfolio = [
    { label: "Active crew members", value: activeWorkers },
    { label: "Active projects", value: activeProjects },
    { label: "Open assignments", value: openAssignments },
    { label: "Kiosks assigned today", value: pairedProjects.size },
    { label: "Approved days this week", value: weekApproved },
    { label: "Pending days this week", value: weekPending },
  ];

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Site overview</h1>
          <p className="mt-1 text-[15px] text-ink-soft">
            {todayLabel} · {weekLabel(weekStart)}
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
          <h2 className="font-display text-2xl font-semibold tracking-tight">Set up the site office</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Nothing is recorded yet. Work through these steps in order.
          </p>
          <ol className="mt-4 list-decimal space-y-3 pl-5 text-[15px] marker:font-mono marker:text-sm marker:text-ink-soft">
            <li>
              <Link href="/app/projects" className="font-semibold text-accent-dark underline">
                Add a project
              </Link>{" "}
              with its map pin and geofence radius. Punches will only count inside that radius.
            </li>
            <li>
              <Link href="/app/workers" className="font-semibold text-accent-dark underline">
                Add crew members
              </Link>{" "}
              with their mobile number, trade, and 6-digit PIN.
            </li>
            <li>Open a project to assign crew members, set daily rates, and define payroll line items.</li>
            <li>
              Register a kiosk tablet on the{" "}
              <Link href="/app/kiosks" className="font-semibold text-accent-dark underline">
                Kiosks
              </Link>{" "}
              page, then assign it to a project for the day.
            </li>
            <li>
              Crew punch on the assigned kiosk tablet. Review{" "}
              <Link href="/app/attendance" className="font-semibold text-accent-dark underline">
                Attendance
              </Link>{" "}
              and prepare the weekly payroll sheet.
            </li>
          </ol>
        </section>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-12">
            <section
              aria-labelledby="today-heading"
              className="panel overflow-hidden border-ink bg-ink text-white lg:col-span-7"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5">
                <h2 id="today-heading" className="text-sm font-semibold">
                  Today on site
                </h2>
                <p className="text-xs text-white/65">{shortTodayLabel}</p>
              </div>
              <div className="px-5 pb-5 pt-4">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="font-display text-6xl font-semibold leading-none tracking-tight tabular-nums text-accent">
                    {todayWorkers}
                  </span>
                  <span className="text-[15px] text-white/85">
                    crew member{todayWorkers === 1 ? "" : "s"} punched in today
                  </span>
                </p>
                <p className="mt-3 text-sm text-white/65">
                  {todayPunches} punch{todayPunches === 1 ? "" : "es"} recorded, {openShifts} open shift
                  {openShifts === 1 ? "" : "s"}
                </p>
                <dl className="mt-5 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-white/15 bg-white/15">
                  {[
                    { label: "Approved", value: todayApproved },
                    { label: "Not reviewed", value: todayPending },
                    { label: "Flagged", value: todayFlagged },
                  ].map((item) => (
                    <div key={item.label} className="bg-ink px-3 py-3">
                      <dt className="text-xs text-white/65">{item.label}</dt>
                      <dd className="mt-0.5 font-display text-2xl font-semibold tabular-nums">{item.value}</dd>
                    </div>
                  ))}
                </dl>
                <div className="mt-5">
                  <Link href={todayHref} className="btn btn-primary">
                    Review today&apos;s attendance
                  </Link>
                </div>
              </div>
            </section>

            <section aria-labelledby="queue-heading" className="panel flex flex-col lg:col-span-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
                <h2 id="queue-heading" className="font-display text-xl font-semibold tracking-tight">
                  Needs attention
                </h2>
                <p className="text-xs text-ink-soft">
                  {blockers.length === 0
                    ? "All clear"
                    : `${blockers.length} item${blockers.length === 1 ? "" : "s"} to resolve`}
                </p>
              </div>
              {blockers.length === 0 ? (
                <div className="px-4 py-5">
                  <p className="text-[15px] font-semibold">Nothing needs attention right now</p>
                  <p className="mt-1 text-sm text-ink-soft">
                    Schedules, crew assignments, today&apos;s kiosk assignments, open shifts, and this week&apos;s
                    flagged days are all clear.
                  </p>
                </div>
              ) : (
                <>
                  <ul className="divide-y divide-line">
                    {blockers.map((item) => (
                      <li key={item.label}>
                        <Link
                          href={item.href}
                          className="group flex min-h-11 items-start gap-3 px-4 py-3 transition-colors duration-150 hover:bg-paper"
                        >
                          <span
                            aria-hidden="true"
                            className={`mt-1.5 size-2 shrink-0 rounded-full ${
                              item.tone === "danger" ? "bg-danger" : "bg-warn"
                            }`}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block text-[15px] font-semibold group-hover:underline">
                              {item.label}
                            </span>
                            <span className="block text-xs text-ink-soft">{item.detail}</span>
                          </span>
                          <span className="font-display text-2xl font-semibold leading-none tabular-nums">
                            {item.count}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {clearItems.length > 0 ? (
                    <p className="mt-auto border-t border-line px-4 py-3 text-xs text-ink-soft">
                      Also clear: {clearItems.map((item) => item.label.toLowerCase()).join(", ")}.
                    </p>
                  ) : null}
                </>
              )}
            </section>
          </div>

          <section aria-labelledby="pipeline-heading" className="panel">
            <div className="border-b border-line px-4 py-3">
              <h2 id="pipeline-heading" className="font-display text-xl font-semibold tracking-tight">
                Pipeline
              </h2>
              <p className="text-sm text-ink-soft">Sites to payroll week, in the order work flows through the office.</p>
            </div>
            <ol className="grid divide-y divide-line lg:grid-cols-5 lg:divide-x lg:divide-y-0">
              {pipeline.map((stage) => (
                <li key={stage.step} className="flex flex-col gap-1.5 p-4">
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-line-strong font-mono text-[11px] font-semibold">
                      {stage.step}
                    </span>
                    <h3 className="text-sm font-semibold">{stage.title}</h3>
                    {stage.tone !== "ok" ? (
                      <span
                        aria-hidden="true"
                        className={`ml-auto size-2 shrink-0 rounded-full ${
                          stage.tone === "danger" ? "bg-danger" : "bg-warn"
                        }`}
                      />
                    ) : null}
                  </div>
                  <p className="mt-1 flex flex-wrap items-baseline gap-x-1.5">
                    <span className="font-display text-2xl font-semibold leading-none tracking-tight tabular-nums">
                      {stage.metric}
                    </span>
                    <span className="text-xs text-ink-soft">
                      {stage.unit}
                      {stage.metric === 1 ? "" : "s"}
                    </span>
                  </p>
                  <p className="text-xs leading-snug text-ink-soft">{stage.detail}</p>
                  <Link
                    href={stage.href}
                    className="mt-auto inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
                  >
                    {stage.cta}
                  </Link>
                </li>
              ))}
            </ol>
          </section>

          <div className="grid gap-4 lg:grid-cols-12">
            {canReadAudit ? (
              <section aria-labelledby="recent-heading" className="panel lg:col-span-7">
                <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line px-4 py-3">
                  <h2 id="recent-heading" className="font-display text-xl font-semibold tracking-tight">
                    Latest recorded changes
                  </h2>
                  <Link
                    href="/app/ledger"
                    className="text-sm font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
                  >
                    Open the full ledger
                  </Link>
                </div>
                {recent.length === 0 ? (
                  <p className="px-4 py-5 text-[15px] text-ink-soft">
                    No changes recorded yet. Adding a crew member or project writes the first ledger entry.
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
              <section className="panel p-5 lg:col-span-7">
                <h2 className="font-display text-xl font-semibold tracking-tight">Your workspace</h2>
                <p className="mt-1 text-[15px] text-ink-soft">
                  Open{" "}
                  <Link href="/app/workers" className="font-semibold text-accent-dark underline">
                    Crew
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

            <section aria-labelledby="portfolio-heading" className="panel self-start lg:col-span-5">
              <h2 id="portfolio-heading" className="border-b border-line px-4 py-3 font-display text-xl font-semibold tracking-tight">
                Portfolio
              </h2>
              <dl className="divide-y divide-line">
                {portfolio.map((stat) => (
                  <div key={stat.label} className="flex items-center justify-between gap-3 px-4 py-2.5">
                    <dt className="text-sm text-ink-soft">{stat.label}</dt>
                    <dd className="font-display text-lg font-semibold tabular-nums">{stat.value}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </>
      )}
    </div>
  );
}
