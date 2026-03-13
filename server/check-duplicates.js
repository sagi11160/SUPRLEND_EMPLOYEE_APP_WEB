const admin = require('firebase-admin');
const path = require('path');
const sa = require(path.resolve('./service-account.json'));
if (admin.apps.length === 0) {
  admin.initializeApp({ credential: admin.credential.cert(sa), projectId: 'suprlendemployeeappweb' });
}
const db = admin.firestore();

(async () => {
  // Get ALL operators (not just active)
  const allOps = await db.collection('operators').get();
  console.log(`Total operators in collection: ${allOps.size}\n`);

  const byPhone = {};
  allOps.docs.forEach(d => {
    const data = d.data();
    const phone = data.phoneE164 || data.phone || 'unknown';
    if (!byPhone[phone]) byPhone[phone] = [];
    byPhone[phone].push({
      id: d.id,
      fullName: data.fullName,
      active: data.active,
      phoneE164: data.phoneE164,
      phone: data.phone
    });
  });

  console.log('=== ALL OPERATORS (grouped by phone) ===');
  Object.entries(byPhone).forEach(([phone, ops]) => {
    if (ops.length > 1) console.log(`\n⚠️  DUPLICATE PHONE: ${phone}`);
    else console.log(`\n${phone}`);
    ops.forEach(op => {
      console.log(`  ${op.id} | ${op.fullName} | active: ${op.active}`);
    });
  });

  process.exit(0);
})();
