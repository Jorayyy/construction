import type { Metadata } from "next";
import { asc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { createWorker } from "@/lib/actions/workers";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { projectAssignments, users, workers } from "@/lib/db/schema";
import { can } from "@/lib/rbac";
import { todayManila } from "@/lib/format";

export const metadata: Metadata = { title: "Workers" };
export const instant = false;

export default async function WorkersPage() {
  const user = await requirePageUser("workers.read");
  const canWrite = can(user.role, "workers.write");

  const [rows, openAssignments] = await Promise.all([
    db
      .select({
        id: users.id,
        workerCode: workers.workerCode,
        fullName: users.fullName,
        phone: users.phone,
        trade: workers.trade,
        status: workers.status,
      })
      .from(workers)
      .innerJoin(users, eq(users.id, workers.userId))
      .orderBy(asc(workers.workerCode)),
    db
      .select({ workerId: projectAssignments.workerId })
      .from(projectAssignments)
      .where(isNull(projectAssignments.endDate)),
  ]);

  const openCounts = new Map<string, number>();
  for (const row of openAssignments) {
    openCounts.set(row.workerId, (openCounts.get(row.workerId) ?? 0) + 1);
  }
  const activeCount = rows.filter((r) => r.status === "active").length;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-semibold">Workers</h1>
          <p className="mt-1 font-mono text-sm text-ink-soft">
            {activeCount} active / {rows.length} total
          </p>
        </div>
        {canWrite ? (
          <a href="#add-worker" className="btn btn-primary">
            Add worker
          </a>
        ) : null}
      </header>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section aria-labelledby="roster-heading">
          <h2 id="roster-heading" className="sr-only">
            Worker roster
          </h2>
          {rows.length === 0 ? (
            <div className="panel p-5">
              <p className="font-semibold">No workers on the roster yet.</p>
              <p className="mt-1 text-[15px] text-ink-soft">
                {canWrite
                  ? "Use the Add worker form to register the first worker and set their 6-digit PIN."
                  : "An owner or engineer adds workers. Their records will appear here."}
              </p>
            </div>
          ) : (
            <ul className="panel divide-y divide-line">
              {rows.map((worker) => {
                const open = openCounts.get(worker.id) ?? 0;
                return (
                  <li key={worker.id}>
                    <Link
                      href={`/app/workers/${worker.id}`}
                      className="flex min-h-11 flex-col gap-1 px-4 py-3 hover:bg-paper sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                    >
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2">
                          <span className="font-display text-lg font-semibold leading-tight">
                            {worker.fullName}
                          </span>
                          <span className="font-mono text-xs text-ink-soft">{worker.workerCode}</span>
                        </p>
                        <p className="text-sm text-ink-soft">
                          {worker.trade || "Trade not set"} · {worker.phone}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="font-mono text-xs text-ink-soft">
                          {open} open assignment{open === 1 ? "" : "s"}
                        </span>
                        <span
                          className="status-chip"
                          data-tone={worker.status === "active" ? "ok" : "muted"}
                        >
                          {worker.status}
                        </span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {canWrite ? (
          <section id="add-worker" aria-labelledby="add-worker-heading" className="panel scroll-mt-4 p-5">
            <h2 id="add-worker-heading" className="font-display text-xl font-semibold">
              Add worker
            </h2>
            <p className="mt-1 mb-4 text-sm text-ink-soft">
              The worker uses their mobile number and PIN at the site kiosk, and their name and PIN on the payslip page.
            </p>
            <ActionForm action={createWorker} submitLabel="Add worker" pendingLabel="Adding..." className="flex flex-col gap-4">
              <div>
                <label htmlFor="worker-fullName" className="field-label">
                  Full name
                </label>
                <input id="worker-fullName" name="fullName" required className="field-input" autoComplete="off" />
              </div>
              <div>
                <label htmlFor="worker-phone" className="field-label">
                  Mobile number
                </label>
                <input
                  id="worker-phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  className="field-input"
                  placeholder="09171234567"
                  autoComplete="off"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="worker-code" className="field-label">
                    Worker code
                  </label>
                  <input
                    id="worker-code"
                    name="workerCode"
                    required
                    className="field-input"
                    placeholder="W-001"
                    autoComplete="off"
                  />
                </div>
                <div>
                  <label htmlFor="worker-pin" className="field-label">
                    6-digit PIN
                  </label>
                  <input
                    id="worker-pin"
                    name="pin"
                    type="text"
                    inputMode="numeric"
                    pattern="\d{6}"
                    maxLength={6}
                    required
                    className="field-input font-mono"
                    placeholder="••••••"
                    autoComplete="off"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="worker-trade" className="field-label">
                  Trade or role <span className="font-normal">(optional)</span>
                </label>
                <input
                  id="worker-trade"
                  name="trade"
                  className="field-input"
                  placeholder="Mason, carpenter, helper"
                  autoComplete="off"
                />
              </div>
              <div>
                <label htmlFor="worker-dateHired" className="field-label">
                  Date hired <span className="font-normal">(optional)</span>
                </label>
                <input
                  id="worker-dateHired"
                  name="dateHired"
                  type="date"
                  defaultValue={todayManila()}
                  className="field-input"
                />
                <span className="field-help">The PIN works at the kiosk and on the payslip page. Details can be changed later on the worker page.</span>
              </div>
              <div>
                <label htmlFor="worker-baseRate" className="field-label">
                  Base daily rate
                </label>
                <input
                  id="worker-baseRate"
                  name="baseRate"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  required
                  className="field-input font-mono"
                  placeholder="650"
                />
                <span className="field-help">The weekly sheet adds each project&apos;s onsite premium to this rate.</span>
              </div>
            </ActionForm>
          </section>
        ) : null}
      </div>
    </div>
  );
}
