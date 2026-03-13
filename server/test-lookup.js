const admin = require('firebase-admin');
const path = require('path');
const sa = require(path.resolve('./service-account.json'));
if (admin.apps.length === 0) {
  admin.initializeApp({ credential: admin.credential.cert(sa), projectId: 'suprlendemployeeappweb' });
}
const db = admin.firestore();

(async () => {
  // Simulate what handleIncomingMessage does
  const rawFrom = '972523243464@c.us';
  const from = rawFrom.replace(/@.*$/, ''); // strip @c.us or @lid

  const phoneVariations = [
    from,                                           // 972523243464
    `+${from}`,                                     // +972523243464
    from.startsWith('972') ? `0${from.slice(3)}` : null, // 0523243464
  ].filter(Boolean);

  console.log('Phone variations to try:', phoneVariations);

  let found = false;
  for (const phone of phoneVariations) {
    let snap = await db.collection('operators').where('phoneE164', '==', phone).limit(1).get();
    if (!snap.empty) {
      const data = snap.docs[0].data();
      console.log(`FOUND via phoneE164=${phone}: ${snap.docs[0].id} | ${data.fullName}`);
      found = true;

      // Now check if there are pending operatorShifts
      const osSnap = await db.collection('operatorShifts')
        .where('operatorId', '==', snap.docs[0].id)
        .where('state', 'in', ['AVAILABILITY_PENDING', 'AVAILABILITY_UNKNOWN'])
        .get();
      console.log(`Pending operatorShifts for this operator: ${osSnap.size}`);
      osSnap.docs.forEach(d => {
        console.log(`  ${d.id} | shiftId: ${d.data().shiftId} | state: ${d.data().state}`);
      });
      break;
    }

    snap = await db.collection('operators').where('phone', '==', phone).limit(1).get();
    if (!snap.empty) {
      console.log(`FOUND via phone=${phone}: ${snap.docs[0].id} | ${snap.docs[0].data().fullName}`);
      found = true;
      break;
    }
  }

  if (!found) {
    console.log('NO OPERATOR FOUND for any variation');
  }

  // Now simulate the update
  console.log('\n--- Simulating state update ---');
  const opSnap = await db.collection('operators').where('phoneE164', '==', '+972523243464').limit(1).get();
  if (!opSnap.empty) {
    const operatorId = opSnap.docs[0].id;
    const osSnap = await db.collection('operatorShifts')
      .where('operatorId', '==', operatorId)
      .where('state', 'in', ['AVAILABILITY_PENDING', 'AVAILABILITY_UNKNOWN'])
      .get();

    if (!osSnap.empty) {
      // Update the FIRST pending one
      const osDoc = osSnap.docs[0];
      console.log(`Updating ${osDoc.id} from ${osDoc.data().state} to AVAILABILITY_YES`);
      await osDoc.ref.update({
        state: 'AVAILABILITY_YES',
        respondedAt: new Date().toISOString(),
        responseSource: 'whatsapp',
        updatedAt: new Date().toISOString()
      });
      console.log('UPDATE SUCCESSFUL - check dashboard now!');
    } else {
      console.log('No pending operatorShifts to update');
    }
  }

  process.exit(0);
})();
