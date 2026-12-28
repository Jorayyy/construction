import { sql } from "drizzle-orm";
import {
  bigint,
  bigserial,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("user_role", ["owner", "engineer", "timekeeper", "worker"]);
export const workerStatusEnum = pgEnum("worker_status", ["active", "inactive"]);
export const projectStatusEnum = pgEnum("project_status", ["active", "archived"]);
export const componentKindEnum = pgEnum("component_kind", ["earning", "deduction"]);
export const calcMethodEnum = pgEnum("calc_method", [
  "fixed_per_cutoff",
  "per_day",
  "per_hour",
  "percent_of_basic",
  "manual",
]);

const createdAt = timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow();

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    role: roleEnum("role").notNull(),
    fullName: text("full_name").notNull(),
    phone: text("phone").unique(),
    email: text("email").unique(),
    passwordHash: text("password_hash"),
    pinHash: text("pin_hash"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt,
    updatedAt,
  },
  (t) => [
    check(
      "users_login_shape",
      sql`(${t.role} = 'worker' AND ${t.phone} IS NOT NULL AND ${t.pinHash} IS NOT NULL) OR (${t.role} <> 'worker' AND ${t.email} IS NOT NULL AND ${t.passwordHash} IS NOT NULL)`,
    ),
    index("users_role_idx").on(t.role),
  ],
);

export const workers = pgTable("workers", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "restrict" }),
  workerCode: text("worker_code").notNull().unique(),
  trade: text("trade").notNull().default(""),
  dateHired: date("date_hired", { mode: "string" }),
  address: text("address"),
  emergencyContactName: text("emergency_contact_name"),
  emergencyContactPhone: text("emergency_contact_phone"),
  status: workerStatusEnum("status").notNull().default("active"),
});

export const projects = pgTable(
  "projects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    client: text("client"),
    locationText: text("location_text"),
    latitude: doublePrecision("latitude").notNull(),
    longitude: doublePrecision("longitude").notNull(),
    geofenceRadiusM: integer("geofence_radius_m").notNull().default(150),
    status: projectStatusEnum("status").notNull().default("active"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    check(
      "projects_geo_range",
      sql`${t.latitude} BETWEEN -90 AND 90 AND ${t.longitude} BETWEEN -180 AND 180 AND ${t.geofenceRadiusM} BETWEEN 25 AND 5000`,
    ),
  ],
);

export const projectAssignments = pgTable(
  "project_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    workerId: uuid("worker_id")
      .notNull()
      .references(() => workers.userId, { onDelete: "restrict" }),
    dailyRate: numeric("daily_rate", { precision: 12, scale: 2 }).notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    check("assignments_rate_non_negative", sql`${t.dailyRate} >= 0`),
    check("assignments_date_order", sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`),
    uniqueIndex("assignments_open_unique")
      .on(t.projectId, t.workerId)
      .where(sql`${t.endDate} IS NULL`),
    index("assignments_project_idx").on(t.projectId),
    index("assignments_worker_idx").on(t.workerId),
  ],
);

export const payComponents = pgTable(
  "pay_components",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    name: text("name").notNull(),
    kind: componentKindEnum("kind").notNull(),
    calcMethod: calcMethodEnum("calc_method").notNull(),
    amount: numeric("amount", { precision: 12, scale: 4 }).notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    check("pay_components_amount_non_negative", sql`${t.amount} >= 0`),
    check(
      "pay_components_percent_cap",
      sql`${t.calcMethod} <> 'percent_of_basic' OR ${t.amount} <= 100`,
    ),
    uniqueIndex("pay_components_project_name_unique").on(t.projectId, t.name),
    index("pay_components_project_idx").on(t.projectId),
  ],
);

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt,
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const loginThrottle = pgTable("login_throttle", {
  key: text("key").primaryKey(),
  failCount: integer("fail_count").notNull().default(0),
  firstFailAt: timestamp("first_fail_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  lockedUntil: timestamp("locked_until", { withTimezone: true, mode: "date" }),
});

export const auditHead = pgTable(
  "audit_head",
  {
    id: integer("id").primaryKey(),
    lastSeq: bigint("last_seq", { mode: "number" }).notNull().default(0),
    lastHash: text("last_hash").notNull(),
  },
  (t) => [check("audit_head_singleton", sql`${t.id} = 1`)],
);

export const auditLog = pgTable(
  "audit_log",
  {
    seq: bigserial("seq", { mode: "number" }).primaryKey(),
    id: uuid("id").notNull().defaultRandom(),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "restrict" }),
    actorRole: text("actor_role").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default(sql`'{}'::jsonb`),
    prevHash: text("prev_hash").notNull(),
    hash: text("hash").notNull(),
  },
  (t) => [
    index("audit_log_entity_idx").on(t.entityType, t.entityId),
    index("audit_log_occurred_idx").on(t.occurredAt),
  ],
);
