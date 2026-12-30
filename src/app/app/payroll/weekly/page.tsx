import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { WeeklyPrintModal } from "@/components/weekly-print-modal";
import { saveWeeklySheet } from "@/lib/actions/payroll";
import { addDays } from "@/lib/attendance";
import { requirePageUser } from "@/lib/auth/session";
import { formatDate, formatTime, peso, todayManila } from "@/lib/format";
import { can } from "@/lib/rbac";
import { loadWeeklySheet, type WeeklySheetData } from "@/lib/weekly-sheet-data";
import { weekStartOf, weekLabel, type WeeklySheetRow } from "@/lib/weekly-sheet";

export const metadata: Metadata = { title: "Weekly payroll" };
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

function minutesLabel(minutes: number): string {
  if (!minutes) return "0m";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours ? `${hours}h ${rest}m` : `${rest}m`;
}

function MoneyInput({
  id,
  name,
  value,
  label,
}: {
  id: string;
  name: string;
  value: number;
  label: string;
}) {
  return (
    <input
      id={id}
      aria-label={label}
      name={name}
      type="number"
      inputMode="decimal"
      min="0"
      step="0.01"
      required
      defaultValue={inputValue(value)}
      className="field-input text-right font-mono"
    />
  );
}

function WorkerCard({ row, editable }: { row: WeeklySheetRow; editable: boolean }) {
  return (
    <article className="panel overflow-hidden">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-4 py-4">
        <div>
          <h2 className="font-display text-xl font-semibold">{row.workerName}</h2>
          <p className="mt-1 font-mono text-xs text-ink-soft">
            {row.workerCode} · base {peso(row.baseRate)} · {row.dtr.length} approved day
            {row.dtr.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="text-right">
          <p className="font-mono text-xs text-ink-soft">TOTAL PAY</p>
          <p className="font-mono text-2xl font-semibold">{peso(row.total)}</p>
        </div>
      </div>

      <dl className="grid gap-3 px-4 py-4 text-sm sm:grid-cols-3 xl:grid-cols-6">
        <div>
          <dt className="font-mono text-[11px] text-ink-soft">BASIC PAY</dt>
          <dd className="font-mono font-semibold">{peso(row.basicPay)}</dd>
        </div>
        <div>
          <dt className="font-mono text-[11px] text-ink-soft">LATE / UNDERTIME</dt>
          <dd className={row.lateUndertimeDeduction > 0 ? "font-mono font-semibold text-danger" : "font-mono font-semibold"}>
            {row.lateUndertimeDeduction > 0 ? `-${peso(row.lateUndertimeDeduction)}` : peso(0)}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[11px] text-ink-soft">OVERTIME</dt>
          <dd className="font-mono font-semibold">
            {peso(row.overtimePay)}
            <span className="block text-[11px] font-normal text-ink-soft">
              {qty(row.overtimeHours)} h × {peso(row.overtimeRate)}
            </span>
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[11px] text-ink-soft">ALLOWANCE</dt>
          <dd className="font-mono font-semibold">{peso(row.allowance)}</dd>
        </div>
        <div>
          <dt className="font-mono text-[11px] text-ink-soft">DEDUCTION</dt>
          <dd className="font-mono font-semibold">
            {row.deduction > 0 ? `-${peso(row.deduction)}` : peso(0)}
          </dd>
        </div>
        <div>
          <dt className="font-mono text-[11px] text-ink-soft">CA / LIQUIDATION</dt>
          <dd className="font-mono font-semibold text-ink-soft">
            {row.caLiquidation > 0 ? peso(row.caLiquidation) : peso(0)}
            <span className="block text-[11px] font-normal">memo only</span>
          </dd>
        </div>
      </dl>

      {editable ? (
        <div className="grid gap-3 border-t border-line bg-paper px-4 py-4 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
          <div>
            <label htmlFor={`ot-${row.workerId}`} className="field-label">
              Overtime hours
            </label>
            <MoneyInput
              id={`ot-${row.workerId}`}
              name={`ot:${row.workerId}`}
              value={row.overtimeHours}
              label={`Overtime hours for ${row.workerName}`}
            />
            <span className="field-help">Manual only. Base ÷ 8 = {peso(row.overtimeRate)} / hour.</span>
          </div>
          <div>
            <label htmlFor={`allowance-${row.workerId}`} className="field-label">
              Allowance (₱)
            </label>
            <MoneyInput
              id={`allowance-${row.workerId}`}
              name={`allowance:${row.workerId}`}
              value={row.allowance}
              label={`Allowance for ${row.workerName}`}
            />
          </div>
          <div>
            <label htmlFor={`deduction-${row.workerId}`} className="field-label">
              Deduction (₱)
            </label>
            <MoneyInput
              id={`deduction-${row.workerId}`}
              name={`deduction:${row.workerId}`}
              value={row.deduction}
              label={`Deduction for ${row.workerName}`}
            />
          </div>
          <div>
            <label htmlFor={`ca-${row.workerId}`} className="field-label">
              CA / liquidation (₱)
            </label>
            <MoneyInput
              id={`ca-${row.workerId}`}
              name={`ca:${row.workerId}`}
              value={row.caLiquidation}
              label={`CA or liquidation for ${row.workerName}`}
            />
            <span className="field-help">Memo only; not added to total.</span>
          </div>
        </div>
      ) : null}

      <details className="group border-t border-line">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-4 py-2 text-sm font-semibold">
          <span>
            Daily DTR <span className="font-normal text-ink-soft">({row.dtr.length} day{row.dtr.length === 1 ? "" : "s"})</span>
          </span>
          <span className="font-mono text-xs font-normal text-ink-soft group-open:hidden">Show details</span>
          <span className="hidden font-mono text-xs font-normal text-ink-soft group-open:inline">Hide details</span>
        </summary>
        <div className="overflow-x-auto border-t border-line">
          <table className="sheet-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Project</th>
                <th>Schedule</th>
                <th>In</th>
                <th>Out</th>
                <th>Late</th>
                <th>Undertime</th>
                <th>Day rate</th>
                <th>Late / UT</th>
                <th>Net day</th>
              </tr>
            </thead>
            <tbody>
              {row.dtr.map((day) => (
                <tr key={`${day.workDate}:${day.projectId}`}>
                  <td className="whitespace-nowrap">{formatDate(day.workDate)}</td>
                  <td>
                    {day.projectName}
                    <span className="block font-mono text-[10px] text-ink-soft">{day.projectCode}</span>
                  </td>
                  <td className="whitespace-nowrap">
                    {day.hasSchedule && day.scheduleLabel ? (
                      day.scheduleLabel
                    ) : (
                      <span className="text-warn">No schedule</span>
                    )}
                  </td>
                  <td className="num">{formatTime(day.firstIn)}</td>
                  <td className="num">{formatTime(day.lastOut)}</td>
                  <td className="num">{minutesLabel(day.lateMinutes)}</td>
                  <td className="num">{minutesLabel(day.undertimeMinutes)}</td>
                  <td className="num">{peso(day.rate)}</td>
                  <td className="num text-danger">
                    {day.deduction > 0 ? `-${peso(day.deduction)}` : peso(0)}
                  </td>
                  <td className="num font-semibold">{peso(day.rate - day.deduction)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </article>
  );
}

function TotalsStrip({ data }: { data: WeeklySheetData }) {
  return (
    <section aria-label="Payroll totals" className="panel grid gap-3 p-4 text-sm sm:grid-cols-3 xl:grid-cols-6">
      <div>
        <p className="font-mono text-[11px] text-ink-soft">WORKERS</p>
        <p className="font-mono text-lg font-semibold">{data.rows.length}</p>
      </div>
      <div>
        <p className="font-mono text-[11px] text-ink-soft">BASIC PAY</p>
        <p className="font-mono text-lg font-semibold">{peso(data.totals.basicPay)}</p>
      </div>
      <div>
        <p className="font-mono text-[11px] text-ink-soft">LATE / UNDERTIME</p>
        <p className="font-mono text-lg font-semibold">
          {data.totals.lateUndertimeDeduction > 0 ? `-${peso(data.totals.lateUndertimeDeduction)}` : peso(0)}
        </p>
      </div>
      <div>
        <p className="font-mono text-[11px] text-ink-soft">OVERTIME</p>
        <p className="font-mono text-lg font-semibold">{peso(data.totals.overtimePay)}</p>
      </div>
      <div>
        <p className="font-mono text-[11px] text-ink-soft">ALLOWANCE / DEDUCTION</p>
        <p className="font-mono text-lg font-semibold">
          {peso(data.totals.allowance - data.totals.deduction)}
        </p>
      </div>
      <div>
        <p className="font-mono text-[11px] text-ink-soft">TOTAL PAY</p>
        <p className="font-mono text-lg font-semibold">{peso(data.totals.total)}</p>
      </div>
    </section>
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
          <h1 className="font-display text-3xl font-semibold">Weekly payroll</h1>
          <p className="mt-1 font-mono text-sm text-ink-soft">{weekLabel(weekStart)}</p>
        </div>
        <p role="alert" className="form-error">
          The weekly preview could not be loaded from the database. Nothing was changed.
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

  const missingSchedules = [
    ...new Map(
      data.rows
        .flatMap((row) => row.dtr)
        .filter((day) => !day.hasSchedule)
        .map((day) => [day.projectId, { id: day.projectId, code: day.projectCode, name: day.projectName }]),
    ).values(),
  ];

  return (
    <div className="flex flex-col gap-6 print:gap-0">
      <header className="print:hidden">
        <h1 className="font-display text-3xl font-semibold">Weekly payroll</h1>
        <p className="mt-1 max-w-4xl text-[15px] text-ink-soft">
          Pick a Sun–Sat week, then generate the live preview from approved attendance. Only workers with approved days
          appear. Rate = worker base daily rate + project onsite premium. Late and undertime are deducted per minute
          against the project or assignment schedule, with no grace period. Overtime is manual at base ÷ 8.
        </p>
      </header>

      <div className="panel flex flex-wrap items-end gap-3 p-4 print:hidden">
        <form method="get" action="/app/payroll/weekly" className="flex flex-wrap items-end gap-3">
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
            Generate preview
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
        <Link href="/app/attendance" className="btn">
          Attendance calendar
        </Link>
        <WeeklyPrintModal
          weekLabel={weekLabel(data.weekStart)}
          rows={data.rows.map((row) => ({
            workerId: row.workerId,
            workerName: row.workerName,
            workerCode: row.workerCode,
            days: row.dtr.length,
            basicPay: row.basicPay,
            lateUndertimeDeduction: row.lateUndertimeDeduction,
            overtimeRate: row.overtimeRate,
            overtimeHours: row.overtimeHours,
            allowance: row.allowance,
            deduction: row.deduction,
            caLiquidation: row.caLiquidation,
            total: row.total,
          }))}
        />
        <p className="w-full font-mono text-xs text-ink-soft">
          This preview is always recalculated live from approved attendance.
        </p>
      </div>

      <section className="panel overflow-hidden print:border-0">
        <div className="border-b border-line px-4 py-4 text-center print:border-b-2 print:border-black">
          <h2 className="font-display text-2xl font-bold tracking-wide uppercase">Weekly Payroll Preview</h2>
          <p className="font-mono text-sm">{weekLabel(data.weekStart)}</p>
          <p className="mt-1 font-mono text-xs text-ink-soft print:hidden">
            {data.rows.length} worker{data.rows.length === 1 ? "" : "s"} with approved attendance
          </p>
        </div>

        {missingSchedules.length > 0 ? (
          <div role="note" className="border-b border-line border-l-4 border-l-warn bg-[#fdf6e3] px-4 py-3 print:hidden">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
              <span className="status-chip shrink-0 self-start" data-tone="warn">
                Needs attention
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">
                  Shift times missing for {missingSchedules.length} project{missingSchedules.length === 1 ? "" : "s"}
                </p>
                <p className="mt-1 text-sm text-ink-soft">
                  Late and undertime are not computed for these projects until shift times are set. Open a project and
                  edit Site details to set shift start, shift end, and break.
                </p>
                <ul className="mt-2 flex flex-wrap gap-2">
                  {missingSchedules.map((project) => (
                    <li key={project.id}>
                      <Link
                        href={`/app/projects/${project.id}`}
                        className="status-chip bg-surface transition-colors duration-150 hover:bg-paper"
                        data-tone="warn"
                      >
                        {project.name} ({project.code})
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ) : null}

        {data.rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[15px] text-ink-soft">
            No approved attendance days for this week.{" "}
            <Link href="/app/attendance" className="font-semibold text-accent-dark underline">
              Approve days on the attendance page
            </Link>{" "}
            first.
          </p>
        ) : canWrite ? (
          <ActionForm
            action={saveWeeklySheet}
            submitLabel="Save edits"
            pendingLabel="Saving..."
            confirmText={
              missingSchedules.length > 0
                ? `Shift times are missing for ${missingSchedules.length} project${missingSchedules.length === 1 ? "" : "s"}, so late and undertime are not computed for them. Save the edits anyway?`
                : undefined
            }
            className="flex flex-col gap-4 p-4 print:p-0"
            submitClassName="btn btn-primary self-start print:hidden"
          >
            <input type="hidden" name="weekStart" value={data.weekStart} />
            <div className="flex flex-col gap-4">
              {data.rows.map((row) => (
                <WorkerCard key={row.workerId} row={row} editable />
              ))}
            </div>
            <TotalsStrip data={data} />
            <p className="text-xs text-ink-soft print:hidden">
              Saving stores the OT, allowance, deduction, and CA adjustments for this week. The preview itself always
              recalculates from current attendance.
            </p>
          </ActionForm>
        ) : (
          <div className="flex flex-col gap-4 p-4 print:p-0">
            {data.rows.map((row) => (
              <WorkerCard key={row.workerId} row={row} editable={false} />
            ))}
            <TotalsStrip data={data} />
          </div>
        )}
      </section>
    </div>
  );
}
