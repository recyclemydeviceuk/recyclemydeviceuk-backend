// The three conditions a phone can be sold in. Customers choose one, recyclers set a price for each, and orders and
// articles use the same names, so this is the only list of them. Admins edit what each one means in Utilities, and that
// wording is what everyone sees (see services/conditionService.js). The text here is only used until they have.
const CONDITIONS = [
  { key: 'new', name: 'New', description: 'No scratches or marks at all, as if just out of the box. Everything works.', priceMultiplier: 1 },
  { key: 'working', name: 'Working', description: 'Your device must work perfectly, with no chips, dents or cracks. Signs of use are acceptable.', priceMultiplier: 0.85 },
  { key: 'broken', name: 'Broken', description: 'Any chip, dent or crack, or something that does not work. It must still turn on.', priceMultiplier: 0.5 },
];

const CONDITION_KEYS = CONDITIONS.map(({ key }) => key);
const CONDITION_NAMES = CONDITIONS.map(({ name }) => name);

/** Prices and orders store the lower-case name. */
const conditionKey = (name) => String(name || '').trim().toLowerCase();

module.exports = { CONDITIONS, CONDITION_KEYS, CONDITION_NAMES, conditionKey };
