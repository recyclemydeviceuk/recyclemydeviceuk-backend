// What an admin can change about a recycler. Recyclers read these in their own panel but can't edit them.
const { RequestError } = require('../utils/respond');

const SUPPORT_EMAIL = 'support@recyclemydevice.co.uk';
const ASK_US = `Email ${SUPPORT_EMAIL} and we’ll change your details for you`;

const REQUIRED = { companyName: 'company name', name: 'contact name', email: 'email', phone: 'phone number' };
const OPTIONAL = ['website', 'address', 'city', 'postcode'];
const LONGEST = 200;
const MAX_POINTS = 3;
const MAX_POINT = 40;
const MAX_ABOUT = 2000;
const MAX_LOGO = 700_000; // it is sent with every price list, so it has to stay small

const text = (value) => String(value ?? '').trim();

/** The changes in a request, tidied and checked. Anything that isn't a detail is left out. */
const recyclerDetails = (input = {}) => {
  const changes = {};
  for (const [key, label] of Object.entries(REQUIRED)) {
    if (input[key] === undefined) continue;
    changes[key] = text(input[key]);
    if (!changes[key]) throw new RequestError(`Enter the ${label}`);
  }
  for (const key of OPTIONAL) if (input[key] !== undefined) changes[key] = text(input[key]);
  const long = Object.keys(changes).find((key) => changes[key].length > LONGEST);
  if (long) throw new RequestError(`Keep each detail under ${LONGEST} characters`);

  if (changes.email !== undefined) {
    changes.email = changes.email.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(changes.email)) throw new RequestError('Enter a full email address');
  }
  if (input.businessDescription !== undefined) {
    changes.businessDescription = text(input.businessDescription);
    if (changes.businessDescription.length > MAX_ABOUT) throw new RequestError(`Keep the description under ${MAX_ABOUT} characters`);
  }
  if (input.usps !== undefined) {
    changes.usps = (Array.isArray(input.usps) ? input.usps : []).map(text).filter(Boolean);
    if (changes.usps.length > MAX_POINTS) throw new RequestError(`Use ${MAX_POINTS} points or fewer`);
    if (changes.usps.some((point) => point.length > MAX_POINT)) throw new RequestError(`Keep each point under ${MAX_POINT} characters`);
  }
  if (input.logo !== undefined) {
    changes.logo = text(input.logo);
    if (changes.logo && !/^(https:\/\/|data:image\/(png|jpeg|webp);base64,)/.test(changes.logo)) throw new RequestError('Choose a JPG, PNG or WebP logo');
    if (changes.logo.length > MAX_LOGO) throw new RequestError('That logo is too big. Choose a smaller picture.');
  }
  if (input.isActive !== undefined) changes.isActive = Boolean(input.isActive);
  return changes;
};

module.exports = { ASK_US, recyclerDetails };
