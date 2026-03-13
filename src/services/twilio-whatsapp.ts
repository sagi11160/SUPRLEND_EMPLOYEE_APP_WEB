import Twilio from "twilio";

export interface TwilioSendInput {
  toE164: string;
  body: string;
  statusCallbackUrl?: string;
}

export interface TwilioSendResult {
  ok: boolean;
  messageSid: string | null;
  error: string | null;
}

const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_NUMBER = process.env.TWILIO_WHATSAPP_NUMBER;

const client =
  TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN
    ? Twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
    : null;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizeToWhatsappAddress(toE164: string): string {
  return toE164.startsWith("whatsapp:") ? toE164 : `whatsapp:${toE164}`;
}

export async function sendWhatsAppWithRetry(
  input: TwilioSendInput,
  maxRetries = 3
): Promise<TwilioSendResult> {
  if (!client || !TWILIO_WHATSAPP_NUMBER) {
    return {
      ok: false,
      messageSid: null,
      error: "Twilio client is not configured."
    };
  }

  let lastError: string | null = null;
  for (let attempt = 1; attempt <= maxRetries; attempt += 1) {
    try {
      const message = await client.messages.create({
        from: TWILIO_WHATSAPP_NUMBER,
        to: normalizeToWhatsappAddress(input.toE164),
        body: input.body,
        statusCallback: input.statusCallbackUrl
      });
      return {
        ok: true,
        messageSid: message.sid,
        error: null
      };
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      if (attempt < maxRetries) {
        await wait(300 * attempt);
      }
    }
  }

  return {
    ok: false,
    messageSid: null,
    error: lastError
  };
}

export function parseTwilioDeliveryStatus(status: string): "DELIVERED" | "FAILED" | "SENT" {
  const normalized = status.toLowerCase();
  if (normalized === "delivered" || normalized === "read") return "DELIVERED";
  if (normalized === "failed" || normalized === "undelivered") return "FAILED";
  return "SENT";
}

