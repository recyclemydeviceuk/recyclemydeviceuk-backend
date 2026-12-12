// One-off migration for seller email verification.
//
// Recyclers created before email verification existed have no emailVerified field, which now
// reads as false and would block their login. This marks those existing accounts (and their
// approved applications) as verified. Pending applications are left alone: those applicants
// verify with a code like any new seller.
//
//   node migrateRecyclerEmailVerified.js          dry run: shows what would change
//   node migrateRecyclerEmailVerified.js --apply  writes to the database
require('dotenv').config();
const mongoose = require('mongoose');

const APPLY = process.argv.includes('--apply');

async function main() {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set (add it to .env)');
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db;
  console.log(APPLY ? 'APPLY: writing to the database\n' : 'DRY RUN: nothing will be written (use --apply)\n');

  const legacy = { emailVerified: { $exists: false } };
  const recyclers = await db.collection('recyclers').find(legacy).project({ companyName: 1, email: 1, status: 1 }).toArray();
  const approvedApps = await db.collection('recyclerapplications').countDocuments({ ...legacy, status: 'approved' });
  const pendingApps = await db.collection('recyclerapplications').countDocuments({ ...legacy, status: 'pending' });

  console.log(`Recyclers without the field: ${recyclers.length}`);
  for (const r of recyclers) console.log(`  ${r.companyName} <${r.email}> (${r.status})`);
  console.log(`Approved applications without the field: ${approvedApps}`);
  console.log(`Pending applications without the field (left unverified): ${pendingApps}`);

  if (APPLY) {
    const set = { $set: { emailVerified: true, emailVerifiedAt: new Date() } };
    const r = await db.collection('recyclers').updateMany(legacy, set);
    const a = await db.collection('recyclerapplications').updateMany({ ...legacy, status: 'approved' }, set);
    console.log(`\nMarked verified: ${r.modifiedCount} recyclers, ${a.modifiedCount} approved applications`);
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(`\nFailed: ${err.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
