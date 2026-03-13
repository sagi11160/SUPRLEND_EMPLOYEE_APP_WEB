import { render, screen } from "@testing-library/react";

const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockUseRealtimeCollection = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace
  })
}));

jest.mock("@/lib/firebase-client", () => ({
  db: {},
  firebaseAuth: {},
  firebaseClientApp: {}
}));

jest.mock("firebase/firestore", () => ({
  collection: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
  orderBy: jest.fn(),
  onSnapshot: jest.fn(() => jest.fn()),
  doc: jest.fn(),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  addDoc: jest.fn(),
  deleteDoc: jest.fn(),
  serverTimestamp: jest.fn(),
  writeBatch: jest.fn()
}));

jest.mock("@/hooks/useRealtimeCollection", () => ({
  useRealtimeCollection: (...args: unknown[]) => mockUseRealtimeCollection(...args)
}));

jest.mock("@/hooks/useSystemCustomization", () => ({
  useSystemCustomization: () => ({
    menuLabels: {
      shifts: "משמרות",
      operators: "עובדים",
      facilities: "מתקנים",
      board: "לוח שיבוץ",
      workorder: "סידור עבודה",
      whatsapp: "ווטסאפ",
      messages: "הודעות",
      messageTracking: "מעקב הודעות",
      kpi: "דשבורדים",
      users: "משתמשים",
      settings: "הגדרות"
    },
    systemTexts: {},
    loaded: true
  })
}));

jest.mock("@/lib/api-config", () => ({
  API_BASE: "http://localhost:3001"
}));

import { DashboardApp } from "@/components/DashboardApp";

function setSessionUser(user: { fullName: string; email: string; role: string; permissions: { screens: string[]; functions: string[] } | null }) {
  sessionStorage.setItem("currentUser", JSON.stringify(user));
}

describe("DashboardApp RBAC tabs", () => {
  beforeEach(() => {
    mockPush.mockReset();
    mockReplace.mockReset();
    sessionStorage.clear();
    mockUseRealtimeCollection.mockImplementation((collectionName: string) => {
      if (collectionName === "shifts") {
        return {
          rows: [
            {
              id: "shift_1",
              title: "Shift A",
              startAt: "2026-02-01T08:00:00.000Z",
              endAt: "2026-02-01T16:00:00.000Z",
              status: "DRAFT",
              timezone: "Asia/Jerusalem",
              settingsOverrideId: null,
              createdBy: "admin",
              createdAt: "2026-01-01",
              updatedAt: "2026-01-01"
            }
          ],
          loading: false,
          error: null
        };
      }
      return {
        rows: [],
        loading: false,
        error: null
      };
    });
  });

  test("ADMIN sees all tabs", () => {
    setSessionUser({
      fullName: "Admin User",
      email: "admin@example.com",
      role: "ADMIN",
      permissions: null
    });

    const { container } = render(<DashboardApp />);

    // Check sidebar nav items specifically (avoids matching content area buttons)
    const sidebarButtons = container.querySelectorAll(".sidebar-nav-item");
    const labels = Array.from(sidebarButtons).map(b => b.textContent?.trim());

    // Labels include emoji prefix (e.g. "📅משמרות"), so check with includes
    expect(labels.some(l => l?.includes("משמרות"))).toBe(true);
    expect(labels.some(l => l?.includes("מתקנים"))).toBe(true);
    expect(labels.some(l => l?.includes("ווטסאפ"))).toBe(true);
    expect(labels.some(l => l?.includes("משתמשים"))).toBe(true);
    expect(labels.some(l => l?.includes("הגדרות"))).toBe(true);
  });

  test("User with limited permissions sees only permitted tabs", () => {
    setSessionUser({
      fullName: "Viewer User",
      email: "viewer@example.com",
      role: "VIEWER",
      permissions: { screens: ["board", "workorder", "kpi"], functions: [] }
    });

    render(<DashboardApp />);

    expect(screen.getByRole("button", { name: /לוח שיבוץ/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /סידור עבודה/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /דשבורדים/ })).toBeInTheDocument();

    expect(screen.queryByRole("button", { name: /משמרות/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /עובדים/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /הגדרות/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /משתמשים/ })).not.toBeInTheDocument();
  });
});
