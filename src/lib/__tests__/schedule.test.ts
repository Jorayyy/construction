import { describe, expect, it } from "vitest";
import { computeScheduleDay, parseTimeMinutes, scheduleLabel } from "../schedule";
import { assignmentCreateSchema, projectCreateSchema } from "../validation";

const dayShift = { shiftStart: "08:00", shiftEnd: "17:00", breakStart: "12:00", breakEnd: "13:00" };

describe("schedule computation", () => {
  it("parses 24-hour times", () => {
    expect(parseTimeMinutes("08:15")).toBe(495);
    expect(parseTimeMinutes("17:00")).toBe(1020);
    expect(parseTimeMinutes("8:15")).toBeNull();
    expect(parseTimeMinutes("24:00")).toBeNull();
  });

  it("excludes the unpaid break from scheduled minutes", () => {
    expect(scheduleLabel(dayShift)).toBe("08:00–17:00 · break 12:00–13:00");
    const result = computeScheduleDay({
      schedule: dayShift,
      firstInMin: 480,
      lastOutMin: 1020,
      dailyRate: 650,
    });
    expect(result.scheduledMinutes).toBe(480);
    expect(result.lostMinutes).toBe(0);
    expect(result.deduction).toBe(0);
  });

  it("deducts late and undertime per minute with no grace", () => {
    const result = computeScheduleDay({
      schedule: dayShift,
      firstInMin: 495,
      lastOutMin: 990,
      dailyRate: 650,
    });
    expect(result.lateMinutes).toBe(15);
    expect(result.undertimeMinutes).toBe(30);
    expect(result.lostMinutes).toBe(45);
    expect(result.deduction).toBe(60.94);
  });

  it("does not treat the unpaid break as undertime", () => {
    const result = computeScheduleDay({
      schedule: dayShift,
      firstInMin: 540,
      lastOutMin: 1020,
      dailyRate: 750,
    });
    expect(result.lateMinutes).toBe(60);
    expect(result.undertimeMinutes).toBe(0);
    expect(result.lostMinutes).toBe(60);
    expect(result.deduction).toBe(93.75);
  });

  it("caps deduction at the day rate when the whole shift is missed", () => {
    const result = computeScheduleDay({
      schedule: dayShift,
      firstInMin: 1080,
      lastOutMin: 1140,
      dailyRate: 650,
    });
    expect(result.lostMinutes).toBe(480);
    expect(result.deduction).toBe(650);
  });

  it("counts any partial minute with no grace period", () => {
    const result = computeScheduleDay({
      schedule: dayShift,
      firstInMin: 480 + 1 / 60,
      lastOutMin: 1020,
      dailyRate: 650,
    });
    expect(result.lateMinutes).toBe(1);
    expect(result.deduction).toBe(1.35);
  });

  it("returns no deduction and flags missing schedules", () => {
    const result = computeScheduleDay({
      schedule: null,
      firstInMin: 500,
      lastOutMin: 1000,
      dailyRate: 650,
    });
    expect(result.hasSchedule).toBe(false);
    expect(result.lostMinutes).toBe(0);
    expect(result.deduction).toBe(0);
  });

  it("validates paired shift and break fields", () => {
    const project = {
      code: "PRJ-1",
      name: "Test project",
      client: "",
      locationText: "",
      latitude: "11.24",
      longitude: "125.00",
      geofenceRadiusM: "150",
      onsitePremium: "0",
      shiftStart: "08:00",
      shiftEnd: "17:00",
      breakStart: "12:00",
      breakEnd: "13:00",
    };
    expect(projectCreateSchema.safeParse(project).success).toBe(true);
    expect(projectCreateSchema.safeParse({ ...project, shiftEnd: "" }).success).toBe(false);
    expect(projectCreateSchema.safeParse({ ...project, breakEnd: "" }).success).toBe(false);

    const assignment = {
      projectId: "11111111-1111-4111-8111-111111111111",
      workerId: "22222222-2222-4222-8222-222222222222",
      dailyRate: "650",
      startDate: "2026-12-27",
      overrideShiftStart: "",
      overrideShiftEnd: "",
      overrideBreakStart: "",
      overrideBreakEnd: "",
    };
    expect(assignmentCreateSchema.safeParse(assignment).success).toBe(true);
    expect(assignmentCreateSchema.safeParse({ ...assignment, overrideShiftStart: "07:00" }).success).toBe(false);
  });
});
