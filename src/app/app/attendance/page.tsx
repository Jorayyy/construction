import type { Metadata } from "next";
import { and, asc, desc, eq, gte, isNull, lt, lte } from "drizzle-orm";
import Image from "next/image";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { DayModal } from "@/components/day-modal";
import { Modal } from "@/components/modal";
import { createManualPunch, reviewAttendanceDay } from "@/lib/actions/attendance";
import { requirePageUser } from "@/lib/auth/session";
import {
  addDays,
  manilaDateKey,
  manilaDayRange,
  summarizeDay,
  type PunchLike,
  type PunchSource,
} from "@/lib/attendance";
import { db } from "@/lib/db";
import { attendancePunches, attendanceReviews, projects, users, workers } from "@/lib/db/schema";
import { formatDate, formatTime, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { PUNCH_SOURCE_LABELS } from "@/lib/validation";

export const metadata: Metadata = { title: "Attendance" };
export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function validDate(value: string | undefined): string | undefined {
  return value && DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`)) ? value : undefined;
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthCells(month: string): (string | null)[] {
  const [year, monthNumber] = month.split("-").map(Number);
  const firstWeekday = new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay();
  const daysInMonth = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= daysInMonth; day++) {
    cells.push(`${month}-${String(day).padStart(2, "0")}`);
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

type DayDetail = {
  punches: {
    id: string;
    workerId: string;
    workerName: string;
    workerCode: string;
    projectId: string;
    projectName: string;
    projectCode: string;
    kind: "clock_in" | "clock_out";
    source: PunchSource;
    punchedAt: Date;
    withinGeofence: boolean | null;
    distanceM: number | null;
    selfie: string | null;
    note: string | null;
  }[];
  reviews: {
    workerId: string;
    projectId: string;
    status: "approved" | "flagged";
    note: string | null;
    reviewedByName: string;
    createdAt: Date;
  }[];
};

type DaySummaryCounts = {
  workers: number;
  rows: number;
  approved: number;
  pending: number;
  flagged: number;
  missingSchedule: number;
};

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[]; p?: string | string[]; m?: string | string[] }>;
}) {
  const user = await requirePageUser("attendance.read");
  const canAdjust = can(user.role, "attendance.adjust");
  const sp = await searchParams;
  const today = todayManila();
  const selectedDay = validDate(firstParam(sp.d));
  const rawMonth = firstParam(sp.m);
  const month = rawMonth && MONTH_RE.test(rawMonth) ? rawMonth : selectedDay ? selectedDay.slice(0, 7) : today.slice(0, 7);
  const rawProject = firstParam(sp.p);
  const projectFilter = rawProject && UUID_RE.test(rawProject) ? rawProject : undefined;

  const monthFirst = `${month}-01`;
  const monthLast = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const { start: monthStart } = manilaDayRange(monthFirst);
  const { start: nextMonthStart } = manilaDayRange(addDays(monthLast, 1));

  const [projectOptions, workerOptions, monthPunches, monthReviews] = await Promise.all([
    db
      .select({
        id: projects.id,
        code: projects.code,
        name: projects.name,
        status: projects.status,
        shiftStart: projects.shiftStart,
        shiftEnd: projects.shiftEnd,
      })
      .from(projects)
      .where(isNull(projects.deletedAt))
      .orderBy(asc(projects.name)),
    db
      .select({ id: users.id, fullName: users.fullName, workerCode: workers.workerCode })
      .from(workers)
      .innerJoin(users, eq(users.id, workers.userId))
      .where(and(eq(workers.status, "active"), isNull(workers.deletedAt)))
      .orderBy(asc(workers.workerCode)),
    db
      .select({
        workerId: attendancePunches.workerId,
        projectId: attendancePunches.projectId,
        punchedAt: attendancePunches.punchedAt,
      })
      .from(attendancePunches)
      .innerJoin(users, eq(users.id, attendancePunches.workerId))
      .innerJoin(workers, eq(workers.userId, attendancePunches.workerId))
      .innerJoin(projects, eq(projects.id, attendancePunches.projectId))
      .where(
        and(
          gte(attendancePunches.punchedAt, monthStart),
          lt(attendancePunches.punchedAt, nextMonthStart),
          isNull(workers.deletedAt),
          isNull(projects.deletedAt),
          projectFilter ? eq(attendancePunches.projectId, projectFilter) : undefined,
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
      .where(
        and(
          gte(attendanceReviews.workDate, monthFirst),
          lte(attendanceReviews.workDate, monthLast),
          projectFilter ? eq(attendanceReviews.projectId, projectFilter) : undefined,
        ),
      )
      .orderBy(asc(attendanceReviews.createdAt)),
  ]);

  let detail: DayDetail = { punches: [], reviews: [] };
  if (selectedDay) {
    const { start, end } = manilaDayRange(selectedDay);
    const [punches, reviews] = await Promise.all([
      db
        .select({
          id: attendancePunches.id,
          workerId: attendancePunches.workerId,
          workerName: users.fullName,
          workerCode: workers.workerCode,
          projectId: attendancePunches.projectId,
          projectName: projects.name,
          projectCode: projects.code,
          kind: attendancePunches.kind,
          source: attendancePunches.source,
          punchedAt: attendancePunches.punchedAt,
          withinGeofence: attendancePunches.withinGeofence,
          distanceM: attendancePunches.distanceM,
          selfie: attendancePunches.selfie,
          note: attendancePunches.note,
        })
        .from(attendancePunches)
        .innerJoin(users, eq(users.id, attendancePunches.workerId))
        .innerJoin(workers, eq(workers.userId, attendancePunches.workerId))
        .innerJoin(projects, eq(projects.id, attendancePunches.projectId))
        .where(
          and(
            gte(attendancePunches.punchedAt, start),
            lt(attendancePunches.punchedAt, end),
            isNull(workers.deletedAt),
            isNull(projects.deletedAt),
            projectFilter ? eq(attendancePunches.projectId, projectFilter) : undefined,
          ),
        )
        .orderBy(desc(attendancePunches.punchedAt)),
      db
        .select({
          workerId: attendanceReviews.workerId,
          projectId: attendanceReviews.projectId,
          status: attendanceReviews.status,
          note: attendanceReviews.note,
          reviewedByName: users.fullName,
          createdAt: attendanceReviews.createdAt,
        })
        .from(attendanceReviews)
        .innerJoin(users, eq(users.id, attendanceReviews.reviewedBy))
        .where(eq(attendanceReviews.workDate, selectedDay))
        .orderBy(asc(attendanceReviews.createdAt)),
    ]);
    detail = { punches, reviews };
  }

  const projectById = new Map(projectOptions.map((p) => [p.id, p]));
  const latestReview = new Map<string, "approved" | "flagged">();
  for (const review of monthReviews) {
    latestReview.set(`${review.workDate}:${review.workerId}:${review.projectId}`, review.status);
  }

  const daySlots = new Map<string, Map<string, { workerId: string; projectId: string }>>();
  for (const punch of monthPunches) {
    const dayKey = manilaDateKey(punch.punchedAt);
    let slots = daySlots.get(dayKey);
    if (!slots) {
      slots = new Map();
      daySlots.set(dayKey, slots);
    }
    slots.set(`${punch.workerId}:${punch.projectId}`, { workerId: punch.workerId, projectId: punch.projectId });
  }

  const summaries = new Map<string, DaySummaryCounts>();
  for (const [dayKey, slots] of daySlots) {
    const workerIds = new Set<string>();
    let approved = 0;
    let pending = 0;
    let flagged = 0;
    let missingSchedule = 0;
    for (const slot of slots.values()) {
      workerIds.add(slot.workerId);
      const status = latestReview.get(`${dayKey}:${slot.workerId}:${slot.projectId}`);
      if (status === "approved") approved++;
      else if (status === "flagged") flagged++;
      else pending++;
      const project = projectById.get(slot.projectId);
      if (project && (!project.shiftStart || !project.shiftEnd)) missingSchedule++;
    }
    summaries.set(dayKey, {
      workers: workerIds.size,
      rows: slots.size,
      approved,
      pending,
      flagged,
      missingSchedule,
    });
  }

  type DayRow = {
    key: string;
    workerId: string;
    workerName: string;
    workerCode: string;
    projectId: string;
    projectName: string;
    projectCode: string;
    punches: PunchLike[];
    review: DayDetail["reviews"][number] | null;
    noteReview: DayDetail["reviews"][number] | null;
    summary: ReturnType<typeof summarizeDay>;
  };

  const rowMap = new Map<string, DayRow>();
  for (const p of detail.punches) {
    const key = `${p.workerId}:${p.projectId}`;
    let row = rowMap.get(key);
    if (!row) {
      row = {
        key,
        workerId: p.workerId,
        workerName: p.workerName,
        workerCode: p.workerCode,
        projectId: p.projectId,
        projectName: p.projectName,
        projectCode: p.projectCode,
        punches: [],
        review: null,
        noteReview: null,
        summary: null,
      };
      rowMap.set(key, row);
    }
    row.punches.push({
      kind: p.kind,
      punchedAt: p.punchedAt,
      withinGeofence: p.withinGeofence,
      source: p.source,
    });
  }
  const reviewMap = new Map<string, DayDetail["reviews"][number]>();
  const noteMap = new Map<string, DayDetail["reviews"][number]>();
  for (const r of detail.reviews) {
    const key = `${r.workerId}:${r.projectId}`;
    reviewMap.set(key, r);
    if (r.note) noteMap.set(key, r);
  }
  const dayRows = [...rowMap.values()]
    .map((row) => ({
      ...row,
      review: reviewMap.get(row.key) ?? null,
      noteReview: noteMap.get(row.key) ?? null,
      summary: selectedDay ? summarizeDay(selectedDay, row.punches) : null,
    }))
    .sort((a, b) => a.workerName.localeCompare(b.workerName) || a.projectCode.localeCompare(b.projectCode));

  const selectedProject = projectOptions.find((p) => p.id === projectFilter);
  const approvedCount = dayRows.filter((row) => row.review?.status === "approved").length;
  const flaggedCount = dayRows.filter((row) => row.review?.status === "flagged").length;
  const pendingCount = dayRows.length - approvedCount - flaggedCount;
  const needsSetup = projectOptions.length === 0 || workerOptions.length === 0;
  const canOpenPayroll = can(user.role, "payroll.read");

  const href = (params: { m?: string; p?: string; d?: string }): string => {
    const query = new URLSearchParams();
    if (params.m) query.set("m", params.m);
    if (params.p) query.set("p", params.p);
    if (params.d) query.set("d", params.d);
    const queryString = query.toString();
    return queryString ? `/app/attendance?${queryString}` : "/app/attendance";
  };

  const manualPunchModal = (idPrefix: string, defaultDate: string) => (
    <Modal
      triggerLabel="Add a missed punch"
      title="Add a missed punch"
      description="Use this only when the kiosk missed a punch or a punch needs fixing. Your name and reason are recorded in the ledger."
    >
      <ActionForm action={createManualPunch} submitLabel="Record manual punch" pendingLabel="Recording..." className="flex flex-col gap-3">
        <div>
          <label htmlFor={`${idPrefix}-worker`} className="field-label">
            Crew member
          </label>
          <select id={`${idPrefix}-worker`} name="workerId" required className="field-input" defaultValue="">
            <option value="" disabled>
              Pick a crew member
            </option>
            {workerOptions.map((w) => (
              <option key={w.id} value={w.id}>
                {w.workerCode} · {w.fullName}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-project`} className="field-label">
            Project
          </label>
          <select id={`${idPrefix}-project`} name="projectId" required className="field-input" defaultValue={projectFilter ?? ""}>
            <option value="" disabled>
              Pick a project
            </option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
                {p.status === "archived" ? " (archived)" : ""}
              </option>
            ))}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={`${idPrefix}-kind`} className="field-label">
              Punch
            </label>
            <select id={`${idPrefix}-kind`} name="kind" required className="field-input" defaultValue="clock_in">
              <option value="clock_in">Clock in</option>
              <option value="clock_out">Clock out</option>
            </select>
          </div>
          <div>
            <label htmlFor={`${idPrefix}-time`} className="field-label">
              Time
            </label>
            <input
              id={`${idPrefix}-time`}
              name="time"
              type="time"
              defaultValue="07:00"
              required
              className="field-input font-mono"
            />
          </div>
        </div>
        <div>
          <label htmlFor={`${idPrefix}-date`} className="field-label">
            Work date
          </label>
          <input
            id={`${idPrefix}-date`}
            name="date"
            type="date"
            defaultValue={defaultDate}
            max={today}
            required
            className="field-input"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-note`} className="field-label">
            Reason
          </label>
          <input
            id={`${idPrefix}-note`}
            name="note"
            required
            minLength={3}
            maxLength={300}
            placeholder="Phone battery died at knock-off"
            className="field-input"
            autoComplete="off"
          />
        </div>
      </ActionForm>
    </Modal>
  );

  const monthLabel = new Intl.DateTimeFormat("en-PH", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(`${monthFirst}T00:00:00Z`),
  );
  const cells = monthCells(month);

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Attendance</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
            {selectedProject ? `${selectedProject.code} ${selectedProject.name}` : "All projects"}. Open a day to
            review hours, approve or flag, and check punches and selfies.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {canAdjust && !needsSetup ? manualPunchModal("mp", selectedDay ?? today) : null}
          {canOpenPayroll ? (
            <Link href="/app/payroll/weekly" className="btn">
              Open weekly sheet
            </Link>
          ) : null}
        </div>
      </header>

      {needsSetup ? (
        <section className="panel p-5">
          <h2 className="font-display text-xl font-semibold tracking-tight">Setup needed first</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Attendance needs at least one active project and one active crew member.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link href="/app/projects" className="btn">
              Manage projects
            </Link>
            <Link href="/app/workers" className="btn">
              Manage crew
            </Link>
          </div>
        </section>
      ) : null}

      <form method="get" action="/app/attendance" className="panel flex flex-wrap items-end gap-3 p-4">
        <input type="hidden" name="m" value={month} />
        <div>
          <label htmlFor="att-project" className="field-label">
            Project
          </label>
          <select id="att-project" name="p" defaultValue={projectFilter ?? ""} className="field-input w-auto max-w-full">
            <option value="">All projects</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} · {p.name}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className="btn btn-ink">
          Apply filter
        </button>
        {projectFilter ? (
          <Link href={href({ m: month })} className="btn">
            Clear project filter
          </Link>
        ) : null}
      </form>

      <section aria-labelledby="calendar-heading" className="panel">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h2 id="calendar-heading" className="font-display text-xl font-semibold tracking-tight">
              {monthLabel}
            </h2>
            <p className="text-sm text-ink-soft">
              Approved days count on the weekly sheet, flagged days do not. Blank days have no punches.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href({ m: shiftMonth(month, -1), p: projectFilter })} className="btn px-3" aria-label="Previous month">
              Previous
            </Link>
            <Link href={href({ m: shiftMonth(month, 1), p: projectFilter })} className="btn px-3" aria-label="Next month">
              Next
            </Link>
            {month !== today.slice(0, 7) ? (
              <Link href={href({ m: today.slice(0, 7), p: projectFilter })} className="btn px-3">
                This month
              </Link>
            ) : null}
          </div>
        </div>

        <div className="overflow-x-auto p-3">
          <div className="min-w-[44rem] overflow-hidden rounded-lg border border-line">
            <div className="grid grid-cols-7 gap-px bg-line">
              {WEEKDAYS.map((weekday) => (
                <div
                  key={weekday}
                  className="bg-paper px-2 py-1.5 text-center text-xs font-semibold text-ink-soft"
                >
                  {weekday}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-px bg-line">
              {cells.map((dayKey, index) => {
                if (!dayKey) return <div key={`blank-${index}`} className="min-h-24 bg-paper" />;
                const counts = summaries.get(dayKey);
                const isToday = dayKey === today;
                const dayHref = href({ m: month, p: projectFilter, d: dayKey });
                const label = counts
                  ? `${formatDate(dayKey)}: ${counts.workers} crew member${counts.workers === 1 ? "" : "s"}, ${counts.approved} approved, ${counts.pending} to review, ${counts.flagged} flagged${counts.missingSchedule > 0 ? ", missing shift times" : ""}`
                  : `${formatDate(dayKey)}: no punches`;
                return (
                  <Link
                    key={dayKey}
                    href={dayHref}
                    aria-label={label}
                    className={`flex min-h-24 flex-col gap-1 p-2 transition-colors duration-150 ${
                      isToday ? "bg-accent/25 hover:bg-accent/40" : "bg-surface hover:bg-paper"
                    }`}
                  >
                    <span className="font-mono text-xs font-semibold">{Number(dayKey.slice(8))}</span>
                    {counts ? (
                      <>
                        <span className="text-xs font-semibold">
                          {counts.workers} crew member{counts.workers === 1 ? "" : "s"}
                        </span>
                        <span className="flex flex-wrap gap-x-2 gap-y-0.5 text-[11px] leading-tight">
                          {counts.approved > 0 ? <span className="text-ok">{counts.approved} approved</span> : null}
                          {counts.pending > 0 ? <span className="text-warn">{counts.pending} to review</span> : null}
                          {counts.flagged > 0 ? <span className="text-danger">{counts.flagged} flagged</span> : null}
                        </span>
                        {counts.missingSchedule > 0 ? (
                          <span className="mt-auto text-[11px] font-medium text-warn">No shift times</span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-[11px] text-ink-soft">No punches</span>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {selectedDay ? (
        <DayModal
          title={formatDate(selectedDay)}
          subtitle={`${selectedProject ? `${selectedProject.code} · ${selectedProject.name}` : "All projects"} · hours = first clock-in to last clock-out`}
          closeHref={href({ m: month, p: projectFilter })}
        >
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <span className="text-ink-soft">
              {dayRows.length} crew member{dayRows.length === 1 ? "" : "s"}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-ok" />
              {approvedCount} approved
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
              {pendingCount} needs review
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-danger" />
              {flaggedCount} flagged
            </span>
            <span className="ml-auto">
              {canAdjust && !needsSetup ? manualPunchModal("mp-day", selectedDay) : null}
            </span>
          </div>

          {dayRows.length === 0 ? (
            <p className="mt-4 text-[15px] text-ink-soft">
              No punches recorded on {formatDate(selectedDay)}
              {selectedProject ? " for this project" : ""}. Crew punches in on the{" "}
              <Link href="/kiosk" className="font-semibold text-accent-dark underline">
                site kiosk tablet
              </Link>
              . Use &ldquo;Add a missed punch&rdquo; for this date if the kiosk missed a punch.
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-line rounded-lg border border-line">
              {dayRows.map((row) => {
                const review = row.review;
                const summary = row.summary;
                const pendingApproval = review?.status !== "approved";
                return (
                  <li key={row.key} className="flex flex-col gap-3 px-4 py-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">
                          {row.workerName}{" "}
                          <span className="font-mono text-xs font-normal text-ink-soft">{row.workerCode}</span>
                        </p>
                        <p className="text-xs text-ink-soft">
                          {row.projectCode} · {row.projectName}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                        <span
                          aria-hidden="true"
                          className={`size-2 rounded-full ${
                            review?.status === "approved"
                              ? "bg-ok"
                              : review?.status === "flagged"
                                ? "bg-danger"
                                : "bg-warn"
                          }`}
                        />
                        {review ? (review.status === "approved" ? "Approved" : "Flagged") : "Needs review"}
                      </span>
                    </div>

                    {summary?.open || (summary && summary.outsideGeofence > 0) || (summary && summary.manualCount > 0) ? (
                      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                        {summary?.open ? <span className="font-medium text-warn">Open shift</span> : null}
                        {summary && summary.outsideGeofence > 0 ? (
                          <span className="font-medium text-danger">{summary.outsideGeofence} outside fence</span>
                        ) : null}
                        {summary && summary.manualCount > 0 ? (
                          <span className="text-ink-soft">{summary.manualCount} manual punch{summary.manualCount === 1 ? "" : "es"}</span>
                        ) : null}
                      </p>
                    ) : null}

                    <dl className="grid grid-cols-3 gap-2 text-sm">
                      <div>
                        <dt className="text-xs text-ink-soft">First in</dt>
                        <dd className="font-medium tabular-nums">
                          {summary?.firstIn ? formatTime(summary.firstIn) : "Not recorded"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink-soft">Last out</dt>
                        <dd className="font-medium tabular-nums">
                          {summary?.lastOut ? formatTime(summary.lastOut) : "Not recorded"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-ink-soft">Hours</dt>
                        <dd className="font-medium tabular-nums">{summary ? summary.hours.toFixed(2) : "0.00"}</dd>
                      </div>
                    </dl>

                    {row.noteReview ? (
                      <p className="text-sm">
                        <span className="text-ink-soft">Note:</span> {row.noteReview.note}{" "}
                        <span className="text-ink-soft">({row.noteReview.reviewedByName})</span>
                      </p>
                    ) : null}

                    {canAdjust ? (
                      <details className="text-sm" open={pendingApproval}>
                        <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent-dark">
                          {pendingApproval ? "Approve or flag this day" : "Change review"}
                        </summary>
                        <div className="mt-1 flex flex-wrap items-end gap-3">
                          <ActionForm
                            action={reviewAttendanceDay}
                            submitLabel="Approve day"
                            pendingLabel="Saving..."
                            submitClassName="btn btn-ink"
                          >
                            <input type="hidden" name="workerId" value={row.workerId} />
                            <input type="hidden" name="projectId" value={row.projectId} />
                            <input type="hidden" name="workDate" value={selectedDay} />
                            <input type="hidden" name="status" value="approved" />
                          </ActionForm>
                          <ActionForm
                            action={reviewAttendanceDay}
                            submitLabel="Flag day"
                            pendingLabel="Saving..."
                            submitClassName="btn btn-danger"
                            className="flex flex-wrap items-end gap-2"
                          >
                            <input type="hidden" name="workerId" value={row.workerId} />
                            <input type="hidden" name="projectId" value={row.projectId} />
                            <input type="hidden" name="workDate" value={selectedDay} />
                            <input type="hidden" name="status" value="flagged" />
                            <div>
                              <label htmlFor={`flag-${row.workerId}-${selectedDay}`} className="field-label">
                                Reason for flag
                              </label>
                              <input
                                id={`flag-${row.workerId}-${selectedDay}`}
                                name="note"
                                required
                                minLength={3}
                                maxLength={200}
                                placeholder="Missing punch-out, wrong site."
                                className="field-input sm:w-72"
                              />
                            </div>
                          </ActionForm>
                        </div>
                      </details>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}

          <section aria-label="Punch history" className="mt-6">
            <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="font-display text-lg font-semibold tracking-tight">Punch history</h3>
              <span className="text-xs text-ink-soft">
                {detail.punches.length} raw punch{detail.punches.length === 1 ? "" : "es"} with time, source, and
                location check
              </span>
            </div>
            {detail.punches.length === 0 ? (
              <p className="text-[15px] text-ink-soft">No punch records for this day.</p>
            ) : (
              <ul className="divide-y divide-line rounded-lg border border-line">
                {detail.punches.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-start gap-3 px-4 py-3">
                    {p.selfie ? (
                      <details className="shrink-0">
                        <summary className="inline-flex min-h-11 cursor-pointer items-center">
                          <Image
                            src={p.selfie}
                            alt={`Selfie of ${p.workerName}`}
                            width={44}
                            height={44}
                            unoptimized
                            className="h-11 w-11 rounded-md border border-line object-cover"
                          />
                        </summary>
                        <Image
                          src={p.selfie}
                          alt={`Selfie of ${p.workerName} at punch time`}
                          width={240}
                          height={240}
                          unoptimized
                          className="mt-2 h-60 w-60 rounded-md border border-line object-cover"
                        />
                      </details>
                    ) : (
                      <span className="inline-flex h-11 shrink-0 items-center text-xs text-ink-soft">Manual</span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px]">
                        <span className="font-semibold">{p.workerName}</span>{" "}
                        <span className="font-mono text-xs text-ink-soft">{p.projectCode}</span>
                      </p>
                      <p className="text-xs text-ink-soft">
                        <span className="font-medium tabular-nums">{formatTime(p.punchedAt)}</span> ·{" "}
                        {p.kind === "clock_in" ? "Clock in" : "Clock out"} · {PUNCH_SOURCE_LABELS[p.source]}
                        {p.distanceM !== null ? ` · ${Math.round(p.distanceM)} m from pin` : ""}
                      </p>
                      {p.note ? <p className="mt-1 text-sm text-ink-soft">Note: {p.note}</p> : null}
                    </div>
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <span
                        aria-hidden="true"
                        className={`size-2 rounded-full ${
                          p.withinGeofence === false ? "bg-danger" : p.withinGeofence === true ? "bg-ok" : "bg-line-strong"
                        }`}
                      />
                      {p.withinGeofence === true
                        ? "Inside fence"
                        : p.withinGeofence === false
                          ? "Outside fence"
                          : "Manual entry"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </DayModal>
      ) : null}
    </div>
  );
}
