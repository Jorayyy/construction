import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { WeekPicker } from "@/components/week-picker";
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
      className="field-input text-right tabular-nums"
    />
  );
}

function WorkerCard({ row, editable }: { row: WeeklySheetRow; editable: boolean }) {
  const projects = [
    ...new Map(row.dtr.map((day) => [day.projectId, { code: day.projectCode, name: day.projectName }])).values(),
  ];
  return (
    <article className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-semibold leading-tight tracking-tight">{row.workerName}</h3>
          <p className="mt-0.5 text-xs text-ink-soft">
            <span className="font-mono">{row.workerCode}</span> · base {peso(row.baseRate)} · {row.dtr.length} approved
            day{row.dtr.length === 1 ? "" : "s"}
          </p>
          {projects.length > 0 ? (
            <p className="mt-0.5 text-xs text-ink-soft">
              Project{projects.length === 1 ? "" : "s"}:{" "}
              {projects.map((project) => `${project.name} (${project.code})`).join(", ")}
            </p>
          ) : null}
        </div>
        <div className="text-right">
          <p className="text-xs text-ink-soft">Total pay</p>
          <p className="font-display text-2xl font-semibold leading-tight tabular-nums">{peso(row.total)}</p>
        </div>
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3 xl:grid-cols-6">
        <div>
          <dt className="text-xs text-ink-soft">Basic pay</dt>
          <dd className="font-medium tabular-nums">{peso(row.basicPay)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">Late / undertime</dt>
          <dd
            className={
              row.lateUndertimeDeduction > 0
                ? "font-medium tabular-nums text-danger"
                : "font-medium tabular-nums"
            }
          >
            {row.lateUndertimeDeduction > 0 ? `-${peso(row.lateUndertimeDeduction)}` : peso(0)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">Overtime</dt>
          <dd className="font-medium tabular-nums">
            {peso(row.overtimePay)}
            <span className="block text-xs font-normal text-ink-soft">
              {qty(row.overtimeHours)} h × {peso(row.overtimeRate)}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">Allowance</dt>
          <dd className="font-medium tabular-nums">{peso(row.allowance)}</dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">Deduction</dt>
          <dd className="font-medium tabular-nums">
            {row.deduction > 0 ? `-${peso(row.deduction)}` : peso(0)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-ink-soft">CA / liquidation</dt>
          <dd className="font-medium tabular-nums text-ink-soft">
            {row.caLiquidation > 0 ? peso(row.caLiquidation) : peso(0)}
            <span className="block text-xs font-normal">Memo only</span>
          </dd>
        </div>
      </dl>

      {editable ? (
        <div className="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2 xl:grid-cols-4 print:hidden">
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
            <span className="field-help">Entered manually. Base ÷ 8 = {peso(row.overtimeRate)} / hour.</span>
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
            <span className="field-help">Memo only, not added to total.</span>
          </div>
        </div>
      ) : null}

      <details className="group mt-3 border-t border-line pt-1">
        <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 py-2 text-sm font-semibold">
          <span>
            Daily DTR{" "}
            <span className="font-normal text-ink-soft">
              ({row.dtr.length} day{row.dtr.length === 1 ? "" : "s"})
            </span>
          </span>
          <span className="text-xs font-normal text-ink-soft group-open:hidden">Show</span>
          <span className="hidden text-xs font-normal text-ink-soft group-open:inline">Hide</span>
        </summary>
        <div className="mt-1 overflow-x-auto rounded-lg border border-line">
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
    <section
      aria-label="Payroll totals"
      className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4 text-sm sm:grid-cols-3 xl:grid-cols-6"
    >
      <div>
        <p className="text-xs text-ink-soft">Crew members</p>
        <p className="font-display text-lg font-semibold tabular-nums">{data.rows.length}</p>
      </div>
      <div>
        <p className="text-xs text-ink-soft">Basic pay</p>
        <p className="font-display text-lg font-semibold tabular-nums">{peso(data.totals.basicPay)}</p>
      </div>
      <div>
        <p className="text-xs text-ink-soft">Late / undertime</p>
        <p className="font-display text-lg font-semibold tabular-nums">
          {data.totals.lateUndertimeDeduction > 0 ? `-${peso(data.totals.lateUndertimeDeduction)}` : peso(0)}
        </p>
      </div>
      <div>
        <p className="text-xs text-ink-soft">Overtime</p>
        <p className="font-display text-lg font-semibold tabular-nums">{peso(data.totals.overtimePay)}</p>
      </div>
      <div>
        <p className="text-xs text-ink-soft">Allowance / deduction</p>
        <p className="font-display text-lg font-semibold tabular-nums">
          {peso(data.totals.allowance - data.totals.deduction)}
        </p>
      </div>
      <div>
        <p className="text-xs text-ink-soft">Total pay</p>
        <p className="font-display text-2xl font-semibold leading-tight tabular-nums">{peso(data.totals.total)}</p>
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
          <h1 className="font-display text-3xl font-semibold tracking-tight">Weekly payroll</h1>
          <p className="mt-1 text-sm text-ink-soft">{weekLabel(weekStart)}</p>
        </div>
        <p role="alert" className="form-error">
          The weekly preview could not be loaded from the database. Nothing was changed.
        </p>
        <p className="text-[15px] text-ink-soft">
          Try again. If this keeps happening, check that the database is reachable and its migrations are up to date.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/app/payroll/weekly" className="btn btn-primary">
            Try again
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
      <header className="flex flex-wrap items-end justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight">Weekly payroll</h1>
          <p className="mt-1 max-w-3xl text-[15px] text-ink-soft">
            Live preview from approved attendance for the selected Sunday to Saturday week. Rate is base pay plus the
            project onsite premium; late and undertime deduct per minute; overtime is entered manually.
          </p>
        </div>
        <Link href="/app/attendance" className="btn">
          Attendance calendar
        </Link>
      </header>

      <div className="panel flex flex-wrap items-end justify-between gap-4 p-4 print:hidden">
        <div className="flex flex-wrap items-end gap-3">
          <form method="get" action="/app/payroll/weekly" className="flex flex-wrap items-end gap-3">
            <div>
              <span className="field-label">Week starting (Sunday)</span>
              <WeekPicker weekStart={data.weekStart} label={weekLabel(data.weekStart)} />
            </div>
            <button type="submit" className="btn btn-ink">
              Generate preview
            </button>
          </form>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href={`/app/payroll/weekly?start=${addDays(data.weekStart, -7)}`}
              className="btn px-3"
              aria-label="Previous week"
            >
              Previous week
            </Link>
            <Link
              href={`/app/payroll/weekly?start=${addDays(data.weekStart, 7)}`}
              className="btn px-3"
              aria-label="Next week"
            >
              Next week
            </Link>
            <Link href="/app/payroll/weekly" className="btn px-3">
              This week
            </Link>
          </div>
        </div>
        <WeeklyPrintModal
          weekLabel={weekLabel(data.weekStart)}
          rows={data.rows.map((row) => ({
            workerId: row.workerId,
            workerName: row.workerName,
            workerCode: row.workerCode,
            projects: [
              ...new Map(row.dtr.map((day) => [day.projectId, { code: day.projectCode, name: day.projectName }])).values(),
            ],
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
      </div>

      <section className="panel overflow-hidden print:border-0">
        <div className="border-b border-line px-4 py-4 text-center print:border-b-2 print:border-black">
          <h2 className="font-display text-2xl font-semibold tracking-tight">Weekly payroll preview</h2>
          <p className="mt-0.5 text-sm text-ink-soft">{weekLabel(data.weekStart)}</p>
          <p className="mt-1 text-xs text-ink-soft print:hidden">
            {data.rows.length} crew member{data.rows.length === 1 ? "" : "s"} with approved attendance. Recalculated live from
            current records.
          </p>
        </div>

        {missingSchedules.length > 0 ? (
          <div role="note" className="border-b border-line bg-paper px-4 py-3 print:hidden">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:gap-3">
              <span className="inline-flex shrink-0 items-center gap-1.5 text-sm font-semibold text-warn">
                <span aria-hidden="true" className="size-2 rounded-full bg-warn" />
                Missing shift times
              </span>
              <div className="min-w-0">
                <p className="text-sm">
                  Late and undertime are not computed for {missingSchedules.length} project
                  {missingSchedules.length === 1 ? "" : "s"} until shift times are set. Open a project and edit Site
                  details to set shift start, shift end, and break.
                </p>
                <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                  {missingSchedules.map((project) => (
                    <Link
                      key={project.id}
                      href={`/app/projects/${project.id}`}
                      className="font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
                    >
                      {project.name} ({project.code})
                    </Link>
                  ))}
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {data.rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-[15px] text-ink-soft">
            No approved attendance days for this week.{" "}
            <Link
              href="/app/attendance"
              className="font-semibold text-accent-dark underline decoration-1 underline-offset-2 hover:no-underline"
            >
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
            <div className="flex flex-col divide-y divide-line">
              {data.rows.map((row) => (
                <WorkerCard key={row.workerId} row={row} editable />
              ))}
            </div>
            <TotalsStrip data={data} />
            <p className="text-xs text-ink-soft print:hidden">
              Saving stores the OT, allowance, deduction, and CA adjustments for this week. The preview always
              recalculates from current attendance.
            </p>
          </ActionForm>
        ) : (
          <div className="flex flex-col gap-4 p-4 print:p-0">
            <div className="flex flex-col divide-y divide-line">
              {data.rows.map((row) => (
                <WorkerCard key={row.workerId} row={row} editable={false} />
              ))}
            </div>
            <TotalsStrip data={data} />
          </div>
        )}
      </section>
    </div>
  );
}
