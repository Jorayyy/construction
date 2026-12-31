import type { Metadata } from "next";
import { asc, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { PayLineList } from "@/components/pay-lines";
import { deletePayrollRun, lockPayrollRun, markPayrollPaid, recalculatePayrollRun } from "@/lib/actions/payroll";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { payrollItems, payrollRuns, projects } from "@/lib/db/schema";
import { formatDate, formatDateTime, peso } from "@/lib/format";
import { can } from "@/lib/rbac";
import { PAYROLL_STATUS_LABELS } from "@/lib/validation";

export const instant = false;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: UUID_RE.test(id) ? "Payroll run" : "Payroll" };
}

export default async function PayrollRunPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePageUser("payroll.read");
  const { id } = await params;
  if (!UUID_RE.test(id)) notFound();

  const [run] = await db
    .select({
      id: payrollRuns.id,
      periodStart: payrollRuns.periodStart,
      periodEnd: payrollRuns.periodEnd,
      status: payrollRuns.status,
      createdAt: payrollRuns.createdAt,
      lockedAt: payrollRuns.lockedAt,
      paidAt: payrollRuns.paidAt,
      projectName: projects.name,
      projectCode: projects.code,
    })
    .from(payrollRuns)
    .innerJoin(projects, eq(projects.id, payrollRuns.projectId))
    .where(eq(payrollRuns.id, id))
    .limit(1);
  if (!run) notFound();

  const items = await db
    .select()
    .from(payrollItems)
    .where(eq(payrollItems.runId, run.id))
    .orderBy(asc(payrollItems.workerCode));

  const canLock = can(user.role, "payroll.lock");
  const canWrite = can(user.role, "payroll.write");
  const totals = items.reduce(
    (acc, item) => ({
      gross: acc.gross + Number(item.grossPay),
      deductions: acc.deductions + Number(item.totalDeductions),
      net: acc.net + Number(item.netPay),
    }),
    { gross: 0, deductions: 0, net: 0 },
  );

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link href="/app/payroll/weekly" className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-dark underline">
          Back to weekly sheet
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="font-display text-3xl font-semibold">
            {run.projectName} payroll
          </h1>
          <span
            className="status-chip"
            data-tone={run.status === "paid" ? "ok" : run.status === "locked" ? "warn" : "muted"}
          >
            {PAYROLL_STATUS_LABELS[run.status]}
          </span>
        </div>
        <p className="mt-1 font-mono text-sm text-ink-soft">
          {run.projectCode} · {formatDate(run.periodStart)} – {formatDate(run.periodEnd)} · prepared {formatDateTime(run.createdAt)}
          {run.lockedAt ? ` · locked ${formatDateTime(run.lockedAt)}` : ""}
          {run.paidAt ? ` · paid ${formatDateTime(run.paidAt)}` : ""}
        </p>
      </div>

      <section aria-label="Payroll totals" className="grid gap-px border border-line bg-line sm:grid-cols-4">
        <div className="bg-surface px-4 py-4">
          <p className="font-mono text-xs text-ink-soft">CREW MEMBERS</p>
          <p className="mt-1 font-display text-3xl font-semibold">{items.length}</p>
        </div>
        <div className="bg-surface px-4 py-4">
          <p className="font-mono text-xs text-ink-soft">GROSS PAY</p>
          <p className="mt-1 font-display text-3xl font-semibold">{peso(totals.gross)}</p>
        </div>
        <div className="bg-surface px-4 py-4">
          <p className="font-mono text-xs text-ink-soft">DEDUCTIONS</p>
          <p className="mt-1 font-display text-3xl font-semibold">{peso(totals.deductions)}</p>
        </div>
        <div className="bg-surface px-4 py-4">
          <p className="font-mono text-xs text-ink-soft">NET PAY</p>
          <p className="mt-1 font-display text-3xl font-semibold">{peso(totals.net)}</p>
        </div>
      </section>

      <section aria-labelledby="run-actions-heading" className="panel p-5">
        <h2 id="run-actions-heading" className="font-display text-xl font-semibold">
          Run actions
        </h2>
        {run.status === "draft" ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-ink-soft">
              Draft items were computed from attendance on the dates above. Recalculate after adding or fixing punches.
              Locking freezes the figures and shares payslips with crew members; only the owner can lock.
            </p>
            <div className="flex flex-wrap items-start gap-3">
              {canWrite ? (
                <ActionForm
                  action={recalculatePayrollRun}
                  submitLabel="Recalculate from attendance"
                  pendingLabel="Recalculating..."
                  submitClassName="btn"
                  confirmText="Replace the draft items with fresh calculations from current attendance?"
                >
                  <input type="hidden" name="runId" value={run.id} />
                </ActionForm>
              ) : null}
              {canWrite ? (
                <ActionForm
                  action={deletePayrollRun}
                  submitLabel="Delete draft"
                  pendingLabel="Deleting..."
                  submitClassName="btn btn-danger"
                  confirmText="Delete this draft payroll run? This cannot be undone."
                >
                  <input type="hidden" name="runId" value={run.id} />
                </ActionForm>
              ) : null}
              {canLock ? (
                <ActionForm
                  action={lockPayrollRun}
                  submitLabel="Lock payroll"
                  pendingLabel="Locking..."
                  submitClassName="btn btn-primary"
                  confirmText="Lock this payroll? Items become permanent and crew members will see their payslips."
                >
                  <input type="hidden" name="runId" value={run.id} />
                </ActionForm>
              ) : (
                <p className="text-sm text-ink-soft">Only the owner can lock or mark payroll paid.</p>
              )}
            </div>
          </div>
        ) : run.status === "locked" ? (
          <div className="mt-3 flex flex-col gap-3">
            <p className="text-sm text-ink-soft">
              This run is locked and can no longer be recalculated. Crew members can see their payslips.
            </p>
            {canLock ? (
              <ActionForm
                action={markPayrollPaid}
                submitLabel="Mark as paid"
                pendingLabel="Saving..."
                submitClassName="btn btn-ink"
                confirmText="Mark this payroll run as paid?"
              >
                <input type="hidden" name="runId" value={run.id} />
              </ActionForm>
            ) : (
              <p className="text-sm text-ink-soft">Only the owner can mark payroll paid.</p>
            )}
          </div>
        ) : (
          <p className="mt-3 text-sm text-ink-soft">
            Paid{run.paidAt ? ` on ${formatDateTime(run.paidAt)}` : ""}. This run is final.
          </p>
        )}
      </section>

      <section aria-labelledby="items-heading" className="panel">
        <div className="border-b border-line px-4 py-3">
          <h2 id="items-heading" className="font-display text-xl font-semibold">
            Payslips in this run
          </h2>
          <p className="text-sm text-ink-soft">
            Days worked = approved days with a first clock-in and last clock-out. Hours = sum of those spans. Basic pay = days ×
            daily rate snapshot.
          </p>
        </div>
        {items.length === 0 ? (
          <p className="px-4 py-5 text-[15px] text-ink-soft">
            No crew members had assignments overlapping this period. Assign crew members on the project page, then recalculate.
          </p>
        ) : (
          <ul className="divide-y divide-line">
            {items.map((item) => (
              <li key={item.id} className="px-4 py-3">
                <details>
                  <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2">
                    <span>
                      <span className="font-semibold">{item.workerName}</span>{" "}
                      <span className="font-mono text-xs text-ink-soft">{item.workerCode}</span>
                      <span className="block font-mono text-xs text-ink-soft">
                        {Number(item.daysWorked).toFixed(2)} days · {Number(item.hoursWorked).toFixed(2)} hrs · {peso(item.dailyRate)}/day
                      </span>
                    </span>
                    <span className="font-mono text-lg font-semibold">{peso(item.netPay)}</span>
                  </summary>
                  <div className="mt-2 flex flex-col gap-3 border-t border-line pt-3 text-sm">
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4">
                      <div>
                        <dt className="font-mono text-[11px] text-ink-soft">BASIC PAY</dt>
                        <dd className="font-mono">{peso(item.basicPay)}</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-ink-soft">GROSS</dt>
                        <dd className="font-mono">{peso(item.grossPay)}</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-ink-soft">DEDUCTIONS</dt>
                        <dd className="font-mono">−{peso(item.totalDeductions)}</dd>
                      </div>
                      <div>
                        <dt className="font-mono text-[11px] text-ink-soft">NET PAY</dt>
                        <dd className="font-mono font-semibold">{peso(item.netPay)}</dd>
                      </div>
                    </dl>
                    <PayLineList lines={item.lines} />
                  </div>
                </details>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
