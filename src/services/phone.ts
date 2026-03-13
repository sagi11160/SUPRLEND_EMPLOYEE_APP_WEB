export function normalizeIsraeliPhoneToE164(phoneRaw: string): string {
  const digits = phoneRaw.replace(/[^\d+]/g, "");
  const withoutPlus = digits.startsWith("+") ? digits.slice(1) : digits;

  if (withoutPlus.startsWith("972")) {
    return `+${withoutPlus}`;
  }
  if (withoutPlus.startsWith("0")) {
    return `+972${withoutPlus.slice(1)}`;
  }
  if (/^5\d{8}$/.test(withoutPlus)) {
    return `+972${withoutPlus}`;
  }
  throw new Error(`Invalid phone format: ${phoneRaw}`);
}

