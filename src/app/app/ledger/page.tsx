import type { Metadata } from "next";
import Link from "next/link";
import { asc, eq } from "drizzle-orm";
import { requirePageUser } from "@/lib/auth/session";
import { verifyAuditChain } from "@/lib/audit-hash";
import { db } from "@/lib/db";
import { auditLog, users } from "@/lib/db/schema";
import { formatDateTime } from "@/lib/format";

export const metadata: Metadata = { title: "Ledger" };
export const instant = false;

const PAGE_LIMIT = 25;

function ledgerHref(page: number): string {
  return page === 1 ? "/app/ledger" : `/app/ledger?page=${page}`;
}

function pageNumbers(current: number, total: number): (number | "ellipsis-start" | "ellipsis-end")[] {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);

  const pages: (number | "ellipsis-start" | "ellipsis-end")[] = [1];
  if (current > 3) pages.push("ellipsis-start");
  for (let page = Math.max(2, current - 1); page <= Math.min(total - 1, current + 1); page++) {
    pages.push(page);
  }
  if (current < total - 2) pages.push("ellipsis-end");
  pages.push(total);
  return pages;
}

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  await requirePageUser("audit.read");
  const sp = await searchParams;

  // shortcut: verifies the whole audit log for integrity on each visit; switch to a stored checkpoint when the log grows past tens of thousands of rows.
  const allRows = await db
    .select({
      seq: auditLog.seq,
      occurredAt: auditLog.occurredAt,
      actorUserId: auditLog.actorUserId,
      actorRole: auditLog.actorRole,
      actorName: users.fullName,
      action: auditLog.action,
      entityType: auditLog.entityType,
      entityId: auditLog.entityId,
      detail: auditLog.detail,
      prevHash: auditLog.prevHash,
      hash: auditLog.hash,
    })
    .from(auditLog)
    .leftJoin(users, eq(users.id, auditLog.actorUserId))
    .orderBy(asc(auditLog.seq));

  const check = verifyAuditChain(
    allRows.map((r) => ({
      seq: r.seq,
      occurredAt: new Date(r.occurredAt),
      actorUserId: r.actorUserId,
      actorRole: r.actorRole,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      detail: (r.detail ?? {}) as Record<string, unknown>,
      prevHash: r.prevHash,
      hash: r.hash,
    })),
  );

  const totalPages = Math.max(1, Math.ceil(allRows.length / PAGE_LIMIT));
  const requestedPage = typeof sp.page === "string" && /^\d+$/.test(sp.page) ? Number(sp.page) : 1;
  const currentPage = Math.min(Math.max(1, requestedPage), totalPages);
  const end = Math.max(0, allRows.length - (currentPage - 1) * PAGE_LIMIT);
  const start = Math.max(0, end - PAGE_LIMIT);
  const shown = allRows.slice(start, end).reverse();

  return (
    <div className="flex flex-col gap-6">
      <header>
        <h1 className="font-display text-3xl font-semibold tracking-tight">Ledger</h1>
        <p className="mt-1 max-w-2xl text-[15px] text-ink-soft">
          Every sensitive action is appended here as a hash-chained record. Records cannot be edited or deleted, and
          any change to an older record breaks every hash after it.
        </p>
      </header>

      <section aria-label="Chain integrity" className="panel p-4 sm:p-5">
        {check.ok ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ok">
              <span aria-hidden="true" className="size-2 rounded-full bg-ok" />
              Chain intact
            </span>
            <p className="text-[15px]">
              <span className="font-mono font-semibold tabular-nums">{check.count}</span> record
              {check.count === 1 ? "" : "s"} verified in order from the genesis block.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-danger">
                <span aria-hidden="true" className="size-2 rounded-full bg-danger" />
                Chain broken
              </span>
              <p className="font-semibold text-danger">Record #{check.brokenAtSeq} does not match its hash.</p>
            </div>
            <p className="text-[15px] text-ink-soft">
              Records from #{check.brokenAtSeq} onward cannot be trusted. Do not release payroll until this is
              investigated.
            </p>
          </div>
        )}
      </section>

      {shown.length === 0 ? (
        <div className="panel p-5">
          <p className="font-semibold">No ledger records yet.</p>
          <p className="mt-1 text-[15px] text-ink-soft">
            Signing in, adding crew members, editing projects, and changing rates all write entries here.
          </p>
        </div>
      ) : (
        <section aria-labelledby="records-heading">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="records-heading" className="font-display text-xl font-semibold tracking-tight">
              Ledger records
            </h2>
            <p className="text-xs text-ink-soft">
              Showing {start + 1} to {end} of {allRows.length} · Page {currentPage} of {totalPages}
            </p>
          </div>
          <ol className="panel divide-y divide-line">
            {shown.map((entry) => {
              const detail = (entry.detail ?? {}) as Record<string, unknown>;
              const hasDetail = Object.keys(detail).length > 0;
              return (
                <li key={entry.seq} className="flex flex-col gap-1 px-4 py-3">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="font-mono text-xs text-ink-soft tabular-nums">
                      #{String(entry.seq).padStart(6, "0")}
                    </span>
                    <span className="font-mono text-sm font-medium">{entry.action}</span>
                    <span className="font-mono text-xs text-ink-soft">
                      {entry.entityType}:{entry.entityId.slice(0, 8)}
                    </span>
                    <span className="ml-auto text-xs text-ink-soft">
                      {formatDateTime(new Date(entry.occurredAt))}
                    </span>
                  </div>
                  <p className="text-sm">
                    <span className="font-semibold">{entry.actorName ?? "System"}</span>{" "}
                    <span className="text-xs text-ink-soft">({entry.actorRole})</span>
                  </p>
                  {hasDetail ? (
                    <details className="text-xs">
                      <summary className="inline-flex min-h-11 cursor-pointer items-center font-medium text-accent-dark">
                        View details
                      </summary>
                      <code className="block break-all rounded-md bg-paper p-2 font-mono text-xs text-ink-soft">
                        {JSON.stringify(detail)}
                      </code>
                    </details>
                  ) : null}
                </li>
              );
            })}
          </ol>

          {totalPages > 1 ? (
            <nav
              aria-label="Ledger pagination"
              className="mt-4 flex flex-wrap items-center justify-between gap-3"
            >
              <p className="font-mono text-xs text-ink-soft">
                Page {currentPage} of {totalPages}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {currentPage > 1 ? (
                  <Link href={ledgerHref(currentPage - 1)} className="btn px-3" aria-label="Previous ledger page">
                    Previous
                  </Link>
                ) : (
                  <span aria-disabled="true" className="btn pointer-events-none px-3 opacity-50">
                    Previous
                  </span>
                )}

                {pageNumbers(currentPage, totalPages).map((page) =>
                  typeof page === "number" ? (
                    <Link
                      key={page}
                      href={ledgerHref(page)}
                      aria-current={page === currentPage ? "page" : undefined}
                      aria-label={`Page ${page}`}
                      className={`btn min-w-11 px-3 ${page === currentPage ? "btn-ink" : ""}`}
                    >
                      {page}
                    </Link>
                  ) : (
                    <span key={page} aria-hidden="true" className="px-1 font-mono text-xs text-ink-soft">
                      ...
                    </span>
                  ),
                )}

                {currentPage < totalPages ? (
                  <Link href={ledgerHref(currentPage + 1)} className="btn px-3" aria-label="Next ledger page">
                    Next
                  </Link>
                ) : (
                  <span aria-disabled="true" className="btn pointer-events-none px-3 opacity-50">
                    Next
                  </span>
                )}
              </div>
            </nav>
          ) : null}
        </section>
      )}
    </div>
  );
}
