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
  const field = (name: string) =>
    namePrefix === "override" ? `override${name[0].toUpperCase()}${name.slice(1)}` : name;

  return (
    <fieldset className="flex flex-col gap-3 rounded-lg border border-line p-3">
      <legend className="px-1 text-sm font-semibold">{legend}</legend>
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label htmlFor={`${idPrefix}-shift-start`} className="field-label">
            Shift start
          </label>
          <input
            id={`${idPrefix}-shift-start`}
            name={field("shiftStart")}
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
            name={field("shiftEnd")}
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
            name={field("breakStart")}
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
            name={field("breakEnd")}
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
