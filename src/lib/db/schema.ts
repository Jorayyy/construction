import { sql } from "drizzle-orm";
import type { PayLine } from "../payroll";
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
export const punchKindEnum = pgEnum("punch_kind", ["clock_in", "clock_out"]);
export const punchSourceEnum = pgEnum("punch_source", ["kiosk", "phone", "manual"]);
export const reviewStatusEnum = pgEnum("review_status", ["approved", "flagged"]);
export const payrollStatusEnum = pgEnum("payroll_status", ["draft", "locked", "paid"]);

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
  baseRate: numeric("base_rate", { precision: 12, scale: 2 }).notNull().default("0"),
  trade: text("trade").notNull().default(""),
  photo: text("photo"),
  dateHired: date("date_hired", { mode: "string" }),
  address: text("address"),
  emergencyContactName: text("emergency_contact_name"),
  emergencyContactPhone: text("emergency_contact_phone"),
  status: workerStatusEnum("status").notNull().default("active"),
  deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
}, (t) => [
  check("workers_base_rate_non_negative", sql`${t.baseRate} >= 0`),
  check("workers_photo_size", sql`${t.photo} IS NULL OR length(${t.photo}) <= 200000`),
]);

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
    photo: text("photo"),
    geofenceRadiusM: integer("geofence_radius_m").notNull().default(150),
    onsitePremium: numeric("onsite_premium", { precision: 12, scale: 2 }).notNull().default("0"),
    shiftStart: text("shift_start"),
    shiftEnd: text("shift_end"),
    breakStart: text("break_start"),
    breakEnd: text("break_end"),
    status: projectStatusEnum("status").notNull().default("active"),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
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
    check("projects_onsite_premium_non_negative", sql`${t.onsitePremium} >= 0`),
    check("projects_photo_size", sql`${t.photo} IS NULL OR length(${t.photo}) <= 200000`),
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
    overrideShiftStart: text("override_shift_start"),
    overrideShiftEnd: text("override_shift_end"),
    overrideBreakStart: text("override_break_start"),
    overrideBreakEnd: text("override_break_end"),
    deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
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

export const groups = pgTable(
  "groups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [index("groups_name_idx").on(t.name)],
);

export const groupMembers = pgTable(
  "group_members",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "restrict" }),
    workerId: uuid("worker_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    check("group_members_date_order", sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`),
    uniqueIndex("group_members_open_worker_unique")
      .on(t.workerId)
      .where(sql`${t.endDate} IS NULL`),
    index("group_members_group_idx").on(t.groupId),
    index("group_members_worker_idx").on(t.workerId),
  ],
);

export const groupSchedules = pgTable(
  "group_schedules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "restrict" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    workDate: date("work_date", { mode: "string" }).notNull(),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    uniqueIndex("group_schedules_group_day_unique").on(t.groupId, t.workDate),
    index("group_schedules_day_idx").on(t.workDate),
    index("group_schedules_project_idx").on(t.projectId),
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

export const devices = pgTable("devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  label: text("label").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  isActive: boolean("is_active").notNull().default(true),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" }),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "date" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
  createdAt,
});

export const kioskAssignments = pgTable(
  "kiosk_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: uuid("device_id")
      .notNull()
      .references(() => devices.id, { onDelete: "restrict" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    workDate: date("work_date", { mode: "string" }).notNull(),
    assignedBy: uuid("assigned_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    unassignedBy: uuid("unassigned_by").references(() => users.id, { onDelete: "restrict" }),
    unassignedAt: timestamp("unassigned_at", { withTimezone: true, mode: "date" }),
  },
  (t) => [
    check(
      "kiosk_assignments_unassign_after_assign",
      sql`${t.unassignedAt} IS NULL OR ${t.unassignedAt} >= ${t.assignedAt}`,
    ),
    uniqueIndex("kiosk_assignments_active_device_day_unique")
      .on(t.deviceId, t.workDate)
      .where(sql`${t.unassignedAt} IS NULL`),
    index("kiosk_assignments_project_day_idx").on(t.projectId, t.workDate),
    index("kiosk_assignments_device_day_idx").on(t.deviceId, t.workDate),
  ],
);

export const attendancePunches = pgTable(
  "attendance_punches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientId: uuid("client_id").notNull().unique(),
    workerId: uuid("worker_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    deviceId: uuid("device_id").references(() => devices.id, { onDelete: "restrict" }),
    kind: punchKindEnum("kind").notNull(),
    source: punchSourceEnum("source").notNull(),
    punchedAt: timestamp("punched_at", { withTimezone: true, mode: "date" }).notNull(),
    receivedAt: timestamp("received_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    accuracyM: doublePrecision("accuracy_m"),
    distanceM: doublePrecision("distance_m"),
    withinGeofence: boolean("within_geofence"),
    selfie: text("selfie"),
    note: text("note"),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "restrict" }),
    createdAt,
  },
  (t) => [
    check(
      "punches_source_shape",
      sql`(${t.source} = 'manual' AND ${t.withinGeofence} IS NULL AND ${t.note} IS NOT NULL AND ${t.latitude} IS NULL AND ${t.longitude} IS NULL)
        OR (${t.source} <> 'manual' AND ${t.withinGeofence} IS NOT NULL AND ${t.latitude} IS NOT NULL AND ${t.longitude} IS NOT NULL AND ${t.selfie} IS NOT NULL)`,
    ),
    check(
      "punches_geo_range",
      sql`${t.latitude} IS NULL OR (${t.latitude} BETWEEN -90 AND 90 AND ${t.longitude} BETWEEN -180 AND 180)`,
    ),
    check("punches_selfie_size", sql`${t.selfie} IS NULL OR length(${t.selfie}) <= 400000`),
    index("punches_worker_day_idx").on(t.workerId, t.punchedAt),
    index("punches_project_day_idx").on(t.projectId, t.punchedAt),
  ],
);

export const attendanceReviews = pgTable(
  "attendance_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workerId: uuid("worker_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    workDate: date("work_date", { mode: "string" }).notNull(),
    status: reviewStatusEnum("status").notNull(),
    note: text("note"),
    reviewedBy: uuid("reviewed_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
  },
  (t) => [
    index("reviews_day_idx").on(t.workDate),
    index("reviews_worker_day_idx").on(t.workerId, t.workDate),
  ],
);

export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    projectId: uuid("project_id")
      .notNull()
      .references(() => projects.id, { onDelete: "restrict" }),
    periodStart: date("period_start", { mode: "string" }).notNull(),
    periodEnd: date("period_end", { mode: "string" }).notNull(),
    status: payrollStatusEnum("status").notNull().default("draft"),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    lockedAt: timestamp("locked_at", { withTimezone: true, mode: "date" }),
    lockedBy: uuid("locked_by").references(() => users.id, { onDelete: "restrict" }),
    paidAt: timestamp("paid_at", { withTimezone: true, mode: "date" }),
    paidBy: uuid("paid_by").references(() => users.id, { onDelete: "restrict" }),
  },
  (t) => [
    check("payroll_runs_period_order", sql`${t.periodEnd} >= ${t.periodStart}`),
    uniqueIndex("payroll_runs_project_period_unique").on(t.projectId, t.periodStart, t.periodEnd),
    index("payroll_runs_project_idx").on(t.projectId),
  ],
);

export const payrollItems = pgTable(
  "payroll_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id")
      .notNull()
      .references(() => payrollRuns.id, { onDelete: "restrict" }),
    workerId: uuid("worker_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    workerName: text("worker_name").notNull(),
    workerCode: text("worker_code").notNull(),
    dailyRate: numeric("daily_rate", { precision: 12, scale: 2 }).notNull(),
    daysWorked: numeric("days_worked", { precision: 6, scale: 2 }).notNull(),
    hoursWorked: numeric("hours_worked", { precision: 7, scale: 2 }).notNull(),
    basicPay: numeric("basic_pay", { precision: 12, scale: 2 }).notNull(),
    lines: jsonb("lines").$type<PayLine[]>().notNull().default(sql`'[]'::jsonb`),
    grossPay: numeric("gross_pay", { precision: 12, scale: 2 }).notNull(),
    totalDeductions: numeric("total_deductions", { precision: 12, scale: 2 }).notNull(),
    netPay: numeric("net_pay", { precision: 12, scale: 2 }).notNull(),
    createdAt,
  },
  (t) => [
    uniqueIndex("payroll_items_run_worker_unique").on(t.runId, t.workerId),
    index("payroll_items_worker_idx").on(t.workerId),
  ],
);

export const weeklySheetEntries = pgTable(
  "weekly_sheet_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    workerId: uuid("worker_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    overtimeHours: numeric("overtime_hours", { precision: 6, scale: 2 }).notNull(),
    allowance: numeric("allowance", { precision: 12, scale: 2 }).notNull(),
    deduction: numeric("deduction", { precision: 12, scale: 2 }).notNull(),
    caLiquidation: numeric("ca_liquidation", { precision: 12, scale: 2 }).notNull(),
    updatedBy: uuid("updated_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    createdAt,
    updatedAt,
  },
  (t) => [
    check(
      "weekly_sheet_entries_non_negative",
      sql`${t.overtimeHours} >= 0 AND ${t.allowance} >= 0 AND ${t.deduction} >= 0 AND ${t.caLiquidation} >= 0`,
    ),
    uniqueIndex("weekly_sheet_entries_week_worker_unique").on(t.weekStart, t.workerId),
    index("weekly_sheet_entries_week_idx").on(t.weekStart),
    index("weekly_sheet_entries_worker_idx").on(t.workerId),
  ],
);

export const payrollSnapshots = pgTable(
  "payroll_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    weekStart: date("week_start", { mode: "string" }).notNull().unique(),
    payload: jsonb("payload").notNull(),
    savedBy: uuid("saved_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    savedAt: timestamp("saved_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (t) => [index("payroll_snapshots_week_idx").on(t.weekStart)],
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
