// Billing recyclers: a fee for every order they get, and another once the phone reaches them.
//
// Charges are worked out from the orders, so nothing is missed whichever way an order was placed or moved on.
// syncCharges() is safe to run any time and runs before anything about billing is read. At the end of each month an
// admin issues invoices for it, which locks those charges. An invoice is never edited after that: it is paid, or
// voided and issued again.
const Charge = require('../models/Charge');
const Invoice = require('../models/Invoice');
const Order = require('../models/Order');
const Recycler = require('../models/Recycler');
const Settings = require('../models/Settings');
const { feesFor, monthOf } = require('./accountsService');
const { TEST } = require('../config/orderStatuses');

const KIND_LABEL = { order: 'Orders placed', received: 'Phones received' };
const round = (value) => Math.round(value * 100) / 100;
const startOf = (settings) => settings.billing?.startsOn || new Date('2027-01-01T00:00:00Z');

/** Adds the charges any order is missing, and takes off a phone fee when the phone was marked received by mistake. */
const syncCharges = async () => {
  const settings = await Settings.current();
  const start = startOf(settings);

  const orders = await Order.find({ status: { $ne: TEST }, $or: [{ createdAt: { $gte: start } }, { receivedAt: { $gte: start } }] })
    .select('orderNumber recyclerId createdAt receivedAt')
    .lean();
  const existing = await Charge.find({ orderId: { $in: orders.map(({ _id }) => _id) } }).select('orderId kind').lean();
  const have = new Set(existing.map(({ orderId, kind }) => `${orderId}:${kind}`));

  const missing = [];
  orders.forEach((order) => {
    [['order', order.createdAt], ['received', order.receivedAt]].forEach(([kind, at]) => {
      if (!at || at < start || !order.recyclerId || have.has(`${order._id}:${kind}`)) return;
      const month = monthOf(at);
      const rate = feesFor(month, settings.fees);
      missing.push({
        updateOne: {
          filter: { orderId: order._id, kind },
          update: {
            $setOnInsert: {
              recyclerId: order.recyclerId,
              orderNumber: order.orderNumber,
              at,
              month,
              amount: kind === 'order' ? rate.order : rate.received,
            },
          },
          upsert: true,
        },
      });
    });
  });
  if (missing.length) {
    try {
      await Charge.bulkWrite(missing, { ordered: false });
    } catch (error) {
      if (error.code !== 11000 && !error.writeErrors?.every((item) => item.code === 11000)) throw error; // another request added it first
    }
  }

  // An order marked as a test is never charged for. Fees already on an invoice stay there.
  const tests = await Order.find({ status: TEST }).distinct('_id');
  if (tests.length) await Charge.deleteMany({ orderId: { $in: tests }, invoiceId: null });

  // An order moved back to "Awaiting Device" no longer has its phone. Its phone fee goes, unless it is already on an invoice.
  const phoneFees = await Charge.find({ kind: 'received', invoiceId: null }).select('orderId').lean();
  if (phoneFees.length) {
    const stillThere = new Set(
      (await Order.find({ _id: { $in: phoneFees.map(({ orderId }) => orderId) }, receivedAt: { $ne: null } }).select('_id').lean()).map(
        ({ _id }) => String(_id)
      )
    );
    const gone = phoneFees.filter(({ orderId }) => !stillThere.has(String(orderId))).map(({ _id }) => _id);
    if (gone.length) await Charge.deleteMany({ _id: { $in: gone }, invoiceId: null });
  }
};

const isWaived = (charge) => Boolean(charge.waived?.at);

/** Paid so far, and what the invoice's state is today. */
const invoiceState = (invoice, now = new Date()) => {
  const paid = round((invoice.payments || []).reduce((sum, { amount }) => sum + amount, 0));
  const balance = round(Math.max(invoice.total - paid, 0));
  let status = 'unpaid';
  if (invoice.voided?.at) status = 'void';
  else if (balance <= 0) status = 'paid';
  else if (new Date(invoice.dueAt) < now) status = 'overdue';
  else if (paid > 0) status = 'part_paid';
  return { paid, balance: status === 'void' ? 0 : balance, status };
};

/** An invoice as the portals show it. */
const invoiceView = (invoice) => ({
  ...invoice,
  id: String(invoice._id),
  recyclerId: String(invoice.recyclerId?._id || invoice.recyclerId),
  ...invoiceState(invoice),
});

/** Charges with what the portals need to show them. */
const chargeView = (charge, orders = new Map(), invoices = new Map()) => {
  const order = orders.get(String(charge.orderId)) || {};
  let state = 'due';
  if (isWaived(charge)) state = 'waived';
  else if (charge.invoiceId) state = 'invoiced';
  return {
    id: String(charge._id),
    recyclerId: String(charge.recyclerId),
    orderNumber: charge.orderNumber,
    kind: charge.kind,
    at: charge.at,
    month: charge.month,
    amount: charge.amount,
    state,
    invoiceNumber: charge.invoiceId ? invoices.get(String(charge.invoiceId)) || '' : '',
    waived: charge.waived?.at ? charge.waived : null,
    query: charge.query?.status ? charge.query : null,
    device: order.deviceName || '',
    storage: order.storage || '',
    condition: order.deviceCondition || '',
    status: order.status || '',
  };
};

/** Charges for a month, newest first, with the order and invoice behind each. */
const listCharges = async (filter) => {
  const charges = await Charge.find(filter).sort({ at: -1 }).lean();
  const [orders, invoices] = await Promise.all([
    Order.find({ _id: { $in: charges.map(({ orderId }) => orderId) } }).select('deviceName storage deviceCondition status').lean(),
    Invoice.find({ _id: { $in: charges.map(({ invoiceId }) => invoiceId).filter(Boolean) } }).select('number').lean(),
  ]);
  const orderMap = new Map(orders.map((order) => [String(order._id), order]));
  const invoiceMap = new Map(invoices.map(({ _id, number }) => [String(_id), number]));
  return charges.map((charge) => chargeView(charge, orderMap, invoiceMap));
};

/** Counts and money for a set of charges. */
const tally = (charges) => {
  const live = charges.filter((charge) => !isWaived(charge));
  return {
    orders: live.filter(({ kind }) => kind === 'order').length,
    received: live.filter(({ kind }) => kind === 'received').length,
    amount: round(live.reduce((sum, { amount }) => sum + amount, 0)),
    waived: round(charges.filter(isWaived).reduce((sum, { amount }) => sum + amount, 0)),
    openQueries: charges.filter((charge) => charge.query?.status === 'open').length,
  };
};

const nextNumber = async () => {
  const settings = await Settings.findOneAndUpdate({}, { $inc: { invoiceCounter: 1 } }, { new: true });
  return `RMD-${String(settings.invoiceCounter).padStart(4, '0')}`;
};

/**
 * Issues an invoice to every recycler with charges in a month that has ended. Recyclers whose month is already
 * invoiced are left alone.
 * @returns {Promise<{ issued: object[], message?: string }>}
 */
const issueInvoices = async (month) => {
  if (month >= monthOf(new Date())) return { issued: [], message: 'You can invoice a month once it has ended' };
  await syncCharges();
  const settings = await Settings.current();
  const { billing } = settings;

  const charges = await Charge.find({ month, invoiceId: null }).lean();
  const byRecycler = new Map();
  charges.forEach((charge) => {
    const id = String(charge.recyclerId);
    if (!byRecycler.has(id)) byRecycler.set(id, []);
    byRecycler.get(id).push(charge);
  });

  const recyclers = new Map(
    (await Recycler.find({ _id: { $in: [...byRecycler.keys()] } }).select('companyName email address city postcode').lean()).map((recycler) => [
      String(recycler._id),
      recycler,
    ])
  );

  const issued = [];
  for (const [recyclerId, list] of byRecycler) {
    const live = list.filter((charge) => !isWaived(charge));
    if (!live.length || live.every(({ amount }) => amount === 0)) continue;

    // One line for each kind of charge at each price
    const groups = new Map();
    live.forEach(({ kind, amount }) => {
      const key = `${kind}:${amount}`;
      if (!groups.has(key)) groups.set(key, { kind, unitPrice: amount, quantity: 0 });
      groups.get(key).quantity += 1;
    });
    const lines = [...groups.values()]
      .sort((a, b) => a.kind.localeCompare(b.kind) || b.unitPrice - a.unitPrice)
      .map((line) => ({
        ...line,
        description: line.kind === 'order' ? 'Order fee: orders you received' : 'Phone fee: phones that reached you',
        amount: round(line.quantity * line.unitPrice),
      }));
    const subtotal = round(lines.reduce((sum, { amount }) => sum + amount, 0));
    const vat = round((subtotal * (billing.vatRate || 0)) / 100);
    const waivedCharges = list.filter(isWaived);
    const recycler = recyclers.get(recyclerId) || {};
    const issuedAt = new Date();

    const invoice = await Invoice.create({
      number: await nextNumber(),
      recyclerId,
      month,
      issuedAt,
      dueAt: new Date(issuedAt.getTime() + (billing.dueDays || 14) * 86400000),
      seller: billing.business,
      buyer: {
        name: recycler.companyName || 'Removed recycler',
        email: recycler.email || '',
        address: [recycler.address, recycler.city, recycler.postcode].filter(Boolean).join(', '),
      },
      lines,
      waived: { count: waivedCharges.length, amount: round(waivedCharges.reduce((sum, { amount }) => sum + amount, 0)) },
      subtotal,
      vatRate: billing.vatRate || 0,
      vat,
      total: round(subtotal + vat),
      payTo: billing.payTo,
    });
    await Charge.updateMany({ _id: { $in: live.map(({ _id }) => _id) }, invoiceId: null }, { invoiceId: invoice._id });
    issued.push(invoice.toObject());
  }
  return { issued };
};

/** What each month since billing began holds, newest first, for the admin's "ready to invoice" list. */
const monthsOverview = async () => {
  const [settings, charges, invoices] = await Promise.all([
    Settings.current(),
    Charge.find().select('month kind amount invoiceId waived query recyclerId').lean(),
    Invoice.find().select('month voided').lean(),
  ]);
  const current = monthOf(new Date());
  const months = new Map([[current, []]]);
  charges.forEach((charge) => {
    if (!months.has(charge.month)) months.set(charge.month, []);
    months.get(charge.month).push(charge);
  });
  return [...months]
    .filter(([month]) => month >= monthOf(startOf(settings)) || months.get(month).length)
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, list]) => {
      const waiting = list.filter((charge) => !charge.invoiceId && !isWaived(charge) && charge.amount > 0);
      return {
        month,
        ...tally(list),
        recyclers: new Set(list.map(({ recyclerId }) => String(recyclerId))).size,
        invoices: invoices.filter((invoice) => invoice.month === month && !invoice.voided?.at).length,
        notInvoiced: round(waiting.reduce((sum, { amount }) => sum + amount, 0)),
        notInvoicedRecyclers: new Set(waiting.map(({ recyclerId }) => String(recyclerId))).size,
        finished: month < current,
      };
    });
};

module.exports = {
  KIND_LABEL,
  chargeView,
  invoiceState,
  invoiceView,
  issueInvoices,
  listCharges,
  monthsOverview,
  round,
  startOf,
  syncCharges,
  tally,
};
