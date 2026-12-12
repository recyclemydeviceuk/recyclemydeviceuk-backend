// Set official phone photos on the matching devices.
//
// Reads <dir>/manifest.json:
//   { "<device name>": { file: "<name>.webp", sourceUrl: "<official image URL>", ... } }
//
// Two modes:
//   --link  store each official Apple/Samsung image URL (sourceUrl) directly.
//           No upload; the site loads the photo from the manufacturer's server.
//   (default) upload each optimised WebP to S3 under devices/ (same folder and
//           URL format as admin uploads) and store the S3 URL.
// Devices that already have a photo (e.g. one an admin uploaded) are skipped
// unless --replace is given.
//
// Usage:
//   node updateDeviceImages.js --link                 # dry run, link mode
//   node updateDeviceImages.js --link --apply         # store official links
//   node updateDeviceImages.js --apply --replace      # later: move to S3, replacing links
//   node updateDeviceImages.js --dir /path/to/images  # default ../device-images
//
// Link mode needs MONGODB_URI. S3 mode also needs AWS_S3_BUCKET_NAME,
// AWS_S3_REGION (or AWS_REGION) and AWS_S3_ACCESS_KEY_ID / AWS_S3_SECRET_ACCESS_KEY
// (or AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY) in .env.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const Device = require('./src/models/Device');

const arg = (flag) => {
  const i = process.argv.indexOf(flag);
  return i === -1 ? null : process.argv[i + 1];
};
const apply = process.argv.includes('--apply');
const replace = process.argv.includes('--replace');
const linkMode = process.argv.includes('--link');
const dir = path.resolve(arg('--dir') || path.join(__dirname, '..', 'device-images'));

// Same loose matching as upsertDeviceCatalog.js
const normalizeName = (name) =>
  name
    .toLowerCase()
    .replace(/\+/g, ' plus')
    .replace(/\b(apple|samsung|5g)\b/g, ' ')
    .replace(/\b(fold|flip)(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

const isImage = async (url) => {
  try {
    const res = await fetch(url);
    await res.arrayBuffer();
    return res.ok && (res.headers.get('content-type') || '').startsWith('image/');
  } catch {
    return false;
  }
};

const run = async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  for (const [name, entry] of Object.entries(manifest)) {
    if (linkMode && !entry.sourceUrl) throw new Error(`No sourceUrl for ${name} in manifest`);
    if (!linkMode && !fs.existsSync(path.join(dir, entry.file))) throw new Error(`Missing image for ${name}: ${entry.file}`);
  }

  const bucket = process.env.AWS_S3_BUCKET_NAME;
  const region = process.env.AWS_S3_REGION || process.env.AWS_REGION;
  const required = [['MONGODB_URI', process.env.MONGODB_URI]];
  if (!linkMode) {
    required.push(
      ['AWS_S3_BUCKET_NAME', bucket],
      ['AWS_S3_REGION', region],
      ['AWS_S3_ACCESS_KEY_ID', process.env.AWS_S3_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID],
      ['AWS_S3_SECRET_ACCESS_KEY', process.env.AWS_S3_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY],
    );
  }
  const missingEnv = required.filter(([, v]) => !v).map(([k]) => k);
  if (missingEnv.length) {
    console.error(`❌ Missing in .env: ${missingEnv.join(', ')}`);
    process.exit(1);
  }

  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to ${mongoose.connection.host}/${mongoose.connection.name}`);
  console.log(`Source: ${linkMode ? 'official Apple/Samsung image links' : `upload to S3 bucket ${bucket} (${region})`}`);
  console.log(apply ? 'Mode: APPLY\n' : 'Mode: DRY RUN (add --apply to make changes)\n');

  const devices = await Device.find({}).lean();
  const byKey = new Map(devices.map((d) => [normalizeName(d.name), d]));

  const plan = [];
  const skipped = [];
  const unmatched = [];
  for (const [name, entry] of Object.entries(manifest)) {
    const device = byKey.get(normalizeName(name));
    if (!device) unmatched.push(name);
    else if (device.image && !replace) skipped.push(device.name);
    else plan.push({ device, entry });
  }
  const noPhoto = devices.filter((d) => !d.image && !plan.some((p) => p.device._id.equals(d._id)));

  console.log(`Devices to get a photo: ${plan.length}`);
  console.log(`Skipped, already have a photo (use --replace to overwrite): ${skipped.length}${skipped.length ? `\n  ${skipped.join('\n  ')}` : ''}`);
  console.log(`Images with no matching device: ${unmatched.length}${unmatched.length ? `\n  ${unmatched.join('\n  ')}` : ''}`);
  console.log(`Devices still without any photo: ${noPhoto.length}${noPhoto.length ? `\n  ${noPhoto.map((d) => d.name).join('\n  ')}` : ''}`);

  if (!apply || !plan.length) {
    if (!apply) console.log('\nDry run only. Nothing changed.');
    await mongoose.disconnect();
    return;
  }

  const backupDir = path.join(__dirname, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const backupFile = path.join(backupDir, `device-images-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  const backup = {
    mode: linkMode ? 'link' : `s3:${bucket}`,
    before: plan.map(({ device }) => ({ _id: device._id, name: device.name, image: device.image, images: device.images })),
    set: [],
  };
  fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));

  let s3;
  let PutObjectCommand;
  if (!linkMode) {
    ({ PutObjectCommand } = require('@aws-sdk/client-s3'));
    ({ s3 } = require('./src/config/aws'));
  }

  let done = 0;
  const failed = [];
  for (const { device, entry } of plan) {
    let url;
    if (linkMode) {
      url = entry.sourceUrl;
      // Never point a device at a link that does not load.
      if (!(await isImage(url))) {
        failed.push(device.name);
        console.log(`  ✗ ${device.name}: image link did not load, left unchanged`);
        continue;
      }
    } else {
      const key = `devices/${Date.now()}-${entry.file}`;
      await s3.send(new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: fs.readFileSync(path.join(dir, entry.file)),
        ContentType: 'image/webp',
        CacheControl: 'public, max-age=31536000, immutable',
      }));
      url = `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
      // Stop early if the bucket does not serve uploads publicly — the site could not show them.
      if (done === 0 && !(await isImage(url))) {
        console.error(`❌ Uploaded ${key}, but it is not publicly readable. No devices were changed.`);
        console.error('   Check the bucket policy allows public GET on devices/*, then run again.');
        await mongoose.disconnect();
        process.exit(1);
      }
    }

    await Device.updateOne({ _id: device._id }, { $set: { image: url, images: [url] } });
    backup.set.push({ name: device.name, url });
    fs.writeFileSync(backupFile, JSON.stringify(backup, null, 2));
    done++;
    console.log(`  ✓ ${device.name}`);
  }

  console.log(`\n✅ ${done} devices now have official photos${failed.length ? `; ${failed.length} failed: ${failed.join(', ')}` : ''}.`);
  console.log(`Undo record: ${backupFile}`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error('❌ Failed:', error.message || error);
  await mongoose.disconnect().catch(() => {});
  process.exit(1);
});
