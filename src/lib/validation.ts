import { z } from "zod";
import { PHOTO_MAX_LENGTH, PHOTO_PREFIX } from "./photo";

export function normalizePhone(raw: string): string {
  let digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("63")) digits = `0${digits.slice(2)}`;
  else if (digits.length === 10 && digits.startsWith("9")) digits = `0${digits}`;
  return digits;
}

const phoneField = z
  .string()
  .trim()
  .transform(normalizePhone)
  .refine((v) => /^09\d{9}$/.test(v), "Enter a PH mobile number like 09171234567.");

const pinField = z.string().trim().regex(/^\d{6}$/, "PIN must be exactly 6 digits.");

const photoField = z
  .string()
  .trim()
  .max(PHOTO_MAX_LENGTH, "Photo is too large.")
  .refine(
    (v) => v === "" || (v.startsWith(PHOTO_PREFIX) && /^[A-Za-z0-9+/=]+$/.test(v.slice(PHOTO_PREFIX.length))),
    "Photo must be a JPEG image.",
  )
  .optional()
  .transform((v) => (v == null || v === "" ? null : v));

const projectIdListField = z
  .array(z.uuid("Invalid project."))
  .max(100, "Select fewer projects.")
  .optional()
  .transform((v) => [...new Set(v ?? [])]);

const dateField = (label: string) =>
  z
    .string()
    .trim()
    .refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), `${label} must be a valid date (YYYY-MM-DD).`);

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep this under ${max} characters.`)
    .nullish()
    .transform((v) => (v == null || v === "" ? null : v));

const optionalTime = z
  .string()
  .trim()
  .refine((v) => v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(v), "Use 24-hour time like 08:00 or 17:00.")
  .nullish()
  .transform((v) => (v == null || v === "" ? null : v));

function scheduleIssues(
  value: {
    shiftStart: string | null;
    shiftEnd: string | null;
    breakStart: string | null;
    breakEnd: string | null;
  },
  ctx: z.RefinementCtx,
  prefix = "",
) {
  const label = prefix ? `${prefix} ` : "";
  if ((value.shiftStart === null) !== (value.shiftEnd === null)) {
    ctx.addIssue({ code: "custom", path: [`${prefix}shiftEnd`], message: `Set both ${label}shift start and end.` });
  }
  if ((value.breakStart === null) !== (value.breakEnd === null)) {
    ctx.addIssue({ code: "custom", path: [`${prefix}breakEnd`], message: `Set both ${label}break start and end.` });
  }
  if (value.breakStart !== null && value.shiftStart === null) {
    ctx.addIssue({ code: "custom", path: [`${prefix}breakStart`], message: `Set the ${label}shift before adding a break.` });
  }
}

function numberField(label: string, opts: { min?: number; max?: number; integer?: boolean } = {}) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .refine((v) => /^-?\d+(\.\d+)?$/.test(v), `${label} must be a number.`)
    .transform((v) => Number(v))
    .refine((v) => Number.isFinite(v), `${label} must be a number.`)
    .refine((v) => opts.integer !== true || Number.isInteger(v), `${label} must be a whole number.`)
    .refine((v) => opts.min === undefined || v >= opts.min, `${label} must be at least ${opts.min}.`)
    .refine((v) => opts.max === undefined || v <= opts.max, `${label} must be at most ${opts.max}.`);
}

const codeField = (label: string) =>
  z
    .string()
    .trim()
    .min(2, `${label} needs at least 2 characters.`)
    .max(20, `${label} can be at most 20 characters.`)
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9][A-Z0-9-]*$/.test(v), `${label} can use letters, numbers, and dashes only.`);

const nameField = (label: string) =>
  z.string().trim().min(2, `${label} needs at least 2 characters.`).max(120, `${label} is too long.`);

export const staffLoginSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Password is required.").max(200),
});

export const payslipLookupSchema = z.object({
  fullName: nameField("Full name"),
  pin: pinField,
});

export const workerCreateSchema = z.object({
  fullName: nameField("Full name"),
  phone: phoneField,
  pin: pinField,
  workerCode: codeField("Crew member code"),
  baseRate: numberField("Base daily rate", { min: 0, max: 100000 }),
  trade: optionalText(100),
  dateHired: z.union([dateField("Date hired"), z.literal("")]).transform((v) => (v === "" ? null : v)),
  photo: photoField,
  projectIds: projectIdListField,
});

export const workerUpdateSchema = z.object({
  workerId: z.uuid("Invalid crew member."),
  fullName: nameField("Full name"),
  phone: phoneField,
  workerCode: codeField("Crew member code"),
  baseRate: numberField("Base daily rate", { min: 0, max: 100000 }),
  trade: optionalText(100),
  dateHired: z.union([dateField("Date hired"), z.literal("")]).transform((v) => (v === "" ? null : v)),
  address: optionalText(200),
  emergencyContactName: optionalText(120),
  emergencyContactPhone: z
    .string()
    .trim()
    .max(30)
    .transform((v) => (v === "" ? null : v)),
  photo: photoField,
  projectIds: projectIdListField,
});

export const workerPinSchema = z.object({
  workerId: z.uuid("Invalid crew member."),
  pin: pinField,
});

export const workerStatusSchema = z.object({
  workerId: z.uuid("Invalid crew member."),
  status: z.enum(["active", "inactive"]),
});

export const workerDeleteSchema = z.object({
  workerId: z.uuid("Invalid crew member."),
});

export const projectCreateSchema = z
  .object({
    code: codeField("Project code"),
    name: nameField("Project name"),
    client: optionalText(120),
    locationText: optionalText(200),
    latitude: numberField("Latitude", { min: -90, max: 90 }),
    longitude: numberField("Longitude", { min: -180, max: 180 }),
    geofenceRadiusM: numberField("Geofence radius", { min: 25, max: 5000, integer: true }),
    onsitePremium: numberField("Onsite premium", { min: 0, max: 100000 }),
    shiftStart: optionalTime,
    shiftEnd: optionalTime,
    breakStart: optionalTime,
    breakEnd: optionalTime,
    photo: photoField,
  })
  .superRefine((value, ctx) => scheduleIssues(value, ctx));

export const projectUpdateSchema = projectCreateSchema.and(z.object({ projectId: z.uuid("Invalid project.") }));

export const projectStatusSchema = z.object({
  projectId: z.uuid("Invalid project."),
  status: z.enum(["active", "archived"]),
});

export const projectDeleteSchema = z.object({
  projectId: z.uuid("Invalid project."),
});

export const assignmentCreateSchema = z
  .object({
    projectId: z.uuid("Invalid project."),
    workerId: z.uuid("Pick a crew member."),
    dailyRate: numberField("Daily rate", { min: 0, max: 100000 }),
    startDate: dateField("Start date"),
    overrideShiftStart: optionalTime,
    overrideShiftEnd: optionalTime,
    overrideBreakStart: optionalTime,
    overrideBreakEnd: optionalTime,
  })
  .superRefine((value, ctx) =>
    scheduleIssues(
      {
        shiftStart: value.overrideShiftStart,
        shiftEnd: value.overrideShiftEnd,
        breakStart: value.overrideBreakStart,
        breakEnd: value.overrideBreakEnd,
      },
      ctx,
      "override",
    ),
  );

export const assignmentEndSchema = z.object({
  assignmentId: z.uuid("Invalid assignment."),
  endDate: dateField("End date"),
});

export const assignmentDeleteSchema = z.object({
  assignmentId: z.uuid("Invalid assignment."),
});

export const groupCreateSchema = z.object({
  name: nameField("Crew name"),
});

export const groupDeleteSchema = z.object({
  groupId: z.uuid("Invalid crew."),
});

export const workerGroupSetSchema = z.object({
  workerId: z.uuid("Pick a crew member."),
  groupId: z.union([z.uuid("Invalid crew."), z.literal("")]),
  effectiveDate: dateField("Effective date"),
});

export const groupScheduleSetSchema = z
  .object({
    groupId: z.uuid("Pick a crew."),
    projectId: z.uuid("Pick a project."),
    startDate: dateField("Start date"),
    endDate: z.union([dateField("End date"), z.literal("")]).transform((v) => (v === "" ? null : v)),
  })
  .refine((v) => v.endDate === null || v.endDate >= v.startDate, {
    message: "End date cannot be before start date.",
  })
  .refine((v) => v.endDate === null || (Date.parse(v.endDate) - Date.parse(v.startDate)) / 86400000 <= 366, {
    message: "Keep a schedule range to 366 days or less.",
  });

export const groupScheduleClearSchema = z.object({
  groupId: z.uuid("Invalid crew."),
  workDate: dateField("Work date"),
});

export const payComponentCreateSchema = z.object({
  projectId: z.uuid("Invalid project."),
  name: z.string().trim().min(2, "Name needs at least 2 characters.").max(60, "Name is too long."),
  kind: z.enum(["earning", "deduction"]),
  calcMethod: z.enum(["fixed_per_cutoff", "per_day", "per_hour", "percent_of_basic", "manual"]),
  amount: numberField("Amount", { min: 0, max: 1000000 }),
});

export const payComponentToggleSchema = z.object({
  componentId: z.uuid("Invalid line item."),
  isActive: z.enum(["true", "false"]).transform((v) => v === "true"),
});

export const staffCreateSchema = z.object({
  fullName: nameField("Full name"),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(10, "Password needs at least 10 characters.").max(200),
  role: z.enum(["owner", "engineer", "timekeeper"]),
});

export const staffPasswordSchema = z.object({
  userId: z.uuid("Invalid user."),
  password: z.string().min(10, "Password needs at least 10 characters.").max(200),
});

export const staffStatusSchema = z.object({
  userId: z.uuid("Invalid user."),
  isActive: z.enum(["true", "false"]).transform((v) => v === "true"),
});

const deviceLabelField = z
  .string()
  .trim()
  .min(2, "Device label needs at least 2 characters.")
  .max(60, "Device label is too long.");

export const deviceRegisterSchema = z.object({
  label: deviceLabelField,
});

export const deviceAssignSchema = z.object({
  deviceId: z.uuid("Invalid device."),
  projectId: z.uuid("Pick a project."),
});

export const deviceUnassignSchema = z.object({
  assignmentId: z.uuid("Invalid kiosk assignment."),
});

export const deviceRevokeSchema = z.object({
  deviceId: z.uuid("Invalid device."),
});

export const manualPunchSchema = z.object({
  workerId: z.uuid("Pick a crew member."),
  projectId: z.uuid("Pick a project."),
  kind: z.enum(["clock_in", "clock_out"]),
  date: dateField("Work date"),
  time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 07:30."),
  note: z.string().trim().min(3, "Add a short reason for a manual punch.").max(300, "Reason is too long."),
});

export const attendanceReviewSchema = z
  .object({
    workerId: z.uuid("Invalid crew member."),
    projectId: z.uuid("Invalid project."),
    workDate: dateField("Work date"),
    status: z.enum(["approved", "flagged"]),
    note: optionalText(200),
  })
  .refine((v) => v.status !== "flagged" || (v.note !== null && v.note.length >= 3), {
    message: "Add a short reason when flagging a day.",
  });

export const payrollRunCreateSchema = z
  .object({
    projectId: z.uuid("Pick a project."),
    periodStart: dateField("Period start"),
    periodEnd: dateField("Period end"),
  })
  .refine((v) => v.periodEnd >= v.periodStart, { message: "Period end cannot be before period start." })
  .refine((v) => (Date.parse(v.periodEnd) - Date.parse(v.periodStart)) / 86400000 <= 35, {
    message: "Keep a payroll run to 35 days or less.",
  });

export const payrollRunActionSchema = z.object({
  runId: z.uuid("Invalid payroll run."),
});

export const weeklySheetEntrySchema = z.object({
  overtimeHours: numberField("Overtime hours", { min: 0, max: 744 }),
  allowance: numberField("Allowance", { min: 0, max: 1000000 }),
  deduction: numberField("Deduction", { min: 0, max: 1000000 }),
  caLiquidation: numberField("CA / Liquidation", { min: 0, max: 1000000 }),
});

export const idSchema = z.uuid();

export const PUNCH_SOURCE_LABELS: Record<string, string> = {
  kiosk: "Kiosk",
  phone: "Phone",
  manual: "Manual",
};

export const PAYROLL_STATUS_LABELS: Record<string, string> = {
  draft: "Draft",
  locked: "Locked",
  paid: "Paid",
};

export const CALC_METHOD_LABELS: Record<string, string> = {
  fixed_per_cutoff: "Fixed per cut-off",
  per_day: "Per day worked",
  per_hour: "Per hour worked",
  percent_of_basic: "Percent of basic pay",
  manual: "Manual entry",
};

export const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  engineer: "Engineer / Supervisor",
  timekeeper: "Timekeeper",
  worker: "Crew member",
};
