import { createHash } from "node:crypto";

export const GENESIS_HASH = "0".repeat(64);

export type AuditHashInput = {
  prevHash: string;
  seq: number;
  occurredAt: Date;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  detail: Record<string, unknown>;
};

export function canonicalJson(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("Audit detail contains a non-finite number");
    return JSON.stringify(value);
  }
  if (typeof value === "string" || typeof value === "boolean") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
  }
  throw new Error(`Audit detail contains an unsupported value of type ${typeof value}`);
}

export function computeAuditHash(input: AuditHashInput): string {
  const payload = [
    input.prevHash,
    String(input.seq),
    input.occurredAt.toISOString(),
    input.actorUserId ?? "",
    input.actorRole,
    input.action,
    input.entityType,
    input.entityId,
    canonicalJson(input.detail),
  ].join("\n");
  return createHash("sha256").update(payload).digest("hex");
}

export type AuditRow = {
  seq: number;
  occurredAt: Date;
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  detail: Record<string, unknown>;
  prevHash: string;
  hash: string;
};

export type ChainCheck = { ok: true; count: number } | { ok: false; count: number; brokenAtSeq: number };

export function verifyAuditChain(rows: AuditRow[]): ChainCheck {
  let prevHash = GENESIS_HASH;
  let expectedSeq = 1;
  for (const row of rows) {
    if (row.seq !== expectedSeq) return { ok: false, count: rows.length, brokenAtSeq: row.seq };
    if (row.prevHash !== prevHash) return { ok: false, count: rows.length, brokenAtSeq: row.seq };
    const recomputed = computeAuditHash({ ...row });
    if (recomputed !== row.hash) return { ok: false, count: rows.length, brokenAtSeq: row.seq };
    prevHash = row.hash;
    expectedSeq += 1;
  }
  return { ok: true, count: rows.length };
}
