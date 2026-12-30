import { describe, expect, it } from "vitest";
import type { PayComponentLike } from "../payroll";
import { weeklySheetEntrySchema } from "../validation";
import {
  assignedProjectOn,
  computeWeeklySheetRow,
  computeWeeklySheetTotals,
  weekEndOf,
  weekLabel,
  weekStartOf,
  type WeeklySheetProjectColumn,
} from "../weekly-sheet";

const offsite: WeeklySheetProjectColumn = {
  projectId: "11111111-1111-4111-8111-111111111111",
  projectCode: "PARDO",
  projectName: "Pardo",
  onsitePremium: 0,
};

const onsite: WeeklySheetProjectColumn = {
  projectId: "22222222-2222-4222-8222-222222222222",
  projectCode: "PANG",
  projectName: "Pangaloan",
  onsitePremium: 100,
};

const components = new Map<string, PayComponentLike[]>([
  [
    offsite.projectId,
    [
      { name: "Meal allowance", kind: "earning", calcMethod: "per_day", amount: "50" },
      { name: "Uniform", kind: "deduction", calcMethod: "fixed_per_cutoff", amount: "200" },
    ],
  ],
  [
    onsite.projectId,
    [
      { name: "Meal allowance", kind: "earning", calcMethod: "per_day", amount: "50" },
      { name: "SSS", kind: "deduction", calcMethod: "fixed_per_cutoff", amount: "100" },
    ],
  ],
]);

function sites() {
  return [
    { ...offsite, daysWorked: 5, hoursWorked: 40 },
    { ...onsite, daysWorked: 2, hoursWorked: 16 },
  ];
}

describe("weekly sheet period helpers", () => {
  it("normalizes any date to its Sunday-to-Saturday week", () => {
    expect(weekStartOf("2026-12-29")).toBe("2026-12-27");
    expect(weekEndOf("2026-12-27")).toBe("2027-01-02");
    expect(weekStartOf("2026-12-20")).toBe("2026-12-20");
    expect(weekLabel("2026-12-20")).toBe("DEC. 20\u201326, 2026");
  });
});

describe("weekly sheet computation", () => {
  it("adds onsite premium and uses editable line-item defaults", () => {
    const row = computeWeeklySheetRow({
      worker: { id: "w1", fullName: "Juan Cruz", workerCode: "W-001", baseRate: 650 },
      sites: sites(),
      componentsByProject: components,
      entry: null,
    });
    expect(row.sites.map((site) => site.rate)).toEqual([650, 750]);
    expect(row.basicPay).toBe(4750);
    expect(row.overtimeRate).toBe(81.25);
    expect(row.defaultAllowance).toBe(350);
    expect(row.defaultDeduction).toBe(300);
    expect(row.allowance).toBe(350);
    expect(row.deduction).toBe(300);
    expect(row.total).toBe(4800);
  });

  it("applies overtime, overrides, and keeps CA memo-only", () => {
    const row = computeWeeklySheetRow({
      worker: { id: "w1", fullName: "Juan Cruz", workerCode: "W-001", baseRate: 650 },
      sites: sites(),
      componentsByProject: components,
      entry: { overtimeHours: 12, allowance: 100, deduction: 500, caLiquidation: 1000 },
    });
    expect(row.overtimePay).toBe(975);
    expect(row.allowance).toBe(100);
    expect(row.deduction).toBe(500);
    expect(row.caLiquidation).toBe(1000);
    expect(row.total).toBe(5325);
  });

  it("uses exact base divided by 8 for overtime", () => {
    const row = computeWeeklySheetRow({
      worker: { id: "w2", fullName: "Pedro Reyes", workerCode: "W-002", baseRate: 750 },
      sites: [],
      componentsByProject: new Map(),
      entry: { overtimeHours: 12, allowance: 0, deduction: 0, caLiquidation: 0 },
    });
    expect(row.overtimeRate).toBe(93.75);
    expect(row.overtimePay).toBe(1125);
  });

  it("sums sheet totals across workers and projects", () => {
    const first = computeWeeklySheetRow({
      worker: { id: "w1", fullName: "Juan Cruz", workerCode: "W-001", baseRate: 650 },
      sites: sites(),
      componentsByProject: components,
      entry: null,
    });
    const second = computeWeeklySheetRow({
      worker: { id: "w2", fullName: "Pedro Reyes", workerCode: "W-002", baseRate: 750 },
      sites: [{ ...onsite, daysWorked: 6, hoursWorked: 48 }],
      componentsByProject: components,
      entry: { overtimeHours: 2, allowance: 100, deduction: 0, caLiquidation: 0 },
    });
    const totals = computeWeeklySheetTotals([first, second], [offsite, onsite]);
    expect(totals.sites).toEqual([
      { projectId: offsite.projectId, days: 5, basic: 3250 },
      { projectId: onsite.projectId, days: 8, basic: 6600 },
    ]);
    expect(totals.allowance).toBe(450);
    expect(totals.deduction).toBe(300);
    expect(totals.overtimeHours).toBe(2);
    expect(totals.caLiquidation).toBe(0);
    expect(totals.total).toBe(10187.5);
  });

  it("validates weekly sheet inputs", () => {
    expect(
      weeklySheetEntrySchema.safeParse({ overtimeHours: "12", allowance: "100", deduction: "500", caLiquidation: "1000" })
        .success,
    ).toBe(true);
    expect(
      weeklySheetEntrySchema.safeParse({ overtimeHours: "-1", allowance: "100", deduction: "500", caLiquidation: "0" })
        .success,
    ).toBe(false);
    expect(
      weeklySheetEntrySchema.safeParse({ overtimeHours: "12", allowance: "", deduction: "500", caLiquidation: "0" })
        .success,
    ).toBe(false);
  });
});

describe("assignedProjectOn", () => {
  it("returns the project covering the day, including endpoints", () => {
    const assignments = [{ projectId: "A", startDate: "2026-12-07", endDate: "2026-12-09" }];
    expect(assignedProjectOn(assignments, "2026-12-06")).toBeNull();
    expect(assignedProjectOn(assignments, "2026-12-07")).toBe("A");
    expect(assignedProjectOn(assignments, "2026-12-09")).toBe("A");
    expect(assignedProjectOn(assignments, "2026-12-10")).toBeNull();
  });

  it("treats an open-ended assignment as covering later days", () => {
    const assignments = [{ projectId: "A", startDate: "2026-12-07", endDate: null }];
    expect(assignedProjectOn(assignments, "2026-12-20")).toBe("A");
  });

  it("picks the project per day when a worker moves mid-week", () => {
    const assignments = [
      { projectId: "A", startDate: "2026-12-01", endDate: "2026-12-08" },
      { projectId: "B", startDate: "2026-12-09", endDate: null },
    ];
    expect(assignedProjectOn(assignments, "2026-12-08")).toBe("A");
    expect(assignedProjectOn(assignments, "2026-12-09")).toBe("B");
  });

  it("prefers the newer open assignment when old ones were never ended", () => {
    const assignments = [
      { projectId: "A", startDate: "2026-12-01", endDate: null },
      { projectId: "B", startDate: "2026-12-07", endDate: null },
    ];
    expect(assignedProjectOn(assignments, "2026-12-08")).toBe("B");
  });
});
