type ScheduleDefaults = {
  shiftStart: string | null;
  shiftEnd: string | null;
  breakStart: string | null;
  breakEnd: string | null;
};

export function ScheduleFields({
  idPrefix,
  namePrefix = "",
  defaults,
  legend,
  hint,
}: {
  idPrefix: string;
  namePrefix?: "" | "override";
  defaults?: ScheduleDefaults | null;
  legend: string;
  hint: string;
}) {
  return (
    <fieldset className="flex flex-col gap-3 rounded border border-line p-3">
      <legend className="px-1 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div>
          <label htmlFor={`${idPrefix}-shift-start`} className="field-label">
            Shift start
          </label>
          <input
            id={`${idPrefix}-shift-start`}
            name={`${namePrefix}ShiftStart`}
            type="time"
            defaultValue={defaults?.shiftStart ?? ""}
            className="field-input font-mono"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-shift-end`} className="field-label">
            Shift end
          </label>
          <input
            id={`${idPrefix}-shift-end`}
            name={`${namePrefix}ShiftEnd`}
            type="time"
            defaultValue={defaults?.shiftEnd ?? ""}
            className="field-input font-mono"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-break-start`} className="field-label">
            Break start
          </label>
          <input
            id={`${idPrefix}-break-start`}
            name={`${namePrefix}BreakStart`}
            type="time"
            defaultValue={defaults?.breakStart ?? ""}
            className="field-input font-mono"
          />
        </div>
        <div>
          <label htmlFor={`${idPrefix}-break-end`} className="field-label">
            Break end
          </label>
          <input
            id={`${idPrefix}-break-end`}
            name={`${namePrefix}BreakEnd`}
            type="time"
            defaultValue={defaults?.breakEnd ?? ""}
            className="field-input font-mono"
          />
        </div>
      </div>
      <p className="text-xs text-ink-soft">{hint}</p>
    </fieldset>
  );
}
