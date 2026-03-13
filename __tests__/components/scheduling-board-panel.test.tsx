import { render, screen } from "@testing-library/react";
import type { Assignment, Facility, Operator, Shift } from "@/types/domain";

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
  getDoc: jest.fn(() => Promise.resolve({ exists: () => false, data: () => ({}) })),
  getDocs: jest.fn(() => Promise.resolve({ docs: [], empty: true })),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  addDoc: jest.fn(),
  deleteDoc: jest.fn(),
  serverTimestamp: jest.fn(),
  writeBatch: jest.fn(() => ({ set: jest.fn(), commit: jest.fn(() => Promise.resolve()) })),
  Timestamp: { now: jest.fn() }
}));

jest.mock("@/services/firestore-client-ops", () => ({
  toggleAchmash: jest.fn(),
  startBreak: jest.fn(),
  endBreak: jest.fn()
}));
jest.mock("@/services/callables", () => ({
  callManualMoveAssignment: jest.fn()
}));

jest.mock("@/hooks/useRealtimeCollection", () => ({
  useRealtimeCollection: () => ({ rows: [], loading: false, error: null })
}));

jest.mock("@/lib/api-config", () => ({
  API_BASE: "http://localhost:3001"
}));

// Import after mocks are set up
import { SchedulingBoardPanel } from "@/components/scheduling/SchedulingBoardPanel";

const shift: Shift = {
  id: "shift_1",
  title: "משמרת ערב",
  startAt: "2026-02-01T14:00:00.000Z",
  endAt: "2026-02-01T22:00:00.000Z",
  status: "PUBLISHED",
  timezone: "Asia/Jerusalem",
  settingsOverrideId: null,
  createdBy: "admin",
  createdAt: "2026-01-20",
  updatedAt: "2026-01-20"
};

const facilities: Facility[] = [
  {
    id: "facility_1",
    name: "גלגל ענק",
    active: true,
    defaultCapacity: 3,
    defaultMinCertified: 1,
    defaultMaxNonCertified: null,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  }
];

const operators: Operator[] = [
  {
    id: "op_1",
    fullName: "דנה כהן",
    phoneE164: "+972501111111",
    phoneRaw: "0501111111",
    nationalId: "111111111",
    city: "חיפה",
    active: true,
    certLevel: 2,
    skills: ["anchor"],
    reliabilityScore: 90,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  }
];

const assignments: Assignment[] = [
  {
    id: "a_1",
    shiftId: "shift_1",
    operatorId: "op_1",
    facilityId: "facility_1",
    slotIndex: 0,
    status: "ASSIGNED",
    byEngine: true,
    overrideReason: null,
    createdBy: "engine",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  }
];

describe("SchedulingBoardPanel", () => {
  test("renders empty-state when shift is not selected", () => {
    render(
      <SchedulingBoardPanel
        selectedShift={null}
        operators={operators}
        facilities={facilities}
        assignments={assignments}
      />
    );
    expect(screen.getByText("לוח השיבוץ ממתין למשמרת")).toBeInTheDocument();
  });

  test("read-only mode hides standby action buttons", () => {
    render(
      <SchedulingBoardPanel
        selectedShift={shift}
        operators={operators}
        facilities={facilities}
        assignments={assignments}
        canEdit={false}
      />
    );

    // The operator name should render (may appear multiple times)
    expect(screen.getAllByText("דנה כהן").length).toBeGreaterThan(0);
    // Standby button should not appear in read-only mode
    expect(screen.queryByText("גיבוי")).not.toBeInTheDocument();
  });

  test("editable mode renders standby action for assigned operators", () => {
    render(
      <SchedulingBoardPanel
        selectedShift={shift}
        operators={operators}
        facilities={facilities}
        assignments={assignments}
        canEdit
      />
    );
    // Operator should be visible (may appear multiple times)
    expect(screen.getAllByText("דנה כהן").length).toBeGreaterThan(0);
    // Standby button should appear in editable mode
    expect(screen.getByText("גיבוי")).toBeInTheDocument();
  });
});
