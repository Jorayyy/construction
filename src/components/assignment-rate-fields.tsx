"use client";

import { useRef } from "react";
import { ScheduleFields } from "@/components/schedule-fields";

type WorkerOption = { id: string; label: string; baseRate: string };

export function AssignmentRateFields({
  workers,
  defaultStartDate,
}: {
  workers: WorkerOption[];
  defaultStartDate: string;
}) {
  const rateRef = useRef<HTMLInputElement>(null);

  return (
    <>
      <div>
        <label htmlFor="assign-worker" className="field-label">
          Crew member
        </label>
        <select
          id="assign-worker"
          name="workerId"
          required
          className="field-input"
          defaultValue=""
          onChange={(event) => {
            const worker = workers.find((w) => w.id === event.target.value);
            if (rateRef.current) {
              rateRef.current.value = worker ? Number(worker.baseRate).toFixed(2) : "";
            }
          }}
        >
          <option value="" disabled>
            Pick a crew member
          </option>
          {workers.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="assign-rate" className="field-label">
            Daily rate on this project (PHP)
          </label>
          <input
            ref={rateRef}
            id="assign-rate"
            name="dailyRate"
            inputMode="decimal"
            required
            className="field-input font-mono"
            placeholder="645.00"
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="assign-start" className="field-label">
            Start date
          </label>
          <input id="assign-start" name="startDate" type="date" defaultValue={defaultStartDate} required className="field-input" />
        </div>
      </div>
      <span className="field-help">
        Prefilled from the crew member&apos;s base daily rate. Change it for this project if needed.
      </span>
      <ScheduleFields
        idPrefix="assign"
        namePrefix="override"
        legend="Schedule override (optional)"
        hint="Leave blank to follow the project schedule. To override, set both shift times; break is optional."
      />
    </>
  );
}
