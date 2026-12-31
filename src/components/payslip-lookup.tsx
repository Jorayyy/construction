"use client";

import { useActionState, useEffect, useRef } from "react";
import { PayLineList } from "@/components/pay-lines";
import { lookupPayslips } from "@/lib/actions/payslips";
import { formatDate, formatTime, peso } from "@/lib/format";
import type { PublicAttendanceDay } from "@/lib/payslips";
import { PAYROLL_STATUS_LABELS } from "@/lib/validation";

function minutesLabel(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;
}

function dtrMetric(day: PublicAttendanceDay, value: number | null) {
  if (!day.complete) return "Open";
  if (!day.hasSchedule) return "No schedule";
  return minutesLabel(value ?? 0);
}

const ATTENDANCE_STATUS: Record<PublicAttendanceDay["status"], { label: string; tone: string }> = {
  approved: { label: "Approved", tone: "ok" },
  flagged: { label: "Flagged", tone: "danger" },
  pending: { label: "Pending", tone: "muted" },
};

export function PayslipLookup() {
  const [state, formAction, pending] = useActionState(lookupPayslips, null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (!state?.ok || !formRef.current) return;
    const pin = formRef.current.elements.namedItem("pin");
    if (pin instanceof HTMLInputElement) pin.value = "";
  }, [state]);

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="payslip-lookup-heading" className="panel p-5">
        <h2 id="payslip-lookup-heading" className="font-display text-xl font-semibold">
          Find your attendance and payslips
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-soft">
          Use the full name on your crew member record and your 6-digit PIN. Attendance covers the last 60 days; only
          locked and paid payslips are shown.
        </p>
        <form ref={formRef} action={formAction} className="flex flex-col gap-4">
          <div>
            <label htmlFor="payslip-name" className="field-label">
              Full name
            </label>
            <input
              id="payslip-name"
              name="fullName"
              autoComplete="name"
              required
              className="field-input"
              placeholder="Juan Dela Cruz"
            />
          </div>
          <div>
            <label htmlFor="payslip-pin" className="field-label">
              6-digit PIN
            </label>
            <input
              id="payslip-pin"
              name="pin"
              type="password"
              inputMode="numeric"
              autoComplete="off"
              pattern="\d{6}"
              maxLength={6}
              required
              className="field-input font-mono"
              placeholder="••••••"
            />
            <span className="field-help">Given to you by the site engineer.</span>
          </div>
          {state && !state.ok ? (
            <p role="alert" className="form-error">
              {state.error}
            </p>
          ) : null}
          <div>
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {pending ? "Checking..." : "View records"}
            </button>
          </div>
        </form>
      </section>

      {state?.ok ? (
        <>
          <section aria-labelledby="attendance-results-heading" className="panel">
            <div className="border-b border-line px-4 py-3">
              <h2 id="attendance-results-heading" className="font-display text-xl font-semibold">
                Attendance for {state.workerName}
              </h2>
              <p className="text-sm text-ink-soft">Daily DTR for the last 60 days.</p>
            </div>
            {state.attendance.length === 0 ? (
              <p className="px-4 py-5 text-[15px] text-ink-soft">No attendance records in the last 60 days.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-line bg-paper font-mono text-[11px] uppercase text-ink-soft">
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Project</th>
                      <th className="px-3 py-2 font-medium">In</th>
                      <th className="px-3 py-2 font-medium">Out</th>
                      <th className="px-3 py-2 font-medium">Hours</th>
                      <th className="px-3 py-2 font-medium">Late</th>
                      <th className="px-3 py-2 font-medium">Undertime</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {state.attendance.map((day) => {
                      const status = ATTENDANCE_STATUS[day.status];
                      return (
                        <tr key={`${day.workDate}:${day.projectId}`}>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{formatDate(day.workDate)}</td>
                          <td className="px-3 py-2">
                            <span className="block font-medium">{day.projectName}</span>
                            <span className="font-mono text-[11px] text-ink-soft">{day.projectCode}</span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{day.firstIn ? formatTime(day.firstIn) : "-"}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{day.lastOut ? formatTime(day.lastOut) : "-"}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{Number(day.hours).toFixed(2)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{dtrMetric(day, day.lateMinutes)}</td>
                          <td className="whitespace-nowrap px-3 py-2 font-mono">{dtrMetric(day, day.undertimeMinutes)}</td>
                          <td className="whitespace-nowrap px-3 py-2">
                            <span className="status-chip" data-tone={status.tone}>
                              {status.label}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section aria-labelledby="payslip-results-heading" className="panel">
            <div className="border-b border-line px-4 py-3">
              <h2 id="payslip-results-heading" className="font-display text-xl font-semibold">
                Payslips for {state.workerName}
              </h2>
              <p className="text-sm text-ink-soft">Locked payroll runs shared by the office.</p>
            </div>
            {state.payslips.length === 0 ? (
              <p className="px-4 py-5 text-[15px] text-ink-soft">No locked or paid payslips yet.</p>
            ) : (
              <ul className="divide-y divide-line">
                {state.payslips.map((slip) => (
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
        </>
      ) : null}
    </div>
  );
}
