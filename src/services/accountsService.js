// Monthly accounts: orders placed, phones received and money paid out, by recycler.
const Order = require('../models/Order');
const Recycler = require('../models/Recycler');
const Settings = require('../models/Settings');
const { TEST } = require('../config/orderStatuses');

const TIMEZONE = 'Europe/London';
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

const monthOf = (date) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIMEZONE, year: 'numeric', month: '2-digit' }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type).value;
  return `${get('year')}-${get('month')}`;
};

const feesFor = (month, fees) =>
  [...fees].sort((a, b) => a.from.localeCompare(b.from)).filter(({ from }) => from <= month).pop() || { order: 0, received: 0 };

/** Counts orders by the month of one of their dates. */
const countBy = (dateField, match, extra = {}) =>
  Order.aggregate([
    { $match: { ...match, status: { $ne: TEST }, [dateField]: { $type: 'date' } } },
    {
      $group: {
        _id: {
          month: { $dateToString: { date: `$${dateField}`, format: '%Y-%m', timezone: TIMEZONE } },
          recycler: '$recyclerId',
        },
        count: { $sum: 1 },
        ...extra,
      },
    },
  ]);

/**
 * @param {object} options - recyclerId (ObjectId) to see one recycler only
 * @returns {Promise<Array>} newest month first, each with its recyclers and totals
 */
const monthlyAccounts = async ({ recyclerId } = {}) => {
  const match = recyclerId ? { recyclerId } : {};
  const [placed, received, completed, settings, recyclers] = await Promise.all([
    countBy('createdAt', match, { saidSent: { $sum: { $cond: [{ $eq: ['$customerSent.answer', 'yes'] }, 1, 0] } } }),
    countBy('receivedAt', match),
    countBy('completedAt', match, { paidOut: { $sum: '$amount' } }),
    Settings.current(),
    Recycler.find(recyclerId ? { _id: recyclerId } : {}).select('companyName logo').lean(),
  ]);
  const names = new Map(recyclers.map((recycler) => [String(recycler._id), recycler]));

  const months = new Map([[monthOf(new Date()), new Map()]]); // this month always shows, even when it is empty
  const line = ({ month, recycler }) => {
    if (!months.has(month)) months.set(month, new Map());
    const lines = months.get(month);
    const id = String(recycler);
    if (!lines.has(id)) {
      lines.set(id, {
        recyclerId: id,
        name: names.get(id)?.companyName || 'Removed recycler',
        logo: names.get(id)?.logo || '',
        ordersReceived: 0,
        customersSent: 0,
        phonesReceived: 0,
        completed: 0,
        paidOut: 0,
      });
    }
    return lines.get(id);
  };
  placed.forEach((row) => Object.assign(line(row._id), { ordersReceived: row.count, customersSent: row.saidSent }));
  received.forEach((row) => Object.assign(line(row._id), { phonesReceived: row.count }));
  completed.forEach((row) => Object.assign(line(row._id), { completed: row.count, paidOut: row.paidOut }));

  const columns = ['ordersReceived', 'customersSent', 'phonesReceived', 'completed', 'paidOut', 'fees'];
  return [...months]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, lines]) => {
      const rate = feesFor(month, settings.fees);
      const rows = [...lines.values()]
        .map((row) => ({ ...row, fees: row.ordersReceived * rate.order + row.phonesReceived * rate.received }))
        .sort((a, b) => b.ordersReceived - a.ordersReceived || a.name.localeCompare(b.name));
      return {
        month,
        feePerOrder: rate.order,
        feePerPhone: rate.received,
        recyclers: rows,
        totals: Object.fromEntries(columns.map((key) => [key, rows.reduce((sum, row) => sum + row[key], 0)])),
      };
    });
};

/** Every order that counts towards a month, with the dates that put it there. */
const monthOrders = async (month, { recyclerId } = {}) => {
  // A day either side covers the clock change, then the exact month is checked in UK time
  const start = new Date(`${month}-01T00:00:00Z`);
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const range = { $gte: new Date(start.getTime() - 86400000), $lt: new Date(end.getTime() + 86400000) };
  const fields = ['createdAt', 'receivedAt', 'completedAt'];

  const [orders, settings] = await Promise.all([
    Order.find({ ...(recyclerId && { recyclerId }), status: { $ne: TEST }, $or: fields.map((field) => ({ [field]: range })) })
      .sort({ createdAt: 1 })
      .populate('recyclerId', 'companyName')
      .lean(),
    Settings.current(),
  ]);
  const rate = feesFor(month, settings.fees);
  const inMonth = (date) => Boolean(date) && monthOf(date) === month;

  return orders
    .filter((order) => fields.some((field) => inMonth(order[field])))
    .map((order) => ({
      orderNumber: order.orderNumber,
      recycler: order.recyclerId?.companyName || order.recyclerName || '',
      device: order.deviceName || '',
      storage: order.storage || '',
      condition: order.deviceCondition,
      status: order.status,
      amount: order.amount,
      customerSent: order.customerSent?.answer || '',
      placedAt: order.createdAt,
      receivedAt: order.receivedAt || null,
      completedAt: order.completedAt || null,
      fees: (inMonth(order.createdAt) ? rate.order : 0) + (inMonth(order.receivedAt) ? rate.received : 0),
    }));
};

module.exports = { MONTH, feesFor, monthOf, monthOrders, monthlyAccounts };
