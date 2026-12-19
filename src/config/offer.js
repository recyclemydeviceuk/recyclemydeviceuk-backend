// What a recycler promises next to every offer. The site shows these labels, so they stay short.

// How soon the customer is paid once the phone has arrived and been checked
const PAY_PERIODS = {
  same_day: 'Same day',
  next_day: 'Next day',
  '2_days': '2 days',
  '3_days': '3 days',
  '5_days': '5 days',
  '7_days': '7 days',
};

// How many days the price is held after ordering
const PRICE_HELD_DAYS = [7, 10, 14, 21, 28];

// The conditions customers choose from. A recycler can say in its own words what each one means to it.
const CONDITION_KEYS = ['new', 'good', 'poor', 'broken'];
const MAX_CONDITION_TEXT = 500;

// What a recycler writes for each condition, and under each heading of its terms, stays short enough to read in a listing
const MAX_WORDS = 50;
/** Words in a piece of text. List markers ("- ") don't count. */
const wordCount = (text = '') =>
  String(text)
    .replace(/^\s*[-•*]\s+/gm, '')
    .split(/\s+/)
    .filter(Boolean).length;

/** The conditions the recycler has described, with empty ones left out. */
const conditionTexts = (conditions = {}) =>
  Object.fromEntries(
    CONDITION_KEYS.map((key) => [key, String(conditions?.[key] || '').trim()]).filter(([, text]) => text),
  );

/** Only the fields customers see, with anything unset left out. */
const publicOffer = (offer = {}) => {
  const conditions = conditionTexts(offer.conditions);
  return {
    ...(PAY_PERIODS[offer.payPeriod] && { payPeriod: offer.payPeriod }),
    ...(offer.priceHeldDays && { priceHeldDays: offer.priceHeldDays }),
    ...(typeof offer.returnFee === 'number' && { returnFee: offer.returnFee }),
    postageLabel: offer.postageLabel !== false,
    postagePack: offer.postagePack !== false,
    ...(Object.keys(conditions).length && { conditions }),
  };
};

module.exports = { CONDITION_KEYS, MAX_CONDITION_TEXT, MAX_WORDS, PAY_PERIODS, PRICE_HELD_DAYS, conditionTexts, publicOffer, wordCount };
