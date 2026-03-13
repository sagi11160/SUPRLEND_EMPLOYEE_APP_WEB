import * as XLSX from "xlsx";
import { assignmentsToCsv, buildWorkOrderWorkbook, workbookToXlsxBuffer } from "@/services/work-order-export";
import type { Assignment, Facility, Operator, Shift } from "@/types/domain";

const shift: Shift = {
  id: "shift_1",
  title: "משמרת ערב",
  startAt: "2026-02-01T14:00:00.000Z",
  endAt: "2026-02-01T22:00:00.000Z",
  status: "PUBLISHED",
  timezone: "Asia/Jerusalem",
  settingsOverrideId: null,
  createdBy: "admin",
  createdAt: "2026-01-20T00:00:00.000Z",
  updatedAt: "2026-01-20T00:00:00.000Z"
};

const facilities: Facility[] = [
  {
    id: "facility_1",
    name: "גלגל ענק",
    active: true,
    defaultCapacity: 5,
    defaultMinCertified: 1,
    defaultMaxNonCertified: null,
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01"
  },
  {
    id: "facility_2",
    name: "רכבת הפארק",
    active: true,
    defaultCapacity: 5,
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
  },
  {
    id: "op_2",
    fullName: "יוסי לוי",
    phoneE164: "+972502222222",
    phoneRaw: "0502222222",
    nationalId: "222222222",
    city: "תל אביב",
    active: true,
    certLevel: 0,
    skills: [],
    reliabilityScore: 70,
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
    slotIndex: 1,
    status: "ASSIGNED",
    byEngine: true,
    overrideReason: null,
    createdBy: "engine",
    createdAt: "2026-01-21",
    updatedAt: "2026-01-21"
  },
  {
    id: "a_2",
    shiftId: "shift_1",
    operatorId: "op_2",
    facilityId: null,
    slotIndex: null,
    status: "STANDBY",
    byEngine: true,
    overrideReason: null,
    createdBy: "engine",
    createdAt: "2026-01-21",
    updatedAt: "2026-01-21"
  }
];

describe("work-order export", () => {
  test("buildWorkOrderWorkbook creates expected sheet names", () => {
    const workbook = buildWorkOrderWorkbook({
      shift,
      facilities,
      operators,
      assignments
    });
    expect(workbook.SheetNames).toContain("סידור עבודה");
    expect(workbook.SheetNames).toContain("עובדים לפי א-ב");
  });

  test("workbook contains assignment rows and standby rows", () => {
    const workbook = buildWorkOrderWorkbook({
      shift,
      facilities,
      operators,
      assignments
    });
    const sheet = workbook.Sheets["סידור עבודה"];
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(sheet);
    expect(rows.length).toBe(2);
    const standbyRow = rows.find((row) => row["סטטוס"] === "STANDBY");
    expect(standbyRow?.["מתקן"]).toBe("Standby");
  });

  test("workbookToXlsxBuffer returns a non-empty buffer", () => {
    const workbook = buildWorkOrderWorkbook({
      shift,
      facilities,
      operators,
      assignments
    });
    const buffer = workbookToXlsxBuffer(workbook);
    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.byteLength).toBeGreaterThan(100);
  });

  test("assignmentsToCsv escapes quotes and includes header", () => {
    const csv = assignmentsToCsv({
      shift: {
        ...shift,
        title: 'משמרת "מיוחדת"'
      },
      facilities,
      operators: [
        {
          ...operators[0],
          fullName: 'דנה "דידי" כהן'
        },
        operators[1]
      ],
      assignments
    });
    const lines = csv.split("\n");
    expect(lines[0]).toContain("date,facility,operator");
    expect(lines[1]).toContain('""');
  });

  test("csv includes both assigned and standby rows", () => {
    const csv = assignmentsToCsv({
      shift,
      facilities,
      operators,
      assignments
    });
    expect(csv).toContain('"גלגל ענק"');
    expect(csv).toContain('"Standby"');
  });
});
