import type { Role } from "@/types/domain";

export type AppRole = Role | "ANON";

export type AppPermission =
  | "SHIFT_MANAGE"
  | "FACILITY_MANAGE"
  | "OPERATOR_MANAGE"
  | "SETTINGS_MANAGE"
  | "ASSIGNMENT_MANUAL_MOVE"
  | "ATTENDANCE_MANAGE"
  | "MESSAGES_RETRY"
  | "AUDIT_VIEW"
  | "USERS_MANAGE"
  | "WORK_ORDER_EXPORT"
  | "KPI_VIEW"
  | "BOARD_VIEW";

const ROLE_PERMISSIONS: Record<AppRole, Set<AppPermission>> = {
  ADMIN: new Set<AppPermission>([
    "SHIFT_MANAGE",
    "FACILITY_MANAGE",
    "OPERATOR_MANAGE",
    "SETTINGS_MANAGE",
    "ASSIGNMENT_MANUAL_MOVE",
    "ATTENDANCE_MANAGE",
    "MESSAGES_RETRY",
    "AUDIT_VIEW",
    "USERS_MANAGE",
    "WORK_ORDER_EXPORT",
    "KPI_VIEW",
    "BOARD_VIEW"
  ]),
  MANAGER: new Set<AppPermission>([
    "SHIFT_MANAGE",
    "FACILITY_MANAGE",
    "OPERATOR_MANAGE",
    "SETTINGS_MANAGE",
    "ASSIGNMENT_MANUAL_MOVE",
    "ATTENDANCE_MANAGE",
    "MESSAGES_RETRY",
    "AUDIT_VIEW",
    "WORK_ORDER_EXPORT",
    "KPI_VIEW",
    "BOARD_VIEW"
  ]),
  VIEWER: new Set<AppPermission>(["BOARD_VIEW", "WORK_ORDER_EXPORT", "KPI_VIEW"]),
  ANON: new Set<AppPermission>([])
};

function isRbacDisabled(): boolean {
  return process.env.NEXT_PUBLIC_RBAC_DISABLED === "true";
}

export function normalizeRole(role: unknown): AppRole {
  if (role === "ADMIN" || role === "MANAGER" || role === "VIEWER") {
    return role;
  }
  return "ANON";
}

export function hasPermission(role: AppRole, permission: AppPermission): boolean {
  if (isRbacDisabled()) {
    return role !== "ANON";
  }
  return ROLE_PERMISSIONS[role].has(permission);
}

export function listPermissions(role: AppRole): AppPermission[] {
  if (isRbacDisabled()) {
    return role === "ANON" ? [] : [...ROLE_PERMISSIONS.ADMIN];
  }
  return [...ROLE_PERMISSIONS[role]];
}
