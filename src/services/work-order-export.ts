import * as XLSX from "xlsx";
import type { Assignment, Facility, Operator, Shift } from "@/types/domain";

export interface WorkOrderExportInput {
  shift: Shift;
  facilities: Facility[];
  operators: Operator[];
  assignments: Assignment[];
}

function certLabel(level: number): string {
  if (level === 2) return "רמה 2";
  if (level === 1) return "רמה 1";
  return "רמה 0";
}

export function buildWorkOrderWorkbook(input: WorkOrderExportInput): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  const facilityById = new Map(input.facilities.map((f) => [f.id, f]));
  const operatorById = new Map(input.operators.map((o) => [o.id, o]));

  const sheet1Rows: Array<Record<string, string | number>> = [];
  for (const a of input.assignments) {
    if (!a.facilityId) continue;
    const facility = facilityById.get(a.facilityId);
    const operator = operatorById.get(a.operatorId);
    if (!facility || !operator) continue;
    sheet1Rows.push({
      "תאריך": input.shift.startAt,
      "מתקן": facility.name,
      "עובד": operator.fullName,
      "רמת הסמכה": certLabel(operator.certLevel),
      "טלפון": operator.phoneRaw,
      "עיר": operator.city,
      "סטטוס": a.status
    });
  }
  const standbyRows = input.assignments
    .filter((a) => a.status === "STANDBY")
    .map((a) => {
      const operator = operatorById.get(a.operatorId);
      return {
        "תאריך": input.shift.startAt,
        "מתקן": "Standby",
        "עובד": operator?.fullName ?? a.operatorId,
        "רמת הסמכה": certLabel(operator?.certLevel ?? 0),
        "טלפון": operator?.phoneRaw ?? "",
        "עיר": operator?.city ?? "",
        "סטטוס": a.status
      };
    });

  const worksheet1 = XLSX.utils.json_to_sheet([...sheet1Rows, ...standbyRows]);
  XLSX.utils.book_append_sheet(wb, worksheet1, "סידור עבודה");

  const sheet2Rows = input.assignments
    .map((a) => {
      const operator = operatorById.get(a.operatorId);
      const facility = a.facilityId ? facilityById.get(a.facilityId) : null;
      return {
        "שם עובד": operator?.fullName ?? "",
        "מתקן": facility?.name ?? "Standby",
        "רמת הסמכה": certLabel(operator?.certLevel ?? 0),
        "טלפון": operator?.phoneRaw ?? "",
        "עיר": operator?.city ?? ""
      };
    })
    .sort((x, y) => String(x["שם עובד"]).localeCompare(String(y["שם עובד"]), "he"));

  const worksheet2 = XLSX.utils.json_to_sheet(sheet2Rows);
  XLSX.utils.book_append_sheet(wb, worksheet2, "עובדים לפי א-ב");

  return wb;
}

export function workbookToXlsxBuffer(workbook: XLSX.WorkBook): Buffer {
  return XLSX.write(workbook, {
    type: "buffer",
    bookType: "xlsx"
  }) as Buffer;
}

export function assignmentsToCsv(input: WorkOrderExportInput): string {
  const facilityById = new Map(input.facilities.map((f) => [f.id, f]));
  const operatorById = new Map(input.operators.map((o) => [o.id, o]));
  const lines = [
    ["date", "facility", "operator", "certLevel", "phoneRaw", "city", "status"].join(",")
  ];
  for (const a of input.assignments) {
    const operator = operatorById.get(a.operatorId);
    const facility = a.facilityId ? facilityById.get(a.facilityId) : null;
    lines.push(
      [
        input.shift.startAt,
        facility?.name ?? "Standby",
        operator?.fullName ?? a.operatorId,
        String(operator?.certLevel ?? 0),
        operator?.phoneRaw ?? "",
        operator?.city ?? "",
        a.status
      ]
        .map((x) => `"${String(x).replace(/"/g, '""')}"`)
        .join(",")
    );
  }
  return lines.join("\n");
}
