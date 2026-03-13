import type { Facility } from "@/types/domain";

const now = new Date().toISOString();

function facility(
  id: string,
  name: string,
  active: boolean
): Facility {
  return {
    id,
    name,
    active,
    defaultCapacity: 5,
    defaultMinCertified: 1,
    defaultMaxNonCertified: null,
    createdAt: now,
    updatedAt: now
  };
}

export const FACILITIES_SEED: Facility[] = [
  facility("facility_001", "בריכת כדורים מינילנד", true),
  facility("facility_002", "ספינת החלומות", true),
  facility("facility_003", "סקי קוסטר", true),
  facility("facility_004", "סמבה הלון", true),
  facility("facility_005", "רכבת הרים לילדים", true),
  facility("facility_006", "רכבת הרים קומבה", true),
  facility("facility_007", "גראנד קניון", true),
  facility("facility_008", "סחרחרת חיות מעופפות", true),
  facility("facility_009", "מכוניות מתנגשות", true),
  facility("facility_010", "מיני מכוניות מתנגשות", true),
  facility("facility_011", "ברבורים באגם", true),
  facility("facility_012", "מתקן מכוניות ענתיקות", true),
  facility("facility_013", "קרוסלה מוזיקאלית", true),
  facility("facility_014", "קרוסלת ספלים", true),
  facility("facility_015", "קרוסלת צבי הנינג'ה", true),
  facility("facility_016", "קרוסלת סוסים", true),
  facility("facility_017", "מיני גלגל", true),
  facility("facility_018", "רכבת הפארק", false),
  facility("facility_019", "נהר הקונגו", true),
  facility("facility_020", "מגדלור", true),
  facility("facility_021", "מפלי האימה", true),
  facility("facility_022", "מטוסים", true),
  facility("facility_023", "רוקינג טאג", true),
  facility("facility_024", "רכבל", false),
  facility("facility_025", "גלגל ענק", true),
  facility("facility_026", "חביות", true),
  facility("facility_027", "טייפון", true),
  facility("facility_028", "סקייפול", true)
];

