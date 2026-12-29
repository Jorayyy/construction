import type { Metadata } from "next";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { redirect } from "next/navigation";
import { logoutAction } from "@/lib/actions/auth";
import { PayLineList } from "@/components/pay-lines";
import { PwaRegister } from "@/components/pwa-register";
import { WorkerPunch } from "@/components/worker-punch";
import { homeFor, requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { attendancePunches, payrollItems, payrollRuns, projectAssignments, projects, users, workers } from "@/lib/db/schema";
import { formatDate, formatDateTime, peso } from "@/lib/format";
import { PAYROLL_STATUS_LABELS, PUNCH_SOURCE_LABELS } from "@/lib/validation";

export const metadata: Metadata = { title: "My site record" };
export const instant = false;

export default async function MyPage() {
  const user = await requirePageUser();
  if (user.role !== "worker") redirect(homeFor(user.role));

  const [worker] = await db
    .select({
      workerCode: workers.workerCode,
      trade: workers.trade,
      dateHired: workers.dateHired,
      status: workers.status,
      fullName: users.fullName,
      phone: users.phone,
    })
    .from(workers)
    .innerJoin(users, eq(users.id, workers.userId))
    .where(eq(workers.userId, user.id))
    .limit(1);

  const [assignments, recentPunches, payslips] = await Promise.all([
    db
      .select({
        id: projectAssignments.id,
        projectId: projects.id,
        projectName: projects.name,
        projectCode: projects.code,
        projectStatus: projects.status,
        locationText: projects.locationText,
        dailyRate: projectAssignments.dailyRate,
        startDate: projectAssignments.startDate,
        endDate: projectAssignments.endDate,
      })
      .from(projectAssignments)
      .innerJoin(projects, eq(projects.id, projectAssignments.projectId))
      .where(eq(projectAssignments.workerId, user.id))
      .orderBy(asc(projects.name)),
    db
      .select({
        id: attendancePunches.id,
        kind: attendancePunches.kind,
        punchedAt: attendancePunches.punchedAt,
        source: attendancePunches.source,
        withinGeofence: attendancePunches.withinGeofence,
        projectName: projects.name,
        projectCode: projects.code,
      })
      .from(attendancePunches)
      .innerJoin(projects, eq(projects.id, attendancePunches.projectId))
      .where(eq(attendancePunches.workerId, user.id))
      .orderBy(desc(attendancePunches.punchedAt))
      .limit(12),
    db
      .select({
        id: payrollItems.id,
        workerName: payrollItems.workerName,
        daysWorked: payrollItems.daysWorked,
        hoursWorked: payrollItems.hoursWorked,
        basicPay: payrollItems.basicPay,
        lines: payrollItems.lines,
        grossPay: payrollItems.grossPay,
        totalDeductions: payrollItems.totalDeductions,
        netPay: payrollItems.netPay,
        periodStart: payrollRuns.periodStart,
        periodEnd: payrollRuns.periodEnd,
        status: payrollRuns.status,
        projectName: projects.name,
        projectCode: projects.code,
      })
      .from(payrollItems)
      .innerJoin(payrollRuns, eq(payrollRuns.id, payrollItems.runId))
      .innerJoin(projects, eq(projects.id, payrollRuns.projectId))
      .where(and(eq(payrollItems.workerId, user.id), inArray(payrollRuns.status, ["locked", "paid"])))
      .orderBy(desc(payrollRuns.periodStart))
      .limit(12),
  ]);

  const open = assignments.filter((a) => !a.endDate);
  const punchProjects = open
    .filter((a) => a.projectStatus === "active")
    .map((a) => ({ id: a.projectId, code: a.projectCode, name: a.projectName }));

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="bg-ink text-white">
        <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-4 px-4 py-3">
          <p className="font-display text-xl font-bold tracking-wide">SITE OFFICE</p>
          <form action={logoutAction}>
            <button
              type="submit"
              className="btn border-[#3a4b57] bg-transparent px-3 text-white hover:bg-[#1f3444]"
            >
              Sign out
            </button>
          </form>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-6">
        <header>
          <h1 className="font-display text-3xl font-semibold">{worker?.fullName ?? user.fullName}</h1>
          <p className="mt-1 font-mono text-sm text-ink-soft">
            {worker?.workerCode ?? "No worker code"} · {worker?.phone ?? ""}
          </p>
        </header>

        <section aria-labelledby="my-record-heading" className="panel p-5">
          <h2 id="my-record-heading" className="font-display text-xl font-semibold">
            My record
          </h2>
          <dl className="mt-3 grid gap-x-6 gap-y-3 text-[15px] sm:grid-cols-2">
            <div>
              <dt className="font-mono text-xs text-ink-soft">TRADE</dt>
              <dd>{worker?.trade || "Not set"}</dd>
            </div>
            <div>
              <dt className="font-mono text-xs text-ink-soft">DATE HIRED</dt>
              <dd>{worker?.dateHired ? formatDate(worker.dateHired) : "Not set"}</dd>
            </div>
            <div>
              <dt className="font-mono text-xs text-ink-soft">STATUS</dt>
              <dd>{worker?.status ?? "Unknown"}</dd>
            </div>
          </dl>
          <p className="mt-4 text-sm text-ink-soft">
            See the site engineer if any detail here is wrong. Only they can change it.
          </p>
        </section>

        <section aria-labelledby="my-projects-heading" className="panel">
          <div className="border-b border-line px-4 py-3">
            <h2 id="my-projects-heading" className="font-display text-xl font-semibold">
              My projects
            </h2>
          </div>
          {open.length === 0 ? (
            <p className="px-4 py-5 text-[15px] text-ink-soft">
              You are not assigned to a project yet. The engineer assigns workers to a site.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {open.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="font-semibold">{a.projectName}</p>
                    <p className="font-mono text-xs text-ink-soft">
                      {a.projectCode} · since {formatDate(a.startDate)}
                    </p>
                  </div>
                  <p className="font-mono text-sm">{peso(a.dailyRate)} / day</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="punch-heading" className="panel p-5">
          <h2 id="punch-heading" className="font-display text-xl font-semibold">
            Punch for attendance
          </h2>
          <p className="mt-1 mb-4 text-sm text-ink-soft">
            Take a selfie on site. Punches outside your project geofence are rejected. If you lose signal, the punch
            is saved on this phone and synced later.
          </p>
          <WorkerPunch projects={punchProjects} />
        </section>

        <section aria-labelledby="recent-punches-heading" className="panel">
          <div className="border-b border-line px-4 py-3">
            <h2 id="recent-punches-heading" className="font-display text-xl font-semibold">
              My recent punches
            </h2>
          </div>
          {recentPunches.length === 0 ? (
            <p className="px-4 py-5 text-[15px] text-ink-soft">No punches recorded yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {recentPunches.map((p) => (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="text-[15px] font-semibold">
                      {p.kind === "clock_in" ? "Clock in" : "Clock out"}{" "}
                      <span className="font-mono text-xs font-normal text-ink-soft">{p.projectCode}</span>
                    </p>
                    <p className="font-mono text-xs text-ink-soft">
                      {formatDateTime(p.punchedAt)} · {PUNCH_SOURCE_LABELS[p.source]}
                    </p>
                  </div>
                  <span
                    className="status-chip"
                    data-tone={p.withinGeofence === false ? "danger" : p.source === "manual" ? "muted" : "ok"}
                  >
                    {p.source === "manual" ? "manual entry" : p.withinGeofence === false ? "outside fence" : "inside fence"}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="payslips-heading" className="panel">
          <div className="border-b border-line px-4 py-3">
            <h2 id="payslips-heading" className="font-display text-xl font-semibold">
              My payslips
            </h2>
            <p className="text-sm text-ink-soft">Locked payroll runs shared by the office.</p>
          </div>
          {payslips.length === 0 ? (
            <p className="px-4 py-5 text-[15px] text-ink-soft">No payslips yet.</p>
          ) : (
            <ul className="divide-y divide-line">
              {payslips.map((slip) => (
                <li key={slip.id} className="px-4 py-3">
                  <details>
                    <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2">
                      <span>
                        <span className="font-semibold">{slip.projectName}</span>{" "}
                        <span className="font-mono text-xs text-ink-soft">{slip.projectCode}</span>
                        <span className="block font-mono text-xs text-ink-soft">
                          {formatDate(slip.periodStart)} – {formatDate(slip.periodEnd)}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="status-chip" data-tone={slip.status === "paid" ? "ok" : "warn"}>
                          {PAYROLL_STATUS_LABELS[slip.status]}
                        </span>
                        <span className="font-mono text-lg font-semibold">{peso(slip.netPay)}</span>
                      </span>
                    </summary>
                    <div className="mt-2 flex flex-col gap-2 border-t border-line pt-3 text-sm">
                      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                        <div>
                          <dt className="font-mono text-[11px] text-ink-soft">DAYS</dt>
                          <dd className="font-mono">{Number(slip.daysWorked).toFixed(2)}</dd>
                        </div>
                        <div>
                          <dt className="font-mono text-[11px] text-ink-soft">HOURS</dt>
                          <dd className="font-mono">{Number(slip.hoursWorked).toFixed(2)}</dd>
                        </div>
                        <div>
                          <dt className="font-mono text-[11px] text-ink-soft">BASIC</dt>
                          <dd className="font-mono">{peso(slip.basicPay)}</dd>
                        </div>
                        <div>
                          <dt className="font-mono text-[11px] text-ink-soft">GROSS</dt>
                          <dd className="font-mono">{peso(slip.grossPay)}</dd>
                        </div>
                      </dl>
                      <PayLineList lines={slip.lines} />
                      <p className="flex flex-wrap justify-between gap-2 border-t border-line pt-2 font-semibold">
                        <span>Net pay</span>
                        <span className="font-mono">{peso(slip.netPay)}</span>
                      </p>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>
      <PwaRegister />
    </div>
  );
}
