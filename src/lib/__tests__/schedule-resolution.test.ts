import { describe, expect, it } from "vitest";
import { activeGroupOn, resolvedProjectOn } from "../schedule-resolution";

const memberships = [
  { groupId: "G1", workerId: "W1", startDate: "2026-12-01", endDate: "2026-12-07" },
  { groupId: "G2", workerId: "W1", startDate: "2026-12-08", endDate: null },
];
const schedules = [
  { groupId: "G1", workDate: "2026-12-07", projectId: "P1" },
  { groupId: "G2", workDate: "2026-12-08", projectId: "P2" },
];
const assignments = [
  { projectId: "P9", startDate: "2026-12-01", endDate: null },
];

describe("resolvedProjectOn", () => {
  it("follows the worker's group schedule for that day", () => {
    expect(resolvedProjectOn({ workerId: "W1", day: "2026-12-07", memberships, schedules, assignments })).toBe("P1");
    expect(resolvedProjectOn({ workerId: "W1", day: "2026-12-08", memberships, schedules, assignments })).toBe("P2");
  });

  it("returns no project for a grouped worker when the group has no entry that day", () => {
    expect(resolvedProjectOn({ workerId: "W1", day: "2026-12-10", memberships, schedules, assignments })).toBeNull();
  });

  it("falls back to project assignments for ungrouped workers", () => {
    expect(resolvedProjectOn({ workerId: "W9", day: "2026-12-10", memberships, schedules, assignments })).toBe("P9");
  });

  it("keeps old days on the old group after a swap", () => {
    expect(activeGroupOn(memberships, "W1", "2026-12-07")?.groupId).toBe("G1");
    expect(activeGroupOn(memberships, "W1", "2026-12-08")?.groupId).toBe("G2");
    expect(activeGroupOn(memberships, "W1", "2026-12-10")?.groupId).toBe("G2");
  });
});
