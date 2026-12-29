import type { Metadata } from "next";
import { Fragment } from "react";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { PrintButton } from "@/components/print-button";
import { saveWeeklySheet } from "@/lib/actions/payroll";
import { addDays } from "@/lib/attendance";
import { requirePageUser } from "@/lib/auth/session";
import { peso, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { loadWeeklySheet, type WeeklySheetData } from "@/lib/weekly-sheet-data";
import { weekStartOf, weekLabel } from "@/lib/weekly-sheet";

export const metadata: Metadata = { title: "Weekly payroll sheet" };
export const instant = false;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isDateKey(value: string): boolean {
  return DATE_RE.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

function qty(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function inputValue(value: number): string {
  return String(Number(value.toFixed(2)));
}

function SheetInput({
  name,
  value,
  label,
  danger = false,
}: {
  name: string;
  value: number;
  label: string;
  danger?: boolean;
}) {
  return (
    <input
      aria-label={label}
      name={name}
      type="number"
      inputMode="decimal"
      min="0"
      step="0.01"
      required
      defaultValue={inputValue(value)}
      className={danger ? "sheet-input text-danger" : "sheet-input"}
    />
  );
}

function SheetTable({ data, editable }: { data: WeeklySheetData; editable: boolean }) {
  return (
    <table className="sheet-table">
      <thead>
        <tr>
          <th rowSpan={2}>Name</th>
          <th rowSpan={2}>CA / Liquidation</th>
          {data.columns.map((column) => (
            <th key={column.projectId} colSpan={2}>
              {column.onsitePremium > 0 ? "Onsite " : "Offsite "}
              {column.projectName}
              <span className="block font-mono text-[10px] font-normal normal-case">{column.projectCode}</span>
            </th>
          ))}
          <th colSpan={2}>Overtime</th>
          <th rowSpan={2}>Allowance</th>
          <th rowSpan={2}>Deduction</th>
          <th rowSpan={2}>Total</th>
          <th rowSpan={2}>Signature</th>
        </tr>
        <tr>
          {data.columns.map((column) => (
            <Fragment key={column.projectId}>
              <th>Rate</th>
              <th>Days</th>
            </Fragment>
          ))}
          <th>Rate</th>
          <th>Hours</th>
        </tr>
      </thead>
      <tbody>
        {data.rows.map((row) => {
          const sites = new Map(row.sites.map((site) => [site.projectId, site]));
          return (
            <tr key={row.workerId}>
              <th scope="row">
                {row.workerName}
                <span className="block font-mono text-[10px] font-normal text-ink-soft print:hidden">
                  {row.workerCode} · base {peso(row.baseRate)}
                </span>
              </th>
              <td className="num text-danger">
                {editable ? (
                  <SheetInput
                    name={`ca:${row.workerId}`}
                    value={row.caLiquidation}
                    label={`CA or liquidation for ${row.workerName}`}
                    danger
                  />
                ) : row.caLiquidation > 0 ? (
                  peso(row.caLiquidation)
                ) : (
                  ""
                )}
              </td>
              {data.columns.map((column) => {
                const site = sites.get(column.projectId);
                return (
                  <Fragment key={column.projectId}>
                    <td className="num">{site ? peso(site.rate) : ""}</td>
                    <td className="num">{site ? qty(site.days) : ""}</td>
                  </Fragment>
                );
              })}
              <td className="num">{peso(row.overtimeRate)}</td>
              <td className="num">
                {editable ? (
                  <SheetInput
                    name={`ot:${row.workerId}`}
                    value={row.overtimeHours}
                    label={`Overtime hours for ${row.workerName}`}
                  />
                ) : row.overtimeHours > 0 ? (
                  qty(row.overtimeHours)
                ) : (
                  ""
                )}
              </td>
              <td className="num">
                {editable ? (
                  <SheetInput
                    name={`allowance:${row.workerId}`}
                    value={row.allowance}
                    label={`Allowance for ${row.workerName}`}
                  />
                ) : (
                  peso(row.allowance)
                )}
              </td>
              <td className="num">
                {editable ? (
                  <SheetInput
                    name={`deduction:${row.workerId}`}
                    value={row.deduction}
                    label={`Deduction for ${row.workerName}`}
                  />
                ) : row.deduction > 0 ? (
                  `-${peso(row.deduction)}`
                ) : (
                  peso(0)
                )}
              </td>
              <td className="num font-semibold">{peso(row.total)}</td>
              <td className="sheet-signature" />
            </tr>
          );
        })}
      </tbody>
      <tfoot>
        <tr>
          <td>TOTAL</td>
          <td className="num text-danger">{peso(data.totals.caLiquidation)}</td>
          {data.totals.sites.map((site) => (
            <Fragment key={site.projectId}>
              <td className="num">{peso(site.basic)}</td>
              <td className="num">{qty(site.days)}</td>
            </Fragment>
          ))}
          <td className="num">{peso(data.totals.overtimePay)}</td>
          <td className="num">{qty(data.totals.overtimeHours)}</td>
          <td className="num">{peso(data.totals.allowance)}</td>
          <td className="num">{data.totals.deduction > 0 ? `-${peso(data.totals.deduction)}` : peso(0)}</td>
          <td className="num">{peso(data.totals.total)}</td>
          <td className="sheet-signature" />
        </tr>
      </tfoot>
    </table>
  );
}

export default async function WeeklyPayrollSheetPage({
  searchParams,
}: {
  searchParams: Promise<{ start?: string | string[] }>;
}) {
  const user = await requirePageUser("payroll.read");
  const canWrite = can(user.role, "payroll.write");
  const sp = await searchParams;
  const rawStart = Array.isArray(sp.start) ? sp.start[0] : sp.start;
  const weekStart = weekStartOf(rawStart && isDateKey(rawStart) ? rawStart : todayManila());
  let data: WeeklySheetData;
  try {
    data = await loadWeeklySheet(weekStart);
  } catch (error) {
    console.error("Failed to load weekly payroll sheet:", error);
    return (
      <section className="panel flex flex-col gap-4 p-5 sm:p-6">
        <div>
          <h1 className="font-display text-3xl font-semibold">Weekly payroll sheet</h1>
          <p className="mt-1 font-mono text-sm text-ink-soft">{weekLabel(weekStart)}</p>
        </div>
        <p role="alert" className="form-error">
          The weekly sheet could not be loaded from the database. Nothing was changed.
        </p>
        <p className="text-[15px] text-ink-soft">
          Try again. If this keeps happening, check that the database is reachable and its migrations are up to date.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/app/payroll/weekly" className="btn btn-primary">
            Retry
          </Link>
          <Link href="/app" className="btn">
            Back to overview
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="flex flex-col gap-6 print:gap-0">
      <header className="print:hidden">
        <h1 className="font-display text-3xl font-semibold">Weekly payroll sheet</h1>
        <p className="mt-1 max-w-3xl text-[15px] text-ink-soft">
          Sun–Sat crew sheet for approved attendance. Rate = worker base daily rate + project onsite premium. Overtime
          rate = base ÷ 8. Allowance and deduction default from active project line items and can be edited per worker.
          CA / Liquidation is memo only and is not added to the total.
        </p>
      </header>

      <div className="flex flex-wrap items-end gap-3 print:hidden">
        <form method="get" action="/app/payroll/weekly" className="panel flex flex-wrap items-end gap-3 p-4">
          <div>
            <label htmlFor="week-start" className="field-label">
              Week (Sun–Sat)
            </label>
            <input
              id="week-start"
              name="start"
              type="date"
              defaultValue={data.weekStart}
              className="field-input w-auto font-mono"
            />
          </div>
          <button type="submit" className="btn btn-ink">
            View week
          </button>
        </form>
        <Link href={`/app/payroll/weekly?start=${addDays(data.weekStart, -7)}`} className="btn">
          Previous week
        </Link>
        <Link href={`/app/payroll/weekly?start=${addDays(data.weekStart, 7)}`} className="btn">
          Next week
        </Link>
        <Link href="/app/payroll/weekly" className="btn">
          This week
        </Link>
        <PrintButton />
      </div>

      <section className="panel overflow-hidden print:border-0">
        <div className="border-b border-line px-4 py-4 text-center print:border-b-2 print:border-black">
          <h2 className="font-display text-2xl font-bold tracking-wide uppercase">Weekly Payroll Sheet</h2>
          <p className="font-mono text-sm">{weekLabel(data.weekStart)}</p>
        </div>

        {data.rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[15px] text-ink-soft">
            No approved attendance days for this week. Approve days on the attendance page first.
          </p>
        ) : canWrite ? (
          <ActionForm
            action={saveWeeklySheet}
            submitLabel="Save sheet entries"
            pendingLabel="Saving..."
            className="flex flex-col gap-4 p-4 print:p-0"
            submitClassName="btn btn-primary self-start print:hidden"
          >
            <input type="hidden" name="weekStart" value={data.weekStart} />
            <div className="overflow-x-auto print:overflow-visible">
              <SheetTable data={data} editable />
            </div>
            <p className="text-xs text-ink-soft print:hidden">
              Save changes first, then print or save as PDF. The signature column stays blank for wet signing.
            </p>
          </ActionForm>
        ) : (
          <div className="overflow-x-auto p-4 print:overflow-visible print:p-0">
            <SheetTable data={data} editable={false} />
          </div>
        )}
      </section>
    </div>
  );
}
