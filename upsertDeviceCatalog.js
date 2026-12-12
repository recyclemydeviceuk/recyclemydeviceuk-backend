// Fill the database with the phone catalog and the lookup data the app needs —
// without deleting or overwriting anything that is already there.
//
// Unlike seedDevices.js (which wipes the devices collection and breaks every
// recycler price and order that points at a device), this script only:
//   1. adds missing lookup records: brands, device category, storage sizes,
//      conditions, networks, order statuses, payment statuses,
//   2. adds catalog phone models that are not in the database yet,
//   3. corrects storageOptions on existing devices that still carry the old
//      seed default (64GB–1TB for every phone); devices whose storage an admin
//      has already edited are left alone.
//
// Usage:
//   node upsertDeviceCatalog.js            # dry run: shows what would change, writes nothing
//   node upsertDeviceCatalog.js --apply    # writes the changes
//   node upsertDeviceCatalog.js --offline  # validates the catalog without a database
//
// Storage tiers are UK retail tiers. Catalog last checked: December 2026.
// Device photos are left empty (the site shows its placeholder); upload them
// in the admin panel. The photos in seedDevices.js point at an S3 bucket that
// AWS has disabled ("AllAccessDisabled"), so they cannot be reused.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

const Device = require('./src/models/Device');
const Brand = require('./src/models/Brand');
const DeviceCategory = require('./src/models/DeviceCategory');
const StorageOption = require('./src/models/StorageOption');
const Condition = require('./src/models/Condition');
const NetworkOption = require('./src/models/NetworkOption');
const OrderStatus = require('./src/models/OrderStatus');
const PaymentStatus = require('./src/models/PaymentStatus');

const OLD_SEED_STORAGE = ['64GB', '128GB', '256GB', '512GB', '1TB'];
const STORAGE_ORDER = ['64GB', '128GB', '256GB', '512GB', '1TB', '2TB'];

// ---- Lookup data --------------------------------------------------------
// Names match what the code checks for: the customer phone page describes
// Excellent/Good/Fair/Poor, and the recycler order screen and order controller
// use these exact order/payment status names.
const lookups = [
  {
    label: 'Brands', model: Brand, key: 'name',
    records: [
      { name: 'Apple', status: 'active', order: 1 },
      { name: 'Samsung', status: 'active', order: 2 },
    ],
  },
  {
    label: 'Device categories', model: DeviceCategory, key: 'value',
    records: [{ value: 'smartphone', label: 'Smartphone', order: 1, status: 'active' }],
  },
  {
    label: 'Storage sizes', model: StorageOption, key: 'name',
    records: STORAGE_ORDER.map((name, i) => ({ name, category: 'smartphone', order: i + 1, status: 'active' })),
  },
  {
    label: 'Conditions', model: Condition, key: 'name',
    records: [
      { name: 'Excellent', description: 'Perfect, no signs of use', priceMultiplier: 1, order: 1, status: 'active' },
      { name: 'Good', description: 'Minor scratches, fully working', priceMultiplier: 0.85, order: 2, status: 'active' },
      { name: 'Fair', description: 'Visible wear but functional', priceMultiplier: 0.7, order: 3, status: 'active' },
      { name: 'Poor', description: 'Heavy wear or minor damage', priceMultiplier: 0.5, order: 4, status: 'active' },
    ],
  },
  {
    label: 'Networks', model: NetworkOption, key: 'name',
    records: ['Unlocked', 'EE', 'O2', 'Vodafone', 'Three'].map((name, i) => ({ name, category: 'all', order: i, isActive: true })),
  },
  {
    label: 'Order statuses', model: OrderStatus, key: 'name',
    records: [
      { name: 'pending', label: 'Pending', color: '#F59E0B', order: 1, isDefault: true,
        description: 'Order placed. Waiting for the device to arrive with the recycler.' },
      { name: 'processing', label: 'Processing', color: '#3B82F6', order: 2, isDefault: true,
        description: 'Device received and being checked.' },
      { name: 'counter_offer_pending', label: 'Counter Offer Pending', color: '#D97706', order: 3, isDefault: true,
        description: 'The recycler has made a revised offer and is waiting for the customer to respond.' },
      { name: 'completed', label: 'Completed', color: '#16A34A', order: 4, isDefault: true,
        description: 'Device accepted and payment sent.' },
      { name: 'cancelled', label: 'Cancelled', color: '#DC2626', order: 5, isDefault: true,
        description: 'Order cancelled.' },
    ],
  },
  {
    label: 'Payment statuses', model: PaymentStatus, key: 'name',
    records: [
      { name: 'pending', label: 'Pending', color: '#F59E0B', order: 1, isDefault: true, description: 'Payment not sent yet.' },
      { name: 'paid', label: 'Paid', color: '#16A34A', order: 2, isDefault: true, description: 'Payment sent to the customer.' },
      { name: 'failed', label: 'Failed', color: '#DC2626', order: 3, isDefault: true, description: 'Payment could not be completed.' },
    ],
  },
];

const DEVICE_CONDITIONS = ['Excellent', 'Good', 'Fair', 'Poor'];
const DEVICE_NETWORKS = ['Unlocked'];

// ---- Phone catalog ------------------------------------------------------
// `released` (UK launch month) sets the listing order: the site lists the most
// recently created device first and features it on the home page, so newer
// phones get later createdAt times.
const catalog = {
  Apple: [
    { name: 'iPhone 11', released: '2019-09', storage: ['64GB', '128GB', '256GB'] },
    { name: 'iPhone 11 Pro', released: '2019-09', storage: ['64GB', '256GB', '512GB'] },
    { name: 'iPhone 11 Pro Max', released: '2019-09', storage: ['64GB', '256GB', '512GB'] },
    { name: 'iPhone 12', released: '2020-10', storage: ['64GB', '128GB', '256GB'] },
    { name: 'iPhone 12 mini', released: '2020-11', storage: ['64GB', '128GB', '256GB'] },
    { name: 'iPhone 12 Pro', released: '2020-10', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 12 Pro Max', released: '2020-11', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 13', released: '2021-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 13 mini', released: '2021-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 13 Pro', released: '2021-09', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'iPhone 13 Pro Max', released: '2021-09', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'iPhone 14', released: '2022-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 14 Plus', released: '2022-10', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 14 Pro', released: '2022-09', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'iPhone 14 Pro Max', released: '2022-09', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'iPhone 15', released: '2023-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 15 Plus', released: '2023-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 15 Pro', released: '2023-09', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'iPhone 15 Pro Max', released: '2023-09', storage: ['256GB', '512GB', '1TB'] },
    { name: 'iPhone 16', released: '2024-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 16 Plus', released: '2024-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 16 Pro', released: '2024-09', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'iPhone 16 Pro Max', released: '2024-09', storage: ['256GB', '512GB', '1TB'] },
    { name: 'iPhone 16e', released: '2025-02', storage: ['128GB', '256GB', '512GB'] },
    { name: 'iPhone 17', released: '2025-09', storage: ['256GB', '512GB'] },
    { name: 'iPhone Air', released: '2025-09', storage: ['256GB', '512GB', '1TB'] },
    { name: 'iPhone 17 Pro', released: '2025-09', storage: ['256GB', '512GB', '1TB'] },
    { name: 'iPhone 17 Pro Max', released: '2025-09', storage: ['256GB', '512GB', '1TB', '2TB'] },
    { name: 'iPhone 17e', released: '2026-03', storage: ['256GB', '512GB'] },
    { name: 'iPhone 18 Pro', released: '2026-09', storage: ['256GB', '512GB', '1TB', '2TB'] },
    { name: 'iPhone 18 Pro Max', released: '2026-09', storage: ['256GB', '512GB', '1TB', '2TB'] },
    { name: 'iPhone Duo', released: '2026-10', storage: ['256GB', '512GB', '1TB', '2TB'] },
  ],
  Samsung: [
    { name: 'Samsung Galaxy S20', released: '2020-03', storage: ['128GB'] },
    { name: 'Samsung Galaxy S20 Ultra', released: '2020-03', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy Note 20', released: '2020-08', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy Note 20 Ultra', released: '2020-08', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy S21 5G', released: '2021-01', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S21 Plus', released: '2021-01', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S21 Ultra', released: '2021-01', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy S21 FE 5G', released: '2022-01', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S22', released: '2022-02', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S22 Plus', released: '2022-02', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S22 Ultra', released: '2022-02', storage: ['128GB', '256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy Z Flip 4', released: '2022-08', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy Z Fold 4', released: '2022-08', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy S23', released: '2023-02', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S23 Plus', released: '2023-02', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy S23 Ultra', released: '2023-02', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy Z Flip 5', released: '2023-08', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy Z Fold 5', released: '2023-08', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy S23 FE', released: '2023-10', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S24', released: '2024-01', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S24 Plus', released: '2024-01', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy S24 Ultra', released: '2024-01', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy Z Flip 6', released: '2024-07', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy Z Fold 6', released: '2024-07', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy S24 FE', released: '2024-10', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy S25', released: '2025-02', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy S25 Plus', released: '2025-02', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy S25 Ultra', released: '2025-02', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy S25 Edge', released: '2025-05', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy Z Flip 7 FE', released: '2025-07', storage: ['128GB', '256GB'] },
    { name: 'Samsung Galaxy Z Flip 7', released: '2025-07', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy Z Fold 7', released: '2025-07', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy S25 FE', released: '2025-09', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy S26', released: '2026-03', storage: ['128GB', '256GB', '512GB'] },
    { name: 'Samsung Galaxy S26 Plus', released: '2026-03', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy S26 Ultra', released: '2026-03', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy Z Flip 8', released: '2026-08', storage: ['256GB', '512GB'] },
    { name: 'Samsung Galaxy Z Fold 8', released: '2026-08', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy Z Fold 8 Ultra', released: '2026-08', storage: ['256GB', '512GB', '1TB'] },
    { name: 'Samsung Galaxy S26 FE', released: '2026-09', storage: ['128GB', '256GB', '512GB'] },
  ],
};

// Match names loosely so a model an admin already added by hand ("Galaxy S25+",
// "Samsung Galaxy Z Fold8") is recognised instead of duplicated.
const normalizeName = (name) =>
  name
    .toLowerCase()
    .replace(/\+/g, ' plus')
    .replace(/\b(apple|samsung|5g)\b/g, ' ')
    .replace(/\b(fold|flip)(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

const sameList = (a = [], b = []) => a.length === b.length && a.every((v, i) => v === b[i]);

const validateCatalog = () => {
  const problems = [];
  const seen = new Set();
  for (const models of Object.values(catalog)) {
    for (const m of models) {
      const key = normalizeName(m.name);
      if (seen.has(key)) problems.push(`Duplicate model: ${m.name}`);
      seen.add(key);
      if (!/^\d{4}-\d{2}$/.test(m.released || '')) problems.push(`${m.name}: bad released "${m.released}"`);
      if (!m.storage.length) problems.push(`${m.name}: no storage options`);
      for (const s of m.storage) if (!STORAGE_ORDER.includes(s)) problems.push(`${m.name}: unknown storage ${s}`);
      const sorted = [...m.storage].sort((a, b) => STORAGE_ORDER.indexOf(a) - STORAGE_ORDER.indexOf(b));
      if (!sameList(sorted, m.storage)) problems.push(`${m.name}: storage not in ascending order`);
    }
  }
  return problems;
};

// Oldest first; within a launch month, catalog order (base model before Pro/Ultra).
const catalogOldestFirst = () =>
  Object.entries(catalog)
    .flatMap(([brand, models]) => models.map((m, i) => ({ ...m, brand, idx: i })))
    .sort((a, b) => a.released.localeCompare(b.released) || a.brand.localeCompare(b.brand) || a.idx - b.idx);

const run = async () => {
  const apply = process.argv.includes('--apply');
  const offline = process.argv.includes('--offline');

  const problems = validateCatalog();
  if (problems.length) {
    console.error('❌ Catalog problems:\n  ' + problems.join('\n  '));
    process.exit(1);
  }
  const total = Object.values(catalog).reduce((n, list) => n + list.length, 0);
  console.log(`Catalog OK: ${total} models (${Object.entries(catalog).map(([b, l]) => `${b} ${l.length}`).join(', ')})`);
  if (offline) return;

  if (!process.env.MONGODB_URI) {
    console.error('❌ MONGODB_URI is not set. Add it to recyclemydeviceuk-backend/.env and run again.');
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  console.log(apply ? 'Mode: APPLY (writing changes)\n' : 'Mode: DRY RUN (no changes written; add --apply to write)\n');

  // 1. Lookup data: add what is missing, leave existing records untouched.
  const lookupInserts = [];
  for (const { label, model, key, records } of lookups) {
    const have = new Set((await model.find({}).lean()).map((r) => String(r[key]).toLowerCase()));
    const missing = records.filter((r) => !have.has(String(r[key]).toLowerCase()));
    console.log(`${label}: ${missing.length ? `add ${missing.map((r) => r[key]).join(', ')}` : 'nothing to add'}`
      + (have.size ? ` (${have.size} already there, left as is)` : ''));
    lookupInserts.push({ label, model, missing });
  }

  // 2 & 3. Devices
  const existing = await Device.find({}).lean();
  const byKey = new Map(existing.map((d) => [normalizeName(d.name), d]));
  const brands = new Map((await Brand.find({}).lean()).map((b) => [b.name, b]));

  const toInsert = [];
  const storageFixes = [];
  const customised = [];
  const now = Date.now();
  const ordered = catalogOldestFirst();

  ordered.forEach((model, i) => {
    const current = byKey.get(normalizeName(model.name));
    if (current) {
      if (sameList(current.storageOptions, model.storage)) return;
      if (sameList(current.storageOptions, OLD_SEED_STORAGE)) storageFixes.push({ device: current, storage: model.storage });
      else customised.push({ device: current, storage: model.storage });
      return;
    }
    // One second apart, newest phone last, so "newest first" listings follow launch order.
    const createdAt = new Date(now - (ordered.length - i) * 1000);
    toInsert.push({ brandName: model.brand, doc: {
      name: model.name,
      category: 'smartphone',
      image: '',
      images: [],
      status: 'active',
      storageOptions: model.storage,
      conditionOptions: DEVICE_CONDITIONS,
      networkOptions: DEVICE_NETWORKS,
      createdAt,
      updatedAt: createdAt,
    } });
  });

  console.log(`\n=== Phone models to add (${toInsert.length}), newest first ===`);
  [...toInsert].reverse().forEach(({ doc }) => console.log(`  + ${doc.name}  [${doc.storageOptions.join(', ')}]`));
  console.log(`\n=== Existing models: storage corrected from the old 64GB–1TB default (${storageFixes.length}) ===`);
  storageFixes.forEach(({ device, storage }) => console.log(`  ~ ${device.name}  → [${storage.join(', ')}]`));
  console.log(`\n=== Existing models left alone: storage was edited by an admin (${customised.length}) ===`);
  customised.forEach(({ device, storage }) =>
    console.log(`  = ${device.name}  current [${(device.storageOptions || []).join(', ')}], catalog [${storage.join(', ')}]`));

  if (!apply) {
    console.log('\nDry run only. Nothing was written. Run with --apply to make these changes.');
    await mongoose.disconnect();
    return;
  }

  // Record what is about to change so it can be undone by hand if needed.
  const backupDir = path.join(__dirname, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `device-catalog-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const backup = {
    database: `${mongoose.connection.host}/${mongoose.connection.name}`,
    storageBefore: storageFixes.map(({ device }) => ({ _id: device._id, name: device.name, storageOptions: device.storageOptions })),
    inserted: {},
  };
  const saveBackup = () => fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
  saveBackup();

  for (const { label, model, missing } of lookupInserts) {
    if (!missing.length) continue;
    const docs = await model.insertMany(missing);
    backup.inserted[label] = docs.map((d) => d._id);
    saveBackup();
    if (model === Brand) docs.forEach((d) => brands.set(d.name, d));
  }
  for (const { device, storage } of storageFixes) {
    await Device.updateOne({ _id: device._id }, { $set: { storageOptions: storage } });
  }
  if (toInsert.length) {
    const docs = toInsert.map(({ brandName, doc }) => {
      const brand = brands.get(brandName);
      if (!brand) throw new Error(`Brand ${brandName} missing`);
      return { ...doc, brand: brand._id };
    });
    // timestamps: false keeps the createdAt values set above (the listing order).
    const inserted = await Device.insertMany(docs, { timestamps: false });
    backup.inserted.Devices = inserted.map((d) => d._id);
    saveBackup();
  }

  const lookupCount = lookupInserts.reduce((n, l) => n + l.missing.length, 0);
  console.log(`\n✅ Done: ${toInsert.length} phone models added, ${storageFixes.length} storage lists corrected, ${lookupCount} lookup records added.`);
  console.log(`Undo record: ${backupFile}`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('❌ Failed:', error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
