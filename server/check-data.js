const admin = require('firebase-admin');
const path = require('path');
const sa = require(path.resolve('./service-account.json'));
if (admin.apps.length === 0) {
  admin.initializeApp({ credential: admin.credential.cert(sa), projectId: 'suprlendemployeeappweb' });
}
const db = admin.firestore();

(async () => {
  // Check operators and their phone formats
  const ops = await db.collection('operators').where('active', '==', true).get();
  console.log('=== ACTIVE OPERATORS ===');
  ops.docs.forEach(d => {
    const data = d.data();
    console.log(d.id, '|', data.fullName, '| phoneE164:', data.phoneE164, '| phone:', data.phone);
  });

  // Check latest operatorShifts
  const oss = await db.collection('operatorShifts').orderBy('createdAt', 'desc').limit(10).get();
  console.log('\n=== LATEST OPERATOR SHIFTS ===');
  oss.docs.forEach(d => {
    const data = d.data();
    console.log(d.id, '| shiftId:', data.shiftId, '| operatorId:', data.operatorId, '| state:', data.state, '| respondedAt:', data.respondedAt || 'null');
  });

  process.exit(0);
})();
