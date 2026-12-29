import type { Metadata } from "next";
import { count, desc, eq, sql } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { createPayrollRun } from "@/lib/actions/payroll";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { payrollItems, payrollRuns, projects } from "@/lib/db/schema";
import { formatDate, formatDateTime, peso, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { PAYROLL_STATUS_LABELS } from "@/lib/validation";

export const metadata: Metadata = { title: "Payroll" };
export const instant = false;

function currentPeriod(): { start: string; end: string } {
  const today = todayManila();
  const [y, m] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ym = `${y}-${String(m).padStart(2, "0")}`;
  return { start: `${ym}-01`, end: `${ym}-${String(lastDay).padStart(2, "0")}` };
}

export default async function PayrollPage() {
  const user = await requirePageUser("payroll.read");
  const canWrite = can(user.role, "payroll.write");
  const period = currentPeriod();

  const [runs, totals, projectOptions] = await Promise.all([
    db
      .select({
        id: payrollRuns.id,
        projectName: projects.name,
        projectCode: projects.code,
        periodStart: payrollRuns.periodStart,
        periodEnd: payrollRuns.periodEnd,
        status: payrollRuns.status,
        createdAt: payrollRuns.createdAt,
      })
      .from(payrollRuns)
      .innerJoin(projects, eq(projects.id, payrollRuns.projectId))
      .orderBy(desc(payrollRuns.createdAt)),
    db
      .select({
        runId: payrollItems.runId,
        net: sql<string>`sum(${payrollItems.netPay})`,
        gross: sql<string>`sum(${payrollItems.grossPay})`,
        workers: count(),
      })
      .from(payrollItems)
      .groupBy(payrollItems.runId),
    db
      .select({ id: projects.id, code: projects.code, name: projects.name, status: projects.status })
      .from(projects)
      .orderBy(desc(projects.status), projects.name),
  ]);

  const totalsByRun = new Map(totals.map((t) => [t.runId, t]));

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Payroll</h1>
          <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
            Payroll runs cover one project using approved attendance and its line items. For the Sun-Sat multi-site
            crew sheet, open the weekly sheet. Drafts can be recalculated; locked runs are permanent.
          </p>
        </div>
        <Link href="/app/payroll/weekly" className="btn btn-ink">
          Weekly sheet
        </Link>
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="runs-heading" className="panel">
          <div className="border-b border-line px-4 py-3">
            <h2 id="runs-heading" className="font-display text-xl font-semibold">
              Payroll runs
            </h2>
            <p className="font-mono text-xs text-ink-soft">{runs.length} run{runs.length === 1 ? "" : "s"}</p>
          </div>
          {runs.length === 0 ? (
            <p className="px-4 py-5 text-[15px] text-ink-soft">
              No payroll runs yet. {canWrite ? "Pick a project and cut-off on the right to prepare a draft." : "An owner or engineer prepares payroll runs."}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {runs.map((run) => {
                const total = totalsByRun.get(run.id);
                return (
                  <li key={run.id}>
                    <Link
                      href={`/app/payroll/${run.id}`}
                      className="flex min-h-11 flex-col gap-2 px-4 py-3 hover:bg-paper sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-lg font-semibold leading-tight">{run.projectName}</span>
                          <span className="font-mono text-xs text-ink-soft">{run.projectCode}</span>
                          <span
                            className="status-chip"
                            data-tone={run.status === "paid" ? "ok" : run.status === "locked" ? "warn" : "muted"}
                          >
                            {PAYROLL_STATUS_LABELS[run.status]}
                          </span>
                        </p>
                        <p className="font-mono text-xs text-ink-soft">
                          {formatDate(run.periodStart)} – {formatDate(run.periodEnd)} · {Number(total?.workers ?? 0)} worker
                          {Number(total?.workers ?? 0) === 1 ? "" : "s"} · prepared {formatDateTime(run.createdAt)}
                        </p>
                      </div>
                      <p className="shrink-0 font-mono text-lg font-semibold">{peso(total?.net ?? 0)}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {canWrite ? (
          <section aria-labelledby="new-run-heading" className="panel p-5">
            <h2 id="new-run-heading" className="font-display text-xl font-semibold">
              Prepare a payroll run
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-soft">
              Creates a draft from attendance in the date range and the project&apos;s active line items. Nothing is
              final until the owner locks it.
            </p>
            {projectOptions.length === 0 ? (
              <p className="text-sm text-ink-soft">Add a project first.</p>
            ) : (
              <ActionForm action={createPayrollRun} submitLabel="Prepare draft" pendingLabel="Computing..." className="flex flex-col gap-3">
                <div>
                  <label htmlFor="pr-project" className="field-label">
                    Project
                  </label>
                  <select id="pr-project" name="projectId" required className="field-input" defaultValue="">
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
                    <label htmlFor="pr-start" className="field-label">
                      Period start
                    </label>
                    <input id="pr-start" name="periodStart" type="date" defaultValue={period.start} required className="field-input font-mono" />
                  </div>
                  <div>
                    <label htmlFor="pr-end" className="field-label">
                      Period end
                    </label>
                    <input id="pr-end" name="periodEnd" type="date" defaultValue={period.end} required className="field-input font-mono" />
                  </div>
                </div>
                <span className="field-help">Up to 35 days per run. Days worked come from first in / last out pairs.</span>
              </ActionForm>
            )}
          </section>
        ) : null}
      </div>
    </div>
  );
}
