import type { Metadata } from "next";
import { count, desc, eq, isNull } from "drizzle-orm";
import Link from "next/link";
import { requirePageUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { auditLog, projectAssignments, projects, users, workers } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";
import { can } from "@/lib/rbac";

export const metadata: Metadata = { title: "Overview" };
export const instant = false;

export default async function DashboardPage() {
  const user = await requirePageUser("dashboard.read");
  const canReadAudit = can(user.role, "audit.read");

  const [[workerCount], [projectCount], [assignmentCount], recent] = await Promise.all([
    db.select({ value: count() }).from(workers).where(eq(workers.status, "active")),
    db.select({ value: count() }).from(projects).where(eq(projects.status, "active")),
    db.select({ value: count() }).from(projectAssignments).where(isNull(projectAssignments.endDate)),
    canReadAudit
      ? db
          .select({
            seq: auditLog.seq,
            occurredAt: auditLog.occurredAt,
            actorName: users.fullName,
            actorRole: auditLog.actorRole,
            action: auditLog.action,
            entityType: auditLog.entityType,
            entityId: auditLog.entityId,
          })
          .from(auditLog)
          .leftJoin(users, eq(users.id, auditLog.actorUserId))
          .orderBy(desc(auditLog.seq))
          .limit(6)
      : Promise.resolve([]),
  ]);

  const activeWorkers = Number(workerCount?.value ?? 0);
  const activeProjects = Number(projectCount?.value ?? 0);
  const openAssignments = Number(assignmentCount?.value ?? 0);
  const isEmpty = activeWorkers === 0 && activeProjects === 0;

  const stats = [
    { label: "Active workers", value: activeWorkers },
    { label: "Active projects", value: activeProjects },
    { label: "Open assignments", value: openAssignments },
  ];

  return (
    <div className="flex flex-col gap-8">
      <header>
        <h1 className="font-display text-3xl font-semibold">Site overview</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
          Live counts from the site records, kept for auditing every change.
        </p>
      </header>

      <section aria-label="Current counts" className="grid gap-px border border-line bg-line sm:grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label} className="bg-surface px-4 py-4">
            <p className="font-mono text-xs text-ink-soft">{stat.label.toUpperCase()}</p>
            <p className="mt-1 font-display text-4xl font-semibold">{stat.value}</p>
          </div>
        ))}
      </section>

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
      ) : null}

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
                <li key={entry.seq} className="flex flex-col gap-0.5 px-4 py-3 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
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
            Open <Link href="/app/workers" className="font-semibold text-accent-dark underline">Workers</Link>,{" "}
            <Link href="/app/projects" className="font-semibold text-accent-dark underline">Projects</Link>, or{" "}
            <Link href="/app/attendance" className="font-semibold text-accent-dark underline">Attendance</Link> to
            review punches, record manual corrections, and approve days for payroll.
          </p>
        </section>
      )}
    </div>
  );
}
