import "server-only";
import { eq } from "drizzle-orm";
import { computeAuditHash } from "./audit-hash";
import { auditHead, auditLog } from "./db/schema";
import type { Tx } from "./db";

export type AuditEntry = {
  actorUserId: string | null;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  detail?: Record<string, unknown>;
};

export async function appendAudit(tx: Tx, entry: AuditEntry): Promise<number> {
  const [head] = await tx.select().from(auditHead).where(eq(auditHead.id, 1)).for("update");
  if (!head) throw new Error("audit_head row is missing");
  const seq = head.lastSeq + 1;
  const occurredAt = new Date();
  const detail = entry.detail ?? {};
  const hash = computeAuditHash({
    prevHash: head.lastHash,
    seq,
    occurredAt,
    actorUserId: entry.actorUserId,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    detail,
  });
  await tx.insert(auditLog).values({
    seq,
    occurredAt,
    actorUserId: entry.actorUserId,
    actorRole: entry.actorRole,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    detail,
    prevHash: head.lastHash,
    hash,
  });
  await tx.update(auditHead).set({ lastSeq: seq, lastHash: hash }).where(eq(auditHead.id, 1));
  return seq;
}
