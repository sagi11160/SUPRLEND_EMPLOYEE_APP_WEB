import { FieldValue, Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebase-admin";
import type {
  Assignment,
  MessageLog,
  Operator,
  OperatorShift,
  SettingsDocument,
  Shift
} from "@/types/domain";

function now() {
  return Timestamp.now();
}

export const operatorsRepo = {
  async getById(operatorId: string): Promise<Operator | null> {
    const snap = await adminDb.collection("operators").doc(operatorId).get();
    return snap.exists ? ({ id: snap.id, ...(snap.data() as Omit<Operator, "id">) } as Operator) : null;
  },
  async upsert(operator: Operator): Promise<void> {
    await adminDb.collection("operators").doc(operator.id).set(operator, { merge: true });
  }
};

export const shiftsRepo = {
  async getById(shiftId: string): Promise<Shift | null> {
    const snap = await adminDb.collection("shifts").doc(shiftId).get();
    return snap.exists ? ({ id: snap.id, ...(snap.data() as Omit<Shift, "id">) } as Shift) : null;
  }
};

export const operatorShiftsRepo = {
  async getByShift(shiftId: string): Promise<OperatorShift[]> {
    const snap = await adminDb.collection("operatorShifts").where("shiftId", "==", shiftId).get();
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<OperatorShift, "id">) }));
  },
  async updateState(
    operatorShiftId: string,
    patch: Partial<OperatorShift>
  ): Promise<void> {
    await adminDb.collection("operatorShifts").doc(operatorShiftId).set(
      {
        ...patch,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
  },
  async upsert(id: string, payload: Partial<OperatorShift>): Promise<void> {
    await adminDb.collection("operatorShifts").doc(id).set(
      {
        ...payload,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
  }
};

export const assignmentsRepo = {
  async replaceByShift(shiftId: string, items: Assignment[]): Promise<void> {
    const batch = adminDb.batch();
    const existing = await adminDb.collection("assignments").where("shiftId", "==", shiftId).get();
    existing.docs.forEach((d) => batch.delete(d.ref));
    items.forEach((item) => {
      batch.set(adminDb.collection("assignments").doc(item.id), {
        ...item,
        updatedAt: new Date().toISOString()
      });
    });
    await batch.commit();
  }
};

export const settingsRepo = {
  async getGlobal(): Promise<SettingsDocument | null> {
    const snap = await adminDb
      .collection("settings")
      .where("scope", "==", "GLOBAL")
      .where("active", "==", true)
      .limit(1)
      .get();
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<SettingsDocument, "id">) };
  },
  async getPerShift(shiftId: string): Promise<SettingsDocument | null> {
    const snap = await adminDb
      .collection("settings")
      .where("scope", "==", "PER_SHIFT")
      .where("shiftId", "==", shiftId)
      .where("active", "==", true)
      .limit(1)
      .get();
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<SettingsDocument, "id">) };
  },
  async getPerFacilityPerShift(
    shiftId: string,
    facilityId: string
  ): Promise<SettingsDocument | null> {
    const snap = await adminDb
      .collection("settings")
      .where("scope", "==", "PER_FACILITY_PER_SHIFT")
      .where("shiftId", "==", shiftId)
      .where("facilityId", "==", facilityId)
      .where("active", "==", true)
      .limit(1)
      .get();
    if (snap.empty) return null;
    const d = snap.docs[0];
    return { id: d.id, ...(d.data() as Omit<SettingsDocument, "id">) };
  }
};

export const messageLogsRepo = {
  async create(log: MessageLog): Promise<void> {
    await adminDb.collection("messageLogs").doc(log.id).set(log);
  },
  async updateBySid(messageSid: string, patch: Partial<MessageLog>): Promise<void> {
    const snap = await adminDb
      .collection("messageLogs")
      .where("twilioMessageSid", "==", messageSid)
      .limit(1)
      .get();
    if (snap.empty) return;
    await snap.docs[0].ref.set(
      {
        ...patch,
        updatedAt: new Date().toISOString()
      },
      { merge: true }
    );
  }
};

export const auditRepo = {
  async append(event: Record<string, unknown>): Promise<void> {
    await adminDb.collection("auditEvents").add({
      ...event,
      createdAt: new Date().toISOString()
    });
  }
};

/**
 * Idempotency guard for incoming Twilio messages.
 */
export async function withTwilioMessageIdempotency<T>(
  messageSid: string,
  handler: () => Promise<T>
): Promise<{ duplicate: boolean; result: T | null }> {
  const ref = adminDb.collection("idempotency").doc(`twilio_${messageSid}`);
  const txResult = await adminDb.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) {
      return { duplicate: true };
    }
    tx.set(ref, {
      createdAt: FieldValue.serverTimestamp()
    });
    return { duplicate: false };
  });

  if (txResult.duplicate) {
    return { duplicate: true, result: null };
  }

  const result = await handler();
  return { duplicate: false, result };
}
