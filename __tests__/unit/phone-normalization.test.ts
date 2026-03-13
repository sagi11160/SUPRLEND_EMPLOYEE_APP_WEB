import { normalizeIsraeliPhoneToE164 } from "@/services/phone";

describe("normalizeIsraeliPhoneToE164", () => {
  test("normalizes local mobile number", () => {
    expect(normalizeIsraeliPhoneToE164("050-1234567")).toBe("+972501234567");
  });

  test("normalizes existing +972 number", () => {
    expect(normalizeIsraeliPhoneToE164("+972 50 123 4567")).toBe("+972501234567");
  });

  test("normalizes number without leading 0", () => {
    expect(normalizeIsraeliPhoneToE164("501234567")).toBe("+972501234567");
  });

  test("rejects unsupported format", () => {
    expect(() => normalizeIsraeliPhoneToE164("1234")).toThrow(/Invalid phone format/);
  });
});
