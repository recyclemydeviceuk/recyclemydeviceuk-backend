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

/** Only the fields customers see, with anything unset left out. */
const publicOffer = (offer = {}) => ({
  ...(PAY_PERIODS[offer.payPeriod] && { payPeriod: offer.payPeriod }),
  ...(offer.priceHeldDays && { priceHeldDays: offer.priceHeldDays }),
  ...(typeof offer.returnFee === 'number' && { returnFee: offer.returnFee }),
  postageLabel: offer.postageLabel !== false,
  postagePack: offer.postagePack !== false,
});

module.exports = { PAY_PERIODS, PRICE_HELD_DAYS, publicOffer };
