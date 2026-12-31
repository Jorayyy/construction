import { describe, expect, it } from "vitest";
import {
  addDays,
  manilaDateKey,
  manilaDateTime,
  manilaDayRange,
  nextPunchKind,
  summarizeDay,
  type PunchLike,
} from "../attendance";
import { haversineMeters } from "../geo";
import { computePayroll } from "../payroll";
import {
  attendanceReviewSchema,
  deviceAssignSchema,
  deviceRegisterSchema,
  deviceUnassignSchema,
  manualPunchSchema,
  payrollRunCreateSchema,
} from "../validation";

function punch(kind: PunchLike["kind"], iso: string, extra: Partial<PunchLike> = {}): PunchLike {
  return { kind, punchedAt: new Date(iso), withinGeofence: true, source: "phone", ...extra };
}

describe("geo", () => {
  it("returns 0 for the same point", () => {
    expect(haversineMeters(14.5995, 120.9842, 14.5995, 120.9842)).toBe(0);
  });

  it("measures short site distances", () => {
    const d = haversineMeters(14.5995, 120.9842, 14.6095, 120.9842);
    expect(d).toBeGreaterThan(1100);
    expect(d).toBeLessThan(1125);
  });
});

describe("attendance time handling", () => {
  it("uses Manila dates (UTC+8)", () => {
    expect(manilaDateKey(new Date("2026-12-28T15:59:59Z"))).toBe("2026-12-28");
    expect(manilaDateKey(new Date("2026-12-28T16:00:00Z"))).toBe("2026-12-29");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("builds Manila day bounds and timestamps", () => {
    const { start, end } = manilaDayRange("2026-12-28");
    expect(start.getTime()).toBe(Date.parse("2026-12-28T00:00:00+08:00"));
    expect(end.getTime() - start.getTime()).toBe(86_400_000);
    expect(manilaDateTime("2026-12-28", "07:30").toISOString()).toBe("2026-12-27T23:30:00.000Z");
  });

  it("builds Manila day bounds and timestamps from pairs", () => {
    const summary = summarizeDay("2026-12-28", [
      punch("clock_out", "2026-12-28T17:00:00+08:00"),
      punch("clock_in", "2026-12-28T08:00:00+08:00", { source: "manual", withinGeofence: null }),
    ]);
    expect(summary).not.toBeNull();
    expect(summary?.hours).toBe(9);
    expect(summary?.open).toBe(false);
    expect(summary?.manualCount).toBe(1);
    expect(summary?.firstIn?.toISOString()).toBe("2026-12-28T00:00:00.000Z");
    expect(summary?.lastOut?.toISOString()).toBe("2026-12-28T09:00:00.000Z");
  });

  it("marks missing clock-out as open with zero hours", () => {
    const summary = summarizeDay("2026-12-28", [punch("clock_in", "2026-12-28T08:00:00+08:00")]);
    expect(summary?.hours).toBe(0);
    expect(summary?.open).toBe(true);
    expect(summarizeDay("2026-12-28", [])).toBeNull();
  });

  it("summarizeDay ignores unmatched outs for hours", () => {
    const summary = summarizeDay("2026-12-28", [
      punch("clock_out", "2026-12-28T07:00:00+08:00"),
      punch("clock_in", "2026-12-28T08:00:00+08:00"),
    ]);
    expect(summary?.hours).toBe(0);
    expect(summary?.open).toBe(true);
    expect(summary?.lastOut?.toISOString()).toBe("2026-12-27T23:00:00.000Z");
  });

  it("toggles the next punch kind", () => {
    expect(nextPunchKind(null)).toBe("clock_in");
    expect(nextPunchKind("clock_in")).toBe("clock_out");
    expect(nextPunchKind("clock_out")).toBe("clock_in");
  });
});

describe("payroll computation", () => {
  it("computes basic, earnings, percent and fixed deductions", () => {
    const result = computePayroll({
      dailyRate: 645,
      daysWorked: 5,
      hoursWorked: 40,
      components: [
        { name: "Meal allowance", kind: "earning", calcMethod: "per_day", amount: "50" },
        { name: "Overtime", kind: "earning", calcMethod: "per_hour", amount: "100" },
        { name: "Uniform", kind: "deduction", calcMethod: "fixed_per_cutoff", amount: "200" },
        { name: "SSS share", kind: "deduction", calcMethod: "percent_of_basic", amount: "5" },
      ],
    });
    expect(result.basicPay).toBe(3225);
    expect(result.lines.map((l) => l.computed)).toEqual([250, 4000, 200, 161.25]);
    expect(result.grossPay).toBe(7475);
    expect(result.totalDeductions).toBe(361.25);
    expect(result.netPay).toBe(7113.75);
  });

  it("rounds money to centavos", () => {
    const result = computePayroll({
      dailyRate: 100,
      daysWorked: 1.5,
      hoursWorked: 10.25,
      components: [
        { name: "Hourly", kind: "earning", calcMethod: "per_hour", amount: "10.005" },
        { name: "Share", kind: "deduction", calcMethod: "percent_of_basic", amount: "33.333" },
      ],
    });
    expect(result.basicPay).toBe(150);
    expect(result.lines[0].computed).toBe(102.55);
    expect(result.lines[1].computed).toBe(50);
    expect(result.netPay).toBe(202.55);
  });

  it("handles an empty component list", () => {
    const result = computePayroll({ dailyRate: 500, daysWorked: 0, hoursWorked: 0, components: [] });
    expect(result).toEqual({ basicPay: 0, lines: [], grossPay: 0, totalDeductions: 0, netPay: 0 });
  });
});

describe("punch and payroll validation", () => {
  it("requires a reason on manual punches", () => {
    const base = {
      workerId: "11111111-1111-4111-8111-111111111111",
      projectId: "22222222-2222-4222-8222-222222222222",
      kind: "clock_in",
      date: "2026-12-28",
      time: "07:30",
    };
    expect(manualPunchSchema.safeParse({ ...base, note: "" }).success).toBe(false);
    expect(manualPunchSchema.safeParse({ ...base, note: "Battery died" }).success).toBe(true);
    expect(manualPunchSchema.safeParse({ ...base, time: "25:00", note: "Bad time" }).success).toBe(false);
  });

  it("requires a note when flagging a day", () => {
    const base = {
      workerId: "11111111-1111-4111-8111-111111111111",
      projectId: "22222222-2222-4222-8222-222222222222",
      workDate: "2026-12-28",
    };
    expect(attendanceReviewSchema.safeParse({ ...base, status: "flagged", note: "" }).success).toBe(false);
    expect(attendanceReviewSchema.safeParse({ ...base, status: "flagged", note: "Missing out" }).success).toBe(true);
    expect(attendanceReviewSchema.safeParse({ ...base, status: "approved", note: "" }).success).toBe(true);
    const approved = attendanceReviewSchema.safeParse({ ...base, status: "approved" });
    expect(approved.success).toBe(true);
    if (approved.success) expect(approved.data.note).toBeNull();
  });

  it("validates payroll run periods", () => {
    const base = { projectId: "22222222-2222-4222-8222-222222222222" };
    expect(payrollRunCreateSchema.safeParse({ ...base, periodStart: "2026-12-16", periodEnd: "2026-12-31" }).success).toBe(true);
    expect(payrollRunCreateSchema.safeParse({ ...base, periodStart: "2026-12-31", periodEnd: "2026-12-16" }).success).toBe(false);
    expect(payrollRunCreateSchema.safeParse({ ...base, periodStart: "2026-01-01", periodEnd: "2026-03-01" }).success).toBe(false);
  });

  it("validates kiosk registration, assignment, and unassignment", () => {
    const ids = {
      deviceId: "33333333-3333-4333-8333-333333333333",
      projectId: "22222222-2222-4222-8222-222222222222",
      assignmentId: "44444444-4444-4444-8444-444444444444",
    };
    expect(deviceRegisterSchema.safeParse({ label: "Gate tablet" }).success).toBe(true);
    expect(deviceRegisterSchema.safeParse({ label: " " }).success).toBe(false);
    expect(deviceAssignSchema.safeParse({ deviceId: ids.deviceId, projectId: ids.projectId }).success).toBe(true);
    expect(deviceAssignSchema.safeParse({ deviceId: "not-a-uuid", projectId: ids.projectId }).success).toBe(false);
    expect(deviceUnassignSchema.safeParse({ assignmentId: ids.assignmentId }).success).toBe(true);
    expect(deviceUnassignSchema.safeParse({ assignmentId: "" }).success).toBe(false);
  });
});
