import { describe, expect, it } from "vitest";
import { normalizeWorkerName } from "../payslips";
import { payslipLookupSchema } from "../validation";

describe("payslip lookup", () => {
  it("normalizes worker names for matching", () => {
    expect(normalizeWorkerName("  Juan   Dela Cruz ")).toBe("juan dela cruz");
  });

  it("requires a full name and a 6-digit PIN", () => {
    expect(payslipLookupSchema.safeParse({ fullName: "Juan Dela Cruz", pin: "123456" }).success).toBe(true);
    expect(payslipLookupSchema.safeParse({ fullName: "J", pin: "123456" }).success).toBe(false);
    expect(payslipLookupSchema.safeParse({ fullName: "Juan Dela Cruz", pin: "12345" }).success).toBe(false);
  });
});
