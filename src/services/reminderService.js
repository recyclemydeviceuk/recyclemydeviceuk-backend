// Reminds customers who haven't posted their phone, on day 1, 3 and 7.
//
// Days are counted in UK dates from the order, or from the day the postage pack was sent when the customer needs one.
// Reminders stop as soon as the customer says it's in the post, or the order moves on. sendDueReminders() is safe to
// run at any time and on two servers at once: each reminder is claimed in the database before it is sent.
const Order = require('../models/Order');
const logger = require('../utils/logger');
const { AWAITING_DEVICE, PACK_SENT } = require('../config/orderStatuses');
const { sendPhoneReminder } = require('./email/orderEmails');

const REMINDER_DAYS = [1, 3, 7];
const LAST_CHANCE = 10; // an order missed for longer than this is left alone
const DAY = 24 * 60 * 60 * 1000;
const CHECK_EVERY = 30 * 60 * 1000;
const HOURS = { from: 9, until: 20 }; // UK time

const ukParts = (date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', hourCycle: 'h23' })
      .formatToParts(date)
      .map(({ type, value }) => [type, Number(value)])
  );
const ukDay = (date) => {
  const { year, month, day } = ukParts(date);
  return Date.UTC(year, month - 1, day) / DAY;
};

/** The day the customer was first able to post the phone. */
const waitingSince = (order) => {
  if (order.postageOption !== 'send_pack') return order.createdAt;
  return order.statusHistory?.find(({ status }) => [PACK_SENT, AWAITING_DEVICE].includes(status))?.at || order.createdAt;
};

/** Which reminder an order should have now, or null. Ones that were missed are skipped, never sent together. */
const dueReminder = (order, now = new Date()) => {
  const days = ukDay(now) - ukDay(waitingSince(order));
  const due = REMINDER_DAYS.filter((day) => days >= day).pop();
  const sent = order.reminders || [];
  if (!due || days >= LAST_CHANCE || sent.some(({ day }) => day >= due)) return null;
  if (sent.some(({ sentAt }) => ukDay(sentAt) >= ukDay(now) - 1)) return null; // never two days running
  return due;
};

const sendDueReminders = async (now = new Date()) => {
  const { hour } = ukParts(now);
  if (hour < HOURS.from || hour >= HOURS.until) return 0;

  const waiting = { status: { $in: [AWAITING_DEVICE, PACK_SENT] }, 'customerSent.answer': { $ne: 'yes' } };
  const orders = await Order.find({ ...waiting, createdAt: { $gte: new Date(now.getTime() - 60 * DAY) } });
  let count = 0;
  for (const order of orders) {
    const day = dueReminder(order, now);
    if (!day) continue;
    const claim = await Order.updateOne({ _id: order._id, ...waiting, 'reminders.day': { $ne: day } }, { $push: { reminders: { day, sentAt: now } } });
    if (!claim.modifiedCount) continue;
    if (await sendPhoneReminder(order, day)) count += 1;
    else await Order.updateOne({ _id: order._id }, { $pull: { reminders: { day } } }); // tried again at the next check
  }
  if (count) logger.info(`Sent ${count} reminder${count === 1 ? '' : 's'} to post a phone`);
  return count;
};

/** Checks when the server starts, then every half hour. The website wakes the server each morning, see api/wake.js there. */
const startReminders = () => {
  const check = () => sendDueReminders().catch((error) => logger.logError(error, { context: 'sendDueReminders' }));
  setTimeout(check, 5000).unref();
  setInterval(check, CHECK_EVERY).unref();
};

module.exports = { REMINDER_DAYS, dueReminder, sendDueReminders, startReminders };
