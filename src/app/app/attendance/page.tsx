import type { Metadata } from "next";
import { and, asc, desc, eq, gte, isNull, lt } from "drizzle-orm";
import Image from "next/image";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { createManualPunch, reviewAttendanceDay } from "@/lib/actions/attendance";
import { requirePageUser } from "@/lib/auth/session";
import { manilaDayRange, summarizeDay, type PunchLike } from "@/lib/attendance";
import { db } from "@/lib/db";
import { attendancePunches, attendanceReviews, projects, users, workers } from "@/lib/db/schema";
import { formatDate, formatTime, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { PUNCH_SOURCE_LABELS } from "@/lib/validation";

export const metadata: Metadata = { title: "Attendance" };
export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ d?: string | string[]; p?: string | string[] }>;
}) {
  const user = await requirePageUser("attendance.read");
  const canAdjust = can(user.role, "attendance.adjust");
  const sp = await searchParams;
  const rawDate = Array.isArray(sp.d) ? sp.d[0] : sp.d;
  const rawProject = Array.isArray(sp.p) ? sp.p[0] : sp.p;
  const today = todayManila();
  const day = rawDate && DATE_RE.test(rawDate) && !Number.isNaN(Date.parse(`${rawDate}T00:00:00Z`)) ? rawDate : today;
  const projectFilter = rawProject && UUID_RE.test(rawProject) ? rawProject : undefined;

  const { start, end } = manilaDayRange(day);

  const [projectOptions, workerOptions, dayPunches, dayReviews] = await Promise.all([
    db
      .select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status })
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
      .where(eq(attendanceReviews.workDate, day))
      .orderBy(asc(attendanceReviews.createdAt)),
  ]);

  type DayRow = {
    key: string;
    workerId: string;
    workerName: string;
    workerCode: string;
    projectId: string;
    projectName: string;
    projectCode: string;
    punches: PunchLike[];
    review: (typeof dayReviews)[number] | null;
  };

  const rowMap = new Map<string, DayRow>();
  for (const p of dayPunches) {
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
  const reviewMap = new Map<string, (typeof dayReviews)[number]>();
  const noteMap = new Map<string, (typeof dayReviews)[number]>();
  for (const r of dayReviews) {
    const key = `${r.workerId}:${r.projectId}`;
    reviewMap.set(key, r);
    if (r.note) noteMap.set(key, r);
  }
  const rows = [...rowMap.values()]
    .map((row) => ({
      ...row,
      review: reviewMap.get(row.key) ?? null,
      noteReview: noteMap.get(row.key) ?? null,
      summary: summarizeDay(day, row.punches),
    }))
    .sort((a, b) => a.workerName.localeCompare(b.workerName) || a.projectCode.localeCompare(b.projectCode));

  const selectedProject = projectOptions.find((p) => p.id === projectFilter);
  const approvedCount = rows.filter((row) => row.review?.status === "approved").length;
  const flaggedCount = rows.filter((row) => row.review?.status === "flagged").length;
  const pendingCount = rows.length - approvedCount - flaggedCount;
  const needsSetup = projectOptions.length === 0 || workerOptions.length === 0;
  const canOpenPayroll = can(user.role, "payroll.read");

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Attendance</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
            Attendance for {formatDate(day)}
            {selectedProject ? ` · ${selectedProject.code} ${selectedProject.name}` : " · all projects"}. Approve each
            worker&apos;s day so it counts on the weekly sheet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          {canOpenPayroll ? (
            <Link href="/app/payroll/weekly" className="btn">
              Open weekly sheet
            </Link>
          ) : null}
          {day !== today ? (
            <Link href="/app/attendance" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline">
              Back to today
            </Link>
          ) : null}
        </div>
      </header>

      <section aria-label="How attendance works" className="panel grid gap-3 p-4 text-sm sm:grid-cols-3">
        <div className="flex gap-3">
          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center border border-line bg-paper font-mono text-xs font-bold">
            1
          </span>
          <p>
            <span className="font-semibold">Punch at the kiosk.</span> Crew clocks in and out on the paired site tablet,
            with selfie and location.
          </p>
        </div>
        <div className="flex gap-3">
          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center border border-line bg-paper font-mono text-xs font-bold">
            2
          </span>
          <p>
            <span className="font-semibold">Review each day.</span> Approve a worker&apos;s day if the hours are right, or
            flag it with a reason. Only approved days count.
          </p>
        </div>
        <div className="flex gap-3">
          <span aria-hidden className="flex h-7 w-7 shrink-0 items-center justify-center border border-line bg-paper font-mono text-xs font-bold">
            3
          </span>
          <p>
            <span className="font-semibold">Weekly payroll sheet.</span> Approved days appear there automatically. Add
            overtime, allowance, or deduction on that sheet.
          </p>
        </div>
      </section>

      {needsSetup ? (
        <section className="panel p-5">
          <h2 className="font-display text-xl font-semibold">Setup needed first</h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Attendance needs at least one active project and one active worker.
          </p>
          <div className="mt-3 flex flex-wrap gap-3">
            <Link href="/app/projects" className="btn">
              Manage projects
            </Link>
            <Link href="/app/workers" className="btn">
              Manage workers
            </Link>
          </div>
        </section>
      ) : null}

      <form method="get" action="/app/attendance" className="panel flex flex-wrap items-end gap-3 p-4">
        <div>
          <label htmlFor="att-date" className="field-label">
            Work date
          </label>
          <input id="att-date" name="d" type="date" defaultValue={day} max={today} className="field-input w-auto" />
        </div>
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
          View day
        </button>
      </form>

      {rows.length > 0 ? (
        <section aria-label="Day summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="panel p-3">
            <p className="font-mono text-[11px] text-ink-soft">WORKER-DAYS</p>
            <p className="font-display text-2xl font-semibold">{rows.length}</p>
          </div>
          <div className="panel p-3">
            <p className="font-mono text-[11px] text-ink-soft">APPROVED</p>
            <p className="font-display text-2xl font-semibold">{approvedCount}</p>
          </div>
          <div className="panel p-3">
            <p className="font-mono text-[11px] text-ink-soft">NEEDS REVIEW</p>
            <p className="font-display text-2xl font-semibold">{pendingCount}</p>
          </div>
          <div className="panel p-3">
            <p className="font-mono text-[11px] text-ink-soft">FLAGGED</p>
            <p className="font-display text-2xl font-semibold">{flaggedCount}</p>
          </div>
        </section>
      ) : null}

      <section aria-labelledby="dtr-heading" className="panel">
        <div className="border-b border-line px-4 py-3">
          <h2 id="dtr-heading" className="font-display text-xl font-semibold">
            Review days
          </h2>
          <p className="text-sm text-ink-soft">
            One row per worker per project. Hours = first clock-in to last clock-out. Approved = counts on the weekly
            sheet. Flagged = does not count. &ldquo;Needs review&rdquo; is not counted yet.
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-5 text-[15px] text-ink-soft">
            No punches recorded on {formatDate(day)}
            {selectedProject ? " for this project" : ""}. Crew punches in on the{" "}
            <Link href="/kiosk" className="font-semibold text-accent-dark underline">
              site kiosk tablet
            </Link>
            . If the kiosk missed a punch, you can record a manual punch below.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {rows.map((row) => {
              const review = row.review;
              const summary = row.summary;
              const pendingApproval = review?.status !== "approved";
              return (
                <li key={row.key} className="flex flex-col gap-3 px-4 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {row.workerName} <span className="font-mono text-xs font-normal text-ink-soft">{row.workerCode}</span>
                      </p>
                      <p className="font-mono text-xs text-ink-soft">
                        {row.projectCode} · {row.projectName}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {summary?.open ? (
                        <span className="status-chip" data-tone="warn">
                          Open shift
                        </span>
                      ) : null}
                      {summary && summary.outsideGeofence > 0 ? (
                        <span className="status-chip" data-tone="danger">
                          {summary.outsideGeofence} outside fence
                        </span>
                      ) : null}
                      {summary && summary.manualCount > 0 ? (
                        <span className="status-chip" data-tone="muted">
                          {summary.manualCount} manual
                        </span>
                      ) : null}
                      <span
                        className="status-chip"
                        data-tone={review?.status === "approved" ? "ok" : review?.status === "flagged" ? "danger" : "warn"}
                      >
                        {review ? (review.status === "approved" ? "Approved" : "Flagged") : "Needs review"}
                      </span>
                    </div>
                  </div>

                  <dl className="grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <dt className="font-mono text-[11px] text-ink-soft">FIRST IN</dt>
                      <dd className="font-mono">{summary?.firstIn ? formatTime(summary.firstIn) : "—"}</dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[11px] text-ink-soft">LAST OUT</dt>
                      <dd className="font-mono">{summary?.lastOut ? formatTime(summary.lastOut) : "—"}</dd>
                    </div>
                    <div>
                      <dt className="font-mono text-[11px] text-ink-soft">HOURS</dt>
                      <dd className="font-mono">{summary ? summary.hours.toFixed(2) : "0.00"}</dd>
                    </div>
                  </dl>

                  {row.noteReview ? (
                    <p className="text-sm">
                      <span className="text-ink-soft">Note:</span> {row.noteReview.note}{" "}
                      <span className="text-ink-soft">— {row.noteReview.reviewedByName}</span>
                    </p>
                  ) : null}

                  {canAdjust ? (
                    <details className="text-sm" open={pendingApproval}>
                      <summary className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent-dark">
                        {pendingApproval ? "Approve or flag this day" : "Change review"}
                      </summary>
                      <div className="mt-1 flex flex-wrap items-end gap-3">
                        <ActionForm action={reviewAttendanceDay} submitLabel="Approve day" pendingLabel="Saving..." submitClassName="btn btn-ink">
                          <input type="hidden" name="workerId" value={row.workerId} />
                          <input type="hidden" name="projectId" value={row.projectId} />
                          <input type="hidden" name="workDate" value={day} />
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
                          <input type="hidden" name="workDate" value={day} />
                          <input type="hidden" name="status" value="flagged" />
                          <div>
                            <label htmlFor={`flag-${row.workerId}-${day}`} className="field-label">
                              Reason for flag
                            </label>
                            <input
                              id={`flag-${row.workerId}-${day}`}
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
      </section>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <details className="panel">
          <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 px-4 py-3">
            <span>
              <span id="punches-heading" className="font-display text-xl font-semibold">
                Punch history
              </span>
              <span className="block font-mono text-xs text-ink-soft">
                {dayPunches.length} raw punch{dayPunches.length === 1 ? "" : "es"} on {day} · tap to open or close
              </span>
            </span>
            <span className="text-sm text-ink-soft">Selfies, times, and location checks</span>
          </summary>
          <div className="border-t border-line">
            {dayPunches.length === 0 ? (
              <p className="px-4 py-5 text-[15px] text-ink-soft">No punch records for this day.</p>
            ) : (
              <ul className="divide-y divide-line">
                {dayPunches.map((p) => (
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
                            className="h-11 w-11 border border-line object-cover"
                          />
                        </summary>
                        <Image
                          src={p.selfie}
                          alt={`Selfie of ${p.workerName} at punch time`}
                          width={240}
                          height={240}
                          unoptimized
                          className="mt-2 h-60 w-60 border border-line object-cover"
                        />
                      </details>
                    ) : (
                      <span className="status-chip mt-2 shrink-0" data-tone="muted">
                        manual
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px]">
                        <span className="font-semibold">{p.workerName}</span>{" "}
                        <span className="font-mono text-xs text-ink-soft">{p.projectCode}</span>
                      </p>
                      <p className="font-mono text-xs text-ink-soft">
                        {formatTime(p.punchedAt)} · {p.kind === "clock_in" ? "IN" : "OUT"} · {PUNCH_SOURCE_LABELS[p.source]}
                        {p.distanceM !== null ? ` · ${Math.round(p.distanceM)} m from pin` : ""}
                      </p>
                      {p.note ? <p className="mt-1 text-sm text-ink-soft">Note: {p.note}</p> : null}
                    </div>
                    <span
                      className="status-chip"
                      data-tone={p.withinGeofence === false ? "danger" : p.withinGeofence === true ? "ok" : "muted"}
                    >
                      {p.withinGeofence === true ? "inside fence" : p.withinGeofence === false ? "outside fence" : "manual entry"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </details>

        {canAdjust ? (
          <section id="manual-punch" aria-labelledby="manual-punch-heading" className="panel scroll-mt-4 p-5">
            <h2 id="manual-punch-heading" className="font-display text-xl font-semibold">
              Add a missed punch
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-soft">
              Use this only when the kiosk missed a punch or a punch needs fixing. Your name and reason are recorded in
              the ledger.
            </p>
            {needsSetup ? (
              <p className="text-sm text-ink-soft">Add a project and an active worker first.</p>
            ) : (
              <ActionForm action={createManualPunch} submitLabel="Record manual punch" pendingLabel="Recording..." className="flex flex-col gap-3">
                <div>
                  <label htmlFor="mp-worker" className="field-label">
                    Worker
                  </label>
                  <select id="mp-worker" name="workerId" required className="field-input" defaultValue="">
                    <option value="" disabled>
                      Pick a worker
                    </option>
                    {workerOptions.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.workerCode} · {w.fullName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="mp-project" className="field-label">
                    Project
                  </label>
                  <select id="mp-project" name="projectId" required className="field-input" defaultValue={projectFilter ?? ""}>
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
                    <label htmlFor="mp-kind" className="field-label">
                      Punch
                    </label>
                    <select id="mp-kind" name="kind" required className="field-input" defaultValue="clock_in">
                      <option value="clock_in">Clock in</option>
                      <option value="clock_out">Clock out</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mp-time" className="field-label">
                      Time
                    </label>
                    <input id="mp-time" name="time" type="time" defaultValue="07:00" required className="field-input font-mono" />
                  </div>
                </div>
                <div>
                  <label htmlFor="mp-date" className="field-label">
                    Work date
                  </label>
                  <input id="mp-date" name="date" type="date" defaultValue={day} max={today} required className="field-input" />
                </div>
                <div>
                  <label htmlFor="mp-note" className="field-label">
                    Reason
                  </label>
                  <input
                    id="mp-note"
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
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
