import { randomBytes } from "node:crypto";
import process from "node:process";
import postgres from "postgres";
import { hashSecret } from "../src/lib/auth/crypto";
import { GENESIS_HASH, computeAuditHash } from "../src/lib/audit-hash";

if (!process.env.DATABASE_URL) {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // rely on the environment
  }
}

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set");
    process.exit(1);
  }

  const email = (process.env.OWNER_EMAIL ?? "owner@site.local").trim().toLowerCase();
  const name = (process.env.OWNER_NAME ?? "Site Owner").trim();
  let password = process.env.OWNER_PASSWORD ?? "";
  let generated = false;
  if (!password) {
    password = randomBytes(12).toString("base64url");
    generated = true;
  }
  if (password.length < 10) {
    console.error("OWNER_PASSWORD must be at least 10 characters");
    process.exit(1);
  }

  const sql = postgres(process.env.DATABASE_URL, { max: 1, prepare: false });
  try {
    const existing = await sql`select id from users where email = ${email} limit 1`;
    if (existing.length > 0) {
      console.log(`Owner ${email} already exists. Nothing to do.`);
      return;
    }

    const passwordHash = await hashSecret(password);

    await sql.begin(async (tx) => {
      const [user] = await tx<{ id: string }[]>`
        insert into users (role, full_name, email, password_hash)
        values ('owner', ${name}, ${email}, ${passwordHash})
        returning id
      `;
      const [head] = await tx<{ last_seq: number; last_hash: string }[]>`
        select last_seq, last_hash from audit_head where id = 1 for update
      `;
      const lastSeq = Number(head?.last_seq ?? 0);
      const prevHash = head?.last_hash ?? GENESIS_HASH;
      const seq = lastSeq + 1;
      const occurredAt = new Date();
      const detail = { email, name };
      const hash = computeAuditHash({
        prevHash,
        seq,
        occurredAt,
        actorUserId: user.id,
        actorRole: "system",
        action: "setup.owner_created",
        entityType: "user",
        entityId: user.id,
        detail,
      });
      await tx`
        insert into audit_log (seq, occurred_at, actor_user_id, actor_role, action, entity_type, entity_id, detail, prev_hash, hash)
        values (${seq}, ${occurredAt}, ${user.id}, 'system', 'setup.owner_created', 'user', ${user.id}, ${tx.json(detail)}, ${prevHash}, ${hash})
      `;
      await tx`update audit_head set last_seq = ${seq}, last_hash = ${hash} where id = 1`;
    });

    console.log(`Owner created: ${email}`);
    if (generated) console.log(`Generated password: ${password}`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
