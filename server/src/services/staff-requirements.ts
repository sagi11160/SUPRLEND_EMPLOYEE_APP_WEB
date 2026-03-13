import { db } from '../lib/firebase-admin';

/**
 * Calculate required staff from facilities (shiftFacilities or fallback to facilities).
 * Shared utility — used by shifts routes, reminder-service, and anywhere staff counts are needed.
 */
export async function getRequiredStaffFromFacilities(shiftId?: string): Promise<{
  totalRequired: number;
  requiredCertified: number;
}> {
  let totalRequired = 0;
  let requiredCertified = 0;

  try {
    if (shiftId) {
      // Try shiftFacilities first (per-shift overrides)
      const sfSnap = await db.collection('shiftFacilities')
        .where('shiftId', '==', shiftId)
        .where('active', '==', true)
        .get();

      if (!sfSnap.empty) {
        for (const doc of sfSnap.docs) {
          const data = doc.data();
          totalRequired += data.capacityOverride ?? data.capacity ?? data.defaultCapacity ?? 3;
          requiredCertified += data.minCertifiedOverride ?? data.minCertified ?? data.defaultMinCertified ?? 1;
        }
        return { totalRequired, requiredCertified };
      }
    }

    // Fallback: sum from facilities collection
    const facSnap = await db.collection('facilities')
      .where('active', '==', true)
      .get();

    for (const doc of facSnap.docs) {
      const data = doc.data();
      totalRequired += data.defaultCapacity ?? 3;
      requiredCertified += data.defaultMinCertified ?? 1;
    }
  } catch (err) {
    console.error('Error calculating required staff from facilities:', err);
  }

  return { totalRequired: totalRequired || 10, requiredCertified: requiredCertified || 1 };
}
