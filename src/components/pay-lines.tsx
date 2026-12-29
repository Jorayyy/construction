import { peso } from "@/lib/format";
import type { PayLine } from "@/lib/payroll";
import { CALC_METHOD_LABELS } from "@/lib/validation";

export function PayLineList({ lines }: { lines: PayLine[] }) {
  if (lines.length === 0) {
    return <p className="text-sm text-ink-soft">No additional line items.</p>;
  }
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {lines.map((line, index) => (
        <li key={`${line.name}-${index}`} className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span>
            <span className="font-semibold">{line.name}</span>{" "}
            <span className="font-mono">
              {line.kind === "earning" ? "+" : "−"}
              {peso(line.computed)}
            </span>
          </span>
          <span className="font-mono text-xs text-ink-soft">{CALC_METHOD_LABELS[line.calcMethod]}</span>
        </li>
      ))}
    </ul>
  );
}
