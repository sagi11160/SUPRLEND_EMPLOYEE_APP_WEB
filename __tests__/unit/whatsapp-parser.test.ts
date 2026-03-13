import { normalizeIncomingReply } from "@/services/whatsapp-parser";

describe("normalizeIncomingReply", () => {
  test("parses positive answers in Hebrew and English", () => {
    const yesValues = ["כן", "yes", "y", "ok"];
    const noValues = ["לא", "no", "n"];
    expect(normalizeIncomingReply("כן", yesValues, noValues)).toBe("YES");
    expect(normalizeIncomingReply("YES", yesValues, noValues)).toBe("YES");
    expect(normalizeIncomingReply(" ok ", yesValues, noValues)).toBe("YES");
  });

  test("parses negative answers", () => {
    const yesValues = ["כן", "yes"];
    const noValues = ["לא", "no", "n"];
    expect(normalizeIncomingReply("לא", yesValues, noValues)).toBe("NO");
    expect(normalizeIncomingReply("No", yesValues, noValues)).toBe("NO");
  });

  test("returns UNKNOWN for unrelated text", () => {
    const yesValues = ["כן", "yes"];
    const noValues = ["לא", "no"];
    expect(normalizeIncomingReply("אני לא בטוח", yesValues, noValues)).toBe("UNKNOWN");
  });
});
