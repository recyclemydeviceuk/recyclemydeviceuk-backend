// Adds Cash My Device and Sell Your Fone as approved recyclers, with offers for every phone.
//
//   node seedPartnerRecyclers.js            dry run: shows what would change, writes nothing
//   node seedPartnerRecyclers.js --offline  prints the price table only (no database needed)
//   node seedPartnerRecyclers.js --apply    writes to the database
//
// Safe to re-run: recyclers are matched by company name and updated in place (their login email is kept),
// pricing is upserted per device.
// Nothing is deleted. Each --apply run saves an undo record in backups/.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const APPLY = process.argv.includes('--apply');
const OFFLINE = process.argv.includes('--offline');

const weekdays = { open: '10:00', close: '17:00' };
const closed = { open: null, close: null };
const BUSINESS_HOURS = {
  monday: weekdays, tuesday: weekdays, wednesday: weekdays, thursday: weekdays, friday: weekdays,
  saturday: closed, sunday: closed,
};

// Company details as published on each company's own website (contact, about and terms pages).
const PARTNERS = [
  {
    key: 'cmd',
    profile: {
      companyName: 'Cash My Device',
      name: 'Cash My Device Team',
      email: 'contact@cashmydevice.co.uk',
      phone: '0333 224 4018',
      website: 'https://cashmydevice.co.uk',
      logo: 'https://cashmydevice.co.uk/wp-content/uploads/2026/04/cropped-Black-and-Orange-Mobile-Services-Shop-Logo-4-192x192.png',
      address: '45 Friargate',
      city: 'Preston',
      postcode: 'PR1 2AT',
      businessDescription:
        'Cash My Device is a Preston-based buyer of used iPhones and Samsung Galaxy phones. '
        + 'You get an instant quote, post your phone for free, and are paid quickly once it has been checked. '
        + 'Phones it buys are refurbished for reuse or recycled responsibly.',
      usps: ['Cash within 24 hours', 'Free postage', 'Instant quotes', 'Secure transactions', 'UK based'],
    },
    // Condition prices relative to the Good price.
    grades: { excellent: 1.1, good: 1, fair: 0.8, poor: 0.55 },
  },
  {
    key: 'syf',
    profile: {
      companyName: 'Sell Your Fone',
      name: 'Sell Your Fone Team',
      email: 'contact@sellyourfone.co.uk',
      phone: '0333 224 4018',
      website: 'https://sellyourfone.co.uk',
      logo: 'https://sellyourfone.co.uk/wp-content/uploads/2024/08/Sell-Your-Phone-Favicon-600x600.png',
      address: 'Unit 9, Central Bus Station, Tithebarn Street',
      city: 'Preston',
      postcode: 'PR1 1YT',
      businessDescription:
        'Sell Your Fone buys used iPhones and Samsung Galaxy phones from customers across the UK. '
        + 'It is run by FB Phones Ltd (company no. 15622827) from Preston, offers free postage and fast payment, '
        + 'and checks every phone for IMEI status, liquid damage and activation lock.',
      usps: ['Free postage', 'Highest prices', '24/7 support', 'Fast payments', 'UK based'],
    },
    grades: { excellent: 1.08, good: 1, fair: 0.82, poor: 0.52 },
  },
];

// UK market price for a Good-condition, unlocked phone in its smallest storage, December 2026, in GBP.
// Sources: current UK recycler quotes (Selltechs Dec 2026 list, Envirofone, FoneFlip, Compare and Recycle,
// Mozillion) and the two partner shops' own price lists, with obvious outliers smoothed.
// step = extra paid per storage tier up; 1TB and 2TB tiers pay 1.5x and 2x the step.
// tiers = explicit Good price per storage tier, when the step rule does not fit.
const MARKET = {
  'iPhone 11': { good: 55, step: 7 },
  'iPhone 11 Pro': { good: 85, step: 10 },
  'iPhone 11 Pro Max': { good: 110, step: 10 },
  'iPhone 12': { good: 80, step: 8 },
  'iPhone 12 mini': { good: 65, step: 8 },
  'iPhone 12 Pro': { good: 150, step: 12 },
  'iPhone 12 Pro Max': { good: 185, step: 15 },
  'iPhone 13': { good: 170, step: 15 },
  'iPhone 13 mini': { good: 110, step: 12 },
  'iPhone 13 Pro': { good: 210, step: 20 },
  'iPhone 13 Pro Max': { good: 250, step: 20 },
  'iPhone 14': { good: 210, step: 15 },
  'iPhone 14 Plus': { good: 225, step: 15 },
  'iPhone 14 Pro': { good: 280, step: 20 },
  'iPhone 14 Pro Max': { good: 320, step: 20 },
  'iPhone 15': { good: 290, step: 20 },
  'iPhone 15 Plus': { good: 305, step: 20 },
  'iPhone 15 Pro': { good: 370, step: 25 },
  'iPhone 15 Pro Max': { good: 450, step: 30 },
  'iPhone 16': { good: 380, step: 25 },
  'iPhone 16 Plus': { good: 410, step: 25 },
  'iPhone 16 Pro': { good: 480, step: 30 },
  'iPhone 16 Pro Max': { good: 600, step: 35 },
  'iPhone 16e': { good: 260, step: 25 },
  'iPhone 17': { good: 450, step: 40 },
  'iPhone Air': { good: 500, step: 40 },
  'iPhone 17 Pro': { good: 630, step: 45 },
  'iPhone 17 Pro Max': { good: 700, step: 45 },
  'iPhone 17e': { good: 400, step: 40 },
  'iPhone 18 Pro': { good: 775, step: 50 },
  'iPhone 18 Pro Max': { good: 875, step: 55 },
  'iPhone Duo': { tiers: [920, 1010, 1130, 1300] },

  'Samsung Galaxy S20': { good: 45, step: 6 },
  'Samsung Galaxy S20 Ultra': { good: 70, step: 10 },
  'Samsung Galaxy Note 20': { good: 50, step: 8 },
  'Samsung Galaxy Note 20 Ultra': { good: 85, step: 10 },
  'Samsung Galaxy S21 5G': { good: 110, step: 10 },
  'Samsung Galaxy S21 Plus': { good: 135, step: 10 },
  'Samsung Galaxy S21 Ultra': { good: 165, step: 12 },
  'Samsung Galaxy S21 FE 5G': { good: 90, step: 10 },
  'Samsung Galaxy S22': { good: 160, step: 12 },
  'Samsung Galaxy S22 Plus': { good: 180, step: 12 },
  'Samsung Galaxy S22 Ultra': { good: 200, step: 15 },
  'Samsung Galaxy Z Flip 4': { good: 110, step: 10 },
  'Samsung Galaxy Z Fold 4': { good: 220, step: 20 },
  'Samsung Galaxy S23': { good: 200, step: 12 },
  'Samsung Galaxy S23 Plus': { good: 235, step: 15 },
  'Samsung Galaxy S23 Ultra': { good: 320, step: 20 },
  'Samsung Galaxy Z Flip 5': { good: 170, step: 15 },
  'Samsung Galaxy Z Fold 5': { good: 310, step: 25 },
  'Samsung Galaxy S23 FE': { good: 140, step: 10 },
  'Samsung Galaxy S24': { good: 250, step: 20 },
  'Samsung Galaxy S24 Plus': { good: 310, step: 25 },
  'Samsung Galaxy S24 Ultra': { good: 410, step: 30 },
  'Samsung Galaxy Z Flip 6': { good: 260, step: 20 },
  'Samsung Galaxy Z Fold 6': { good: 400, step: 30 },
  'Samsung Galaxy S24 FE': { good: 190, step: 15 },
  'Samsung Galaxy S25': { good: 310, step: 25 },
  'Samsung Galaxy S25 Plus': { good: 390, step: 30 },
  'Samsung Galaxy S25 Ultra': { good: 490, step: 35 },
  'Samsung Galaxy S25 Edge': { good: 330, step: 25 },
  'Samsung Galaxy Z Flip 7 FE': { good: 260, step: 25 },
  'Samsung Galaxy Z Flip 7': { good: 360, step: 30 },
  'Samsung Galaxy Z Fold 7': { good: 500, step: 30 },
  'Samsung Galaxy S25 FE': { good: 210, step: 20 },
  'Samsung Galaxy S26': { good: 380, step: 30 },
  'Samsung Galaxy S26 Plus': { good: 480, step: 35 },
  'Samsung Galaxy S26 Ultra': { good: 600, step: 40 },
  'Samsung Galaxy Z Flip 8': { good: 505, step: 35 },
  'Samsung Galaxy Z Fold 8': { good: 700, step: 45 },
  'Samsung Galaxy Z Fold 8 Ultra': { good: 850, step: 50 },
  'Samsung Galaxy S26 FE': { good: 320, step: 30 },
};

const GRADE_ORDER = ['excellent', 'good', 'fair', 'poor'];
const SIZE_GB = (s) => (/TB$/i.test(s) ? parseFloat(s) * 1024 : parseFloat(s));

// Stable per-seller, per-model variation of -4%..+4%, so the two sellers' offers differ realistically.
function sellerFactor(sellerKey, model) {
  let h = 2166136261;
  for (const ch of `${sellerKey}:${model}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 0.96 + (h % 81) / 1000;
}

const unit = (x) => (x >= 100 ? 5 : 1);
const roundPrice = (x) => (x >= 100 ? Math.round(x / 5) * 5 : Math.max(5, Math.round(x)));

function goodByStorage(model, storages) {
  const m = MARKET[model];
  const sorted = [...storages].sort((a, b) => SIZE_GB(a) - SIZE_GB(b));
  if (m.tiers) {
    if (m.tiers.length !== sorted.length) throw new Error(`${model}: ${m.tiers.length} price tiers for ${sorted.length} storage sizes`);
    return sorted.map((s, i) => [s, m.tiers[i]]);
  }
  let price = m.good;
  return sorted.map((s, i) => {
    if (i > 0) price += m.step * (SIZE_GB(s) >= 2048 ? 2 : SIZE_GB(s) >= 1024 ? 1.5 : 1);
    return [s, price];
  });
}

// Returns [{ storage, network, conditions: { excellent, good, fair, poor } }], strictly increasing
// across storage sizes and strictly decreasing from excellent to poor.
function buildStoragePricing(partner, model, storages) {
  const factor = sellerFactor(partner.key, model);
  const rows = goodByStorage(model, storages).map(([storage, good]) => {
    const conditions = {};
    for (const g of GRADE_ORDER) conditions[g] = roundPrice(good * factor * partner.grades[g]);
    for (let i = 1; i < GRADE_ORDER.length; i++) {
      const hi = conditions[GRADE_ORDER[i - 1]];
      if (conditions[GRADE_ORDER[i]] >= hi) conditions[GRADE_ORDER[i]] = hi - unit(hi);
    }
    return { storage, network: 'Unlocked', conditions };
  });
  for (let i = 1; i < rows.length; i++) {
    for (const g of GRADE_ORDER) {
      const prev = rows[i - 1].conditions[g];
      if (rows[i].conditions[g] <= prev) rows[i].conditions[g] = prev + unit(prev);
    }
  }
  return rows;
}

function printTable(devices) {
  for (const d of devices) {
    const parts = PARTNERS.map((p) => {
      const rows = buildStoragePricing(p, d.name, d.storageOptions);
      return `${p.key.toUpperCase()} ` + rows.map((r) => `${r.storage} ${GRADE_ORDER.map((g) => r.conditions[g]).join('/')}`).join(', ');
    });
    console.log(`${d.name.padEnd(30)} ${parts.join('  |  ')}`);
  }
}

async function main() {
  if (OFFLINE) {
    const catalogSrc = fs.readFileSync(path.join(__dirname, 'upsertDeviceCatalog.js'), 'utf8');
    const devices = [...catalogSrc.matchAll(/name: '([^']+)', released: '[^']+', storage: \[([^\]]+)\]/g)]
      .map(([, name, s]) => ({ name, storageOptions: s.match(/'([^']+)'/g).map((x) => x.slice(1, -1)) }));
    const missing = devices.filter((d) => !MARKET[d.name]).map((d) => d.name);
    if (missing.length) throw new Error(`No market price for: ${missing.join(', ')}`);
    printTable(devices);
    console.log(`\n${devices.length} models, ${devices.reduce((n, d) => n + d.storageOptions.length, 0)} storage sizes, all priced.`);
    return;
  }

  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not set (add it to .env)');
  const Device = require('./src/models/Device');
  const Recycler = require('./src/models/Recycler');
  const RecyclerPreferences = require('./src/models/RecyclerPreferences');
  const RecyclerDevicePricing = require('./src/models/RecyclerDevicePricing');

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(APPLY ? 'APPLY: writing to the database\n' : 'DRY RUN: nothing will be written (use --apply)\n');

  const devices = await Device.find({}).select('name storageOptions').lean();
  const unpriced = devices.filter((d) => !MARKET[d.name]).map((d) => d.name);
  const absent = Object.keys(MARKET).filter((n) => !devices.some((d) => d.name === n));
  if (unpriced.length) throw new Error(`Devices in the database with no market price: ${unpriced.join(', ')}`);
  if (absent.length) console.log(`Note: priced models not in the database (skipped): ${absent.join(', ')}`);
  const noStorage = devices.filter((d) => !d.storageOptions || !d.storageOptions.length).map((d) => d.name);
  if (noStorage.length) throw new Error(`Devices with no storage options: ${noStorage.join(', ')}`);
  console.log(`${devices.length} devices in the database, all have a market price.\n`);

  const allStorage = [...new Set(devices.flatMap((d) => d.storageOptions))].sort((a, b) => SIZE_GB(a) - SIZE_GB(b));
  const undo = { createdAt: new Date().toISOString(), recyclers: [] };

  for (const partner of PARTNERS) {
    const p = partner.profile;
    const existing = await Recycler.findOne({ companyName: p.companyName }).lean();
    const pricingBefore = existing
      ? await RecyclerDevicePricing.find({ recyclerId: existing._id }).lean()
      : [];
    const prefsBefore = existing ? await RecyclerPreferences.findOne({ recyclerId: existing._id }).lean() : null;
    console.log(`${p.companyName}: ${existing ? `exists (status ${existing.status}), will update` : 'new, will create as approved'}`
      + ` | pricing docs now: ${pricingBefore.length}, after: ${devices.length}`);

    if (!APPLY) continue;

    let recycler;
    if (existing) {
      recycler = await Recycler.findByIdAndUpdate(existing._id, {
        $set: { ...p, email: existing.email, businessHours: BUSINESS_HOURS, status: 'approved', isActive: true, approvedAt: existing.approvedAt || new Date() },
      }, { new: true });
    } else {
      recycler = await Recycler.create({
        ...p, businessHours: BUSINESS_HOURS, status: 'approved', isActive: true, approvedAt: new Date(),
        emailVerified: true, emailVerifiedAt: new Date(),
      });
    }
    undo.recyclers.push({
      companyName: p.companyName,
      recyclerId: String(recycler._id),
      created: !existing,
      recyclerBefore: existing,
      preferencesBefore: prefsBefore,
      pricingBefore,
    });

    await RecyclerPreferences.findOneAndUpdate(
      { recyclerId: recycler._id },
      {
        $set: {
          enabledStorage: Object.fromEntries(allStorage.map((s) => [s, true])),
          enabledConditions: { Excellent: true, Good: true, Fair: true, Poor: true },
          enabledNetworks: { Unlocked: true },
          selectedDevices: devices.map((d) => d._id),
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true },
    );

    const ops = devices.map((d) => ({
      updateOne: {
        filter: { recyclerId: recycler._id, deviceId: d._id },
        update: {
          $set: { storagePricing: buildStoragePricing(partner, d.name, d.storageOptions), isActive: true },
          $setOnInsert: { recyclerId: recycler._id, deviceId: d._id },
        },
        upsert: true,
      },
    }));
    const res = await RecyclerDevicePricing.bulkWrite(ops, { ordered: false });
    console.log(`  saved: ${res.upsertedCount} pricing docs created, ${res.modifiedCount} updated`);
  }

  if (APPLY) {
    const dir = path.join(__dirname, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `partner-recyclers-${Date.now()}.json`);
    fs.writeFileSync(file, JSON.stringify(undo, null, 2));
    console.log(`\nUndo record: ${path.relative(__dirname, file)}`);
  } else {
    console.log('\nSample prices (excellent/good/fair/poor):');
    printTable(devices.filter((d) => /^(iPhone (11|15|17 Pro Max|Duo)|Samsung Galaxy (S26 Ultra|Z Fold 8))$/.test(d.name)));
  }
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error(`\nFailed: ${err.message}`);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
