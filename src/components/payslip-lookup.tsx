"use client";

import { useActionState, useEffect, useRef } from "react";
import { PayLineList } from "@/components/pay-lines";
import { lookupPayslips } from "@/lib/actions/payslips";
import { formatDate, peso } from "@/lib/format";
import { PAYROLL_STATUS_LABELS } from "@/lib/validation";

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
          Find your payslips
        </h2>
        <p className="mt-1 mb-4 text-sm text-ink-soft">
          Use the full name on your crew member record and your 6-digit PIN. Only locked and paid payslips are shown.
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
              {pending ? "Checking..." : "View payslips"}
            </button>
          </div>
        </form>
      </section>

      {state?.ok ? (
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
      ) : null}
    </div>
  );
}
