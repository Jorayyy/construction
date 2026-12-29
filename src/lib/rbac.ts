export const ROLES = ["owner", "engineer", "timekeeper", "worker"] as const;
export type Role = (typeof ROLES)[number];

export const STAFF_ROLES = ["owner", "engineer", "timekeeper"] as const;

const PERMISSIONS = {
  "dashboard.read": ["owner", "engineer", "timekeeper"],
  "workers.read": ["owner", "engineer", "timekeeper"],
  "workers.write": ["owner", "engineer"],
  "projects.read": ["owner", "engineer", "timekeeper"],
  "projects.write": ["owner", "engineer"],
  "assignments.write": ["owner", "engineer"],
  "pay_components.write": ["owner", "engineer"],
  "attendance.read": ["owner", "engineer", "timekeeper"],
  "attendance.adjust": ["owner", "engineer", "timekeeper"],
  "devices.manage": ["owner", "engineer"],
  "payroll.read": ["owner", "engineer"],
  "payroll.write": ["owner", "engineer"],
  "payroll.lock": ["owner"],
  "users.manage": ["owner"],
  "audit.read": ["owner", "engineer"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: Role, permission: Permission): boolean {
  return (PERMISSIONS[permission] as readonly Role[]).includes(role);
}

export function isStaff(role: Role): boolean {
  return role !== "worker";
}
