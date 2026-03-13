import {
  hasPermission,
  listPermissions,
  normalizeRole,
  type AppPermission
} from "@/domain/rbac/permissions";

const CORE_ADMIN_ONLY: AppPermission[] = ["USERS_MANAGE"];
const CORE_MANAGER_AND_ADMIN: AppPermission[] = [
  "SHIFT_MANAGE",
  "FACILITY_MANAGE",
  "OPERATOR_MANAGE",
  "SETTINGS_MANAGE",
  "ASSIGNMENT_MANUAL_MOVE",
  "ATTENDANCE_MANAGE",
  "MESSAGES_RETRY",
  "AUDIT_VIEW"
];
const VIEWER_CAPABILITIES: AppPermission[] = ["BOARD_VIEW", "WORK_ORDER_EXPORT", "KPI_VIEW"];

describe("RBAC permissions", () => {
  test("normalizeRole handles unknown values as ANON", () => {
    expect(normalizeRole(undefined)).toBe("ANON");
    expect(normalizeRole("")).toBe("ANON");
    expect(normalizeRole("INVALID")).toBe("ANON");
  });

  test("normalizeRole keeps valid roles", () => {
    expect(normalizeRole("ADMIN")).toBe("ADMIN");
    expect(normalizeRole("MANAGER")).toBe("MANAGER");
    expect(normalizeRole("VIEWER")).toBe("VIEWER");
  });

  test("admin has all functional permissions", () => {
    const all = [
      ...CORE_ADMIN_ONLY,
      ...CORE_MANAGER_AND_ADMIN,
      ...VIEWER_CAPABILITIES
    ];
    for (const permission of all) {
      expect(hasPermission("ADMIN", permission)).toBe(true);
    }
  });

  test("manager has operational permissions but not users manage", () => {
    for (const permission of CORE_MANAGER_AND_ADMIN) {
      expect(hasPermission("MANAGER", permission)).toBe(true);
    }
    for (const permission of VIEWER_CAPABILITIES) {
      expect(hasPermission("MANAGER", permission)).toBe(true);
    }
    for (const permission of CORE_ADMIN_ONLY) {
      expect(hasPermission("MANAGER", permission)).toBe(false);
    }
  });

  test("viewer can only view board/workorder/kpi", () => {
    for (const permission of VIEWER_CAPABILITIES) {
      expect(hasPermission("VIEWER", permission)).toBe(true);
    }
    for (const permission of [...CORE_MANAGER_AND_ADMIN, ...CORE_ADMIN_ONLY]) {
      expect(hasPermission("VIEWER", permission)).toBe(false);
    }
  });

  test("anon has no permissions", () => {
    const all = [
      ...CORE_ADMIN_ONLY,
      ...CORE_MANAGER_AND_ADMIN,
      ...VIEWER_CAPABILITIES
    ];
    for (const permission of all) {
      expect(hasPermission("ANON", permission)).toBe(false);
    }
  });

  test("listPermissions is deterministic and non-empty for known roles", () => {
    const admin = listPermissions("ADMIN").sort();
    const manager = listPermissions("MANAGER").sort();
    const viewer = listPermissions("VIEWER").sort();
    const anon = listPermissions("ANON").sort();

    expect(admin.length).toBeGreaterThan(manager.length);
    expect(manager.length).toBeGreaterThan(viewer.length);
    expect(viewer.length).toBeGreaterThan(0);
    expect(anon.length).toBe(0);
    expect(admin).toContain("USERS_MANAGE");
    expect(manager).not.toContain("USERS_MANAGE");
  });
});
