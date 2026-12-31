import { describe, expect, it } from "vitest";
import {
  GENESIS_HASH,
  canonicalJson,
  computeAuditHash,
  verifyAuditChain,
  type AuditRow,
} from "../audit-hash";
import { hashSecret, verifySecret } from "../auth/crypto";
import { can } from "../rbac";
import { normalizePhone, projectCreateSchema, workerCreateSchema } from "../validation";

function buildRow(prevHash: string, seq: number, detail: Record<string, unknown>): AuditRow {
  const base = {
    seq,
    occurredAt: new Date("2026-12-28T01:02:03.456Z"),
    actorUserId: null,
    actorRole: "owner",
    action: "test.event",
    entityType: "test",
    entityId: `id-${seq}`,
    detail,
    prevHash,
  };
  return { ...base, hash: computeAuditHash(base) };
}

describe("audit hash chain", () => {
  it("canonicalJson sorts keys at every level and drops undefined", () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3, u: undefined } })).toBe('{"a":{"c":3,"d":2},"b":1}');
    expect(canonicalJson([3, "x", true, null])).toBe('[3,"x",true,null]');
  });

  it("canonicalJson rejects non-finite numbers and unsupported values", () => {
    expect(() => canonicalJson({ n: Number.NaN })).toThrow();
    expect(() => canonicalJson({ n: Number.POSITIVE_INFINITY })).toThrow();
    expect(() => canonicalJson({ f: () => 1 })).toThrow();
  });

  it("computeAuditHash is deterministic and sensitive to every field", () => {
    const base = {
      prevHash: GENESIS_HASH,
      seq: 1,
      occurredAt: new Date("2026-12-28T01:02:03.456Z"),
      actorUserId: "u1",
      actorRole: "engineer",
      action: "worker.create",
      entityType: "worker",
      entityId: "w1",
      detail: { a: 1, b: 2 },
    };
    const hash = computeAuditHash(base);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(computeAuditHash({ ...base, detail: { b: 2, a: 1 } })).toBe(hash);
    expect(computeAuditHash({ ...base, seq: 2 })).not.toBe(hash);
    expect(computeAuditHash({ ...base, action: "worker.update" })).not.toBe(hash);
    expect(computeAuditHash({ ...base, detail: { a: 1, b: 3 } })).not.toBe(hash);
    expect(computeAuditHash({ ...base, occurredAt: new Date("2026-12-28T01:02:03.457Z") })).not.toBe(hash);
  });

  it("verifyAuditChain accepts a valid chain and detects tampering", () => {
    const one = buildRow(GENESIS_HASH, 1, { x: 1 });
    const two = buildRow(one.hash, 2, { x: 2 });
    const three = buildRow(two.hash, 3, { x: 3 });
    expect(verifyAuditChain([one, two, three])).toEqual({ ok: true, count: 3 });

    const tampered = { ...two, detail: { x: 99 } };
    expect(verifyAuditChain([one, tampered, three])).toEqual({ ok: false, count: 3, brokenAtSeq: 2 });

    const gap = { ...three, seq: 4 };
    expect(verifyAuditChain([one, two, gap]).ok).toBe(false);

    const brokenPrev = { ...two, prevHash: GENESIS_HASH };
    expect(verifyAuditChain([one, brokenPrev]).ok).toBe(false);
  });
});

describe("secret hashing", () => {
  it("verifies the right secret and rejects the wrong one", async () => {
    const hash = await hashSecret("123456");
    expect(hash).not.toContain("123456");
    expect(await verifySecret("123456", hash)).toBe(true);
    expect(await verifySecret("123457", hash)).toBe(false);
  });

  it("uses a fresh salt each time and rejects malformed stored values", async () => {
    const a = await hashSecret("same");
    const b = await hashSecret("same");
    expect(a).not.toBe(b);
    expect(await verifySecret("same", "nonsense")).toBe(false);
    expect(await verifySecret("same", null)).toBe(false);
    expect(await verifySecret("same", "scrypt$1$2$3$zz$zz")).toBe(false);
  });
});

describe("rbac", () => {
  it("only owners manage users and only staff read the dashboard", () => {
    expect(can("owner", "users.manage")).toBe(true);
    expect(can("engineer", "users.manage")).toBe(false);
    expect(can("timekeeper", "workers.write")).toBe(false);
    expect(can("timekeeper", "workers.read")).toBe(true);
    expect(can("engineer", "pay_components.write")).toBe(true);
    expect(can("worker", "dashboard.read")).toBe(false);
  });
});

describe("validation", () => {
  it("normalizes PH mobile numbers", () => {
    expect(normalizePhone("0917 123 4567")).toBe("09171234567");
    expect(normalizePhone("+639171234567")).toBe("09171234567");
    expect(normalizePhone("9171234567")).toBe("09171234567");
    expect(normalizePhone("12345")).toBe("12345");
  });

  it("rejects bad worker input and accepts valid input", () => {
    const bad = workerCreateSchema.safeParse({
      fullName: "A",
      phone: "123",
      pin: "12",
      workerCode: "!",
      trade: "",
      dateHired: "",
    });
    expect(bad.success).toBe(false);
    const ok = workerCreateSchema.safeParse({
      fullName: "Juan Dela Cruz",
      phone: "+63 917 123 4567",
      pin: "246810",
      workerCode: "w-001",
      baseRate: "650",
      trade: "Mason",
      dateHired: "2026-01-15",
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.phone).toBe("09171234567");
      expect(ok.data.workerCode).toBe("W-001");
      expect(ok.data.trade).toBe("Mason");
      expect(ok.data.photo).toBeNull();
      expect(ok.data.projectIds).toEqual([]);
    }
  });

  it("accepts optional crew photo and unique project ids", () => {
    const projectId = "11111111-1111-4111-8111-111111111111";
    const ok = workerCreateSchema.safeParse({
      fullName: "Juan Dela Cruz",
      phone: "09171234567",
      pin: "246810",
      workerCode: "W-001",
      baseRate: "650",
      trade: "",
      dateHired: "",
      photo: "data:image/jpeg;base64,AAAA",
      projectIds: [projectId, projectId],
    });
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(ok.data.photo).toBe("data:image/jpeg;base64,AAAA");
      expect(ok.data.projectIds).toEqual([projectId]);
    }

    const badPhoto = workerCreateSchema.safeParse({
      fullName: "Juan Dela Cruz",
      phone: "09171234567",
      pin: "246810",
      workerCode: "W-001",
      baseRate: "650",
      trade: "",
      dateHired: "",
      photo: "data:image/svg+xml;base64,AAAA",
    });
    expect(badPhoto.success).toBe(false);
  });

  it("bounds project coordinates and geofence radius", () => {
    const base = { code: "PRJ-1", name: "Site A", client: "", locationText: "", onsitePremium: "0" };
    expect(projectCreateSchema.safeParse({ ...base, latitude: "11.24", longitude: "125.0", geofenceRadiusM: "150" }).success).toBe(true);
    expect(projectCreateSchema.safeParse({ ...base, latitude: "95", longitude: "125.0", geofenceRadiusM: "150" }).success).toBe(false);
    expect(projectCreateSchema.safeParse({ ...base, latitude: "11.24", longitude: "125.0", geofenceRadiusM: "10" }).success).toBe(false);
    expect(projectCreateSchema.safeParse({ ...base, latitude: "", longitude: "125.0", geofenceRadiusM: "150" }).success).toBe(false);
  });

  it("accepts an optional JPEG project photo", () => {
    const base = {
      code: "PRJ-1",
      name: "Site A",
      client: "",
      locationText: "",
      onsitePremium: "0",
      latitude: "11.24",
      longitude: "125.0",
      geofenceRadiusM: "150",
    };
    const ok = projectCreateSchema.safeParse({ ...base, photo: "data:image/jpeg;base64,AAAA" });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.photo).toBe("data:image/jpeg;base64,AAAA");

    expect(projectCreateSchema.safeParse({ ...base, photo: "data:image/png;base64,AAAA" }).success).toBe(false);
    expect(projectCreateSchema.safeParse(base).success).toBe(true);
  });
});
