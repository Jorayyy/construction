"use client";

import { useRef, useState } from "react";
import { peso } from "@/lib/format";

export type WeeklyPrintRow = {
  workerId: string;
  workerName: string;
  workerCode: string;
  projects: { code: string; name: string }[];
  days: number;
  basicPay: number;
  lateUndertimeDeduction: number;
  overtimeRate: number;
  overtimeHours: number;
  allowance: number;
  deduction: number;
  caLiquidation: number;
  total: number;
};

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function readNumber(name: string, fallback: number): number {
  const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
  if (!input) return fallback;
  const value = Number(input.value);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

type PreviewRow = WeeklyPrintRow & { overtimePay: number };

function liveRows(base: WeeklyPrintRow[]): PreviewRow[] {
  return base.map((row) => {
    const overtimeHours = round2(readNumber(`ot:${row.workerId}`, row.overtimeHours));
    const allowance = round2(readNumber(`allowance:${row.workerId}`, row.allowance));
    const deduction = round2(readNumber(`deduction:${row.workerId}`, row.deduction));
    const caLiquidation = round2(readNumber(`ca:${row.workerId}`, row.caLiquidation));
    const overtimePay = round2(row.overtimeRate * overtimeHours);
    return {
      ...row,
      overtimeHours,
      overtimePay,
      allowance,
      deduction,
      caLiquidation,
      total: round2(row.basicPay - row.lateUndertimeDeduction + overtimePay + allowance - deduction),
    };
  });
}

export function WeeklyPrintModal({ weekLabel, rows: baseRows }: { weekLabel: string; rows: WeeklyPrintRow[] }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<PreviewRow[]>(() => liveRows(baseRows));

  function open() {
    setRows(liveRows(baseRows));
    dialogRef.current?.showModal();
  }

  const totals = rows.reduce(
    (acc, row) => ({
      basicPay: acc.basicPay + row.basicPay,
      lateUndertimeDeduction: acc.lateUndertimeDeduction + row.lateUndertimeDeduction,
      overtimeHours: acc.overtimeHours + row.overtimeHours,
      overtimePay: acc.overtimePay + row.overtimePay,
      allowance: acc.allowance + row.allowance,
      deduction: acc.deduction + row.deduction,
      caLiquidation: acc.caLiquidation + row.caLiquidation,
      total: acc.total + row.total,
    }),
    {
      basicPay: 0,
      lateUndertimeDeduction: 0,
      overtimeHours: 0,
      overtimePay: 0,
      allowance: 0,
      deduction: 0,
      caLiquidation: 0,
      total: 0,
    },
  );

  return (
    <>
      <button type="button" className="btn btn-ink print:hidden" onClick={open}>
        Print preview
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby="print-preview-heading"
        className="m-auto w-[min(72rem,calc(100vw-2rem))] max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-ink/50"
        onClick={(event) => {
          if (event.target === dialogRef.current) dialogRef.current?.close();
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4 print:hidden">
          <div>
            <h2 id="print-preview-heading" className="font-display text-xl font-semibold">
              Print preview
            </h2>
            <p className="mt-1 text-xs text-ink-soft">
              {weekLabel} · {rows.length} crew member{rows.length === 1 ? "" : "s"} · uses the values currently entered on the
              sheet
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              Print / Save PDF
            </button>
            <button type="button" className="btn" onClick={() => dialogRef.current?.close()}>
              Close
            </button>
          </div>
        </div>

        <div className="p-5 print:p-0">
          <div className="text-center">
            <p className="font-display text-sm font-semibold">Cebu Megastress Post-Tensioning, Inc.</p>
            <h3 className="mt-2 font-display text-2xl font-semibold tracking-tight">Weekly payroll</h3>
            <p className="mt-0.5 text-sm text-ink-soft">{weekLabel}</p>
          </div>

          <div className="mt-4 overflow-x-auto print:overflow-visible">
            <table className="sheet-table sheet-table-fixed">
              <colgroup>
                <col style={{ width: "3%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "14%" }} />
                <col style={{ width: "4%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "7%" }} />
                <col style={{ width: "4%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "5%" }} />
                <col style={{ width: "8%" }} />
                <col style={{ width: "9%" }} />
              </colgroup>
              <thead>
                <tr>
                  <th>#</th>
                  <th>Crew member</th>
                  <th>Projects</th>
                  <th>Days</th>
                  <th>Basic pay</th>
                  <th>Late / UT</th>
                  <th>OT hrs</th>
                  <th>OT pay</th>
                  <th>Allowance</th>
                  <th>Deduction</th>
                  <th>CA (memo)</th>
                  <th>Total pay</th>
                  <th>Signature</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={row.workerId}>
                    <td className="num">{index + 1}</td>
                    <td className="wrap">
                      <span className="font-semibold">{row.workerName}</span>
                      <span className="block font-mono text-[10px] text-ink-soft">{row.workerCode}</span>
                    </td>
                    <td className="wrap">
                      {row.projects.map((project) => (
                        <span key={project.code} className="block">
                          {project.name}
                          <span className="block font-mono text-[10px] text-ink-soft">{project.code}</span>
                        </span>
                      ))}
                    </td>
                    <td className="num">{row.days}</td>
                    <td className="num">{peso(row.basicPay)}</td>
                    <td className="num">{row.lateUndertimeDeduction > 0 ? `-${peso(row.lateUndertimeDeduction)}` : peso(0)}</td>
                    <td className="num">{row.overtimeHours}</td>
                    <td className="num">{peso(row.overtimePay)}</td>
                    <td className="num">{peso(row.allowance)}</td>
                    <td className="num">{row.deduction > 0 ? `-${peso(row.deduction)}` : peso(0)}</td>
                    <td className="num">{row.caLiquidation > 0 ? peso(row.caLiquidation) : peso(0)}</td>
                    <td className="num font-semibold">{peso(row.total)}</td>
                    <td className="signature-cell" />
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={3}>Totals</td>
                  <td className="num">{rows.reduce((sum, row) => sum + row.days, 0)}</td>
                  <td className="num">{peso(totals.basicPay)}</td>
                  <td className="num">{totals.lateUndertimeDeduction > 0 ? `-${peso(totals.lateUndertimeDeduction)}` : peso(0)}</td>
                  <td className="num">{totals.overtimeHours}</td>
                  <td className="num">{peso(totals.overtimePay)}</td>
                  <td className="num">{peso(totals.allowance)}</td>
                  <td className="num">{totals.deduction > 0 ? `-${peso(totals.deduction)}` : peso(0)}</td>
                  <td className="num">{totals.caLiquidation > 0 ? peso(totals.caLiquidation) : peso(0)}</td>
                  <td className="num font-semibold">{peso(totals.total)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="mt-10 grid gap-8 text-xs sm:grid-cols-2">
            <div>
              <p className="border-t border-line-strong pt-1 font-semibold">Prepared by</p>
            </div>
            <div>
              <p className="border-t border-line-strong pt-1 font-semibold">Approved by</p>
            </div>
          </div>
        </div>
      </dialog>
    </>
  );
}
