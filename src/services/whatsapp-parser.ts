export type NormalizedReply = "YES" | "NO" | "UNKNOWN";

function normalizeText(value: string): string {
  return value
    .trim()
    .normalize("NFC")
    .replace(/[\u0591-\u05C7]/g, "")  // Remove Hebrew niqqud/cantillation marks
    .replace(/[.!?,;:…\u200B\u200C\u200D\uFEFF]/g, "")  // Remove punctuation and zero-width chars
    .replace(/\s+/g, " ")  // Normalize whitespace
    .toLowerCase();
}

export function normalizeIncomingReply(
  raw: string,
  yesValues: string[],
  noValues: string[]
): NormalizedReply {
  const n = normalizeText(raw);
  const yesSet = new Set(yesValues.map((x) => normalizeText(x)));
  const noSet = new Set(noValues.map((x) => normalizeText(x)));

  if (yesSet.has(n)) return "YES";
  if (noSet.has(n)) return "NO";
  return "UNKNOWN";
}

