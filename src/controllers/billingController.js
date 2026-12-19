// Billing: what recyclers owe, their invoices and their payments. Admin and recycler routes both live here, so the
// two portals always show the same numbers.
const mongoose = require('mongoose');
const Charge = require('../models/Charge');
const Invoice = require('../models/Invoice');
const Recycler = require('../models/Recycler');
const Settings = require('../models/Settings');
const { HTTP_STATUS } = require('../config/constants');
const { MONTH, feesFor, monthOf } = require('../services/accountsService');
const billing = require('../services/billingService');
const { sendInvoiceIssued, sendInvoiceReminder } = require('../services/email/billingEmails');

const failed = (res, error, message) => {
  console.error(message, error);
  res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ success: false, message });
};
const bad = (res, message, status = HTTP_STATUS.BAD_REQUEST) => res.status(status).json({ success: false, message });
const ok = (res, data) => res.status(HTTP_STATUS.OK).json({ success: true, data });
const text = (value, max = 500) => String(value ?? '').trim().slice(0, max);
const isId = (value) => mongoose.isValidObjectId(value);
const PAYMENT_METHODS = ['Bank transfer', 'Card', 'Cash', 'Cheque', 'Other'];

/** The settings both portals need: today's fees and how billing works. */
const billingTerms = (settings) => {
  const { order, received } = feesFor(monthOf(new Date()), settings.fees);
  const b = settings.billing;
  return {
    fees: { order, received },
    startsOn: b.startsOn,
    dueDays: b.dueDays,
    vatRate: b.vatRate,
    business: b.business,
    payTo: b.payTo,
  };
};

/** Outstanding and overdue money across invoices. */
const balances = (invoices) =>
  invoices.reduce(
    (sum, invoice) => {
      const { balance, status } = billing.invoiceState(invoice);
      return {
        outstanding: billing.round(sum.outstanding + balance),
        overdue: billing.round(sum.overdue + (status === 'overdue' ? balance : 0)),
        overdueCount: sum.overdueCount + (status === 'overdue' ? 1 : 0),
      };
    },
    { outstanding: 0, overdue: 0, overdueCount: 0 }
  );

const invoiceSummary = (invoice) => {
  const view = billing.invoiceView(invoice);
  return {
    id: view.id,
    number: view.number,
    month: view.month,
    recyclerId: view.recyclerId,
    recycler: view.buyer?.name || '',
    issuedAt: view.issuedAt,
    dueAt: view.dueAt,
    total: view.total,
    paid: view.paid,
    balance: view.balance,
    status: view.status,
    recyclerSaysPaid: view.recyclerSaysPaid?.at ? view.recyclerSaysPaid : null,
  };
};

// ─── Admin ────────────────────────────────────────────────────────────────────────────────────────────────────────

// @desc    Billing at a glance: money owed, months to invoice and every invoice
// @route   GET /api/admin/billing
const getAdminBilling = async (req, res) => {
  try {
    await billing.syncCharges();
    const [settings, months, invoices, openQueries, recyclers] = await Promise.all([
      Settings.current(),
      billing.monthsOverview(),
      Invoice.find().sort({ issuedAt: -1 }).lean(),
      Charge.countDocuments({ 'query.status': 'open' }),
      Recycler.find().select('companyName').sort({ companyName: 1 }).lean(),
    ]);
    const active = invoices.filter((invoice) => !invoice.voided?.at);
    const thisMonth = monthOf(new Date());
    ok(res, {
      settings: billingTerms(settings),
      totals: {
        ...balances(active),
        collectedThisMonth: billing.round(
          active.flatMap(({ payments }) => payments || []).filter(({ paidAt }) => paidAt && monthOf(paidAt) === thisMonth).reduce((sum, { amount }) => sum + amount, 0)
        ),
        openQueries,
        saysPaid: active.filter((invoice) => invoice.recyclerSaysPaid?.at && billing.invoiceState(invoice).balance > 0).length,
      },
      months,
      invoices: invoices.map(invoiceSummary),
      recyclers: recyclers.map(({ _id, companyName }) => ({ id: String(_id), name: companyName })),
    });
  } catch (error) {
    failed(res, error, 'Failed to load billing');
  }
};

// @desc    Fees and invoice details
// @route   PUT /api/admin/billing/settings
const updateBillingSettings = async (req, res) => {
  try {
    const { fees = {}, billing: input = {} } = req.body;
    const order = Number(fees.order);
    const received = Number(fees.received);
    if (![order, received].every((fee) => Number.isFinite(fee) && fee >= 0 && fee <= 1000)) {
      return bad(res, 'Fees must be between £0 and £1,000');
    }
    const startsOn = new Date(`${text(input.startsOn, 10)}T00:00:00Z`);
    if (Number.isNaN(startsOn.getTime())) return bad(res, 'Choose the date billing starts');
    const dueDays = Number(input.dueDays);
    if (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > 90) return bad(res, 'Payment must be due within 1 to 90 days');
    const vatRate = Number(input.vatRate || 0);
    if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 50) return bad(res, 'VAT must be between 0% and 50%');

    const payTo = input.payTo || {};
    const sortCode = text(payTo.sortCode, 8).replace(/\D/g, '');
    const accountNumber = text(payTo.accountNumber, 8).replace(/\D/g, '');
    if (sortCode && sortCode.length !== 6) return bad(res, 'A sort code has 6 digits');
    if (accountNumber && accountNumber.length !== 8) return bad(res, 'An account number has 8 digits');

    const settings = await Settings.current();
    const from = monthOf(new Date());
    const now = feesFor(from, settings.fees);
    if (now.order !== order || now.received !== received) {
      settings.fees = [...settings.fees.filter((fee) => fee.from !== from), { from, order, received }];
    }
    const business = input.business || {};
    settings.billing = {
      startsOn,
      dueDays,
      vatRate,
      business: {
        name: text(business.name, 120) || 'Recycle My Device',
        address: text(business.address, 300),
        email: text(business.email, 120),
        companyNumber: text(business.companyNumber, 20),
        vatNumber: text(business.vatNumber, 20),
      },
      payTo: {
        accountName: text(payTo.accountName, 120),
        bankName: text(payTo.bankName, 120),
        sortCode: sortCode && `${sortCode.slice(0, 2)}-${sortCode.slice(2, 4)}-${sortCode.slice(4)}`,
        accountNumber,
        note: text(payTo.note, 300),
      },
    };
    await settings.save();
    ok(res, billingTerms(settings));
  } catch (error) {
    failed(res, error, 'Failed to save the billing settings');
  }
};

// @desc    Charges for a month, one recycler or those with a question
// @route   GET /api/admin/billing/charges?month=&recyclerId=&queries=1
const getAdminCharges = async (req, res) => {
  try {
    const { month, recyclerId, queries } = req.query;
    if (month && !MONTH.test(month)) return bad(res, 'Choose a month');
    if (recyclerId && !isId(recyclerId)) return bad(res, 'Choose a recycler');
    await billing.syncCharges();
    const filter = {
      ...(month && { month }),
      ...(recyclerId && { recyclerId }),
      ...(queries && { 'query.status': { $exists: true } }),
    };
    const [charges, recyclers] = await Promise.all([billing.listCharges(filter), Recycler.find().select('companyName').lean()]);
    const names = new Map(recyclers.map(({ _id, companyName }) => [String(_id), companyName]));
    ok(res, charges.map((charge) => ({ ...charge, recycler: names.get(charge.recyclerId) || 'Removed recycler' })));
  } catch (error) {
    failed(res, error, 'Failed to load the charges');
  }
};

const findCharge = async (req, res) => {
  const charge = isId(req.params.id) ? await Charge.findById(req.params.id) : null;
  if (!charge) bad(res, 'Charge not found', HTTP_STATUS.NOT_FOUND);
  return charge;
};

// @desc    Take a charge off, for example a test or duplicate order. Answers the recycler's question if there is one.
// @route   POST /api/admin/billing/charges/:id/waive
const waiveCharge = async (req, res) => {
  try {
    const charge = await findCharge(req, res);
    if (!charge) return;
    if (charge.invoiceId) return bad(res, 'This charge is on an invoice. Void the invoice first, then take the charge off.');
    const reason = text(req.body.reason, 300);
    if (!reason) return bad(res, 'Say why this charge is being taken off');
    charge.waived = { at: new Date(), by: req.user.email, reason };
    if (charge.query?.status === 'open') charge.query = { ...charge.query.toObject(), status: 'accepted', answer: reason, answeredAt: new Date() };
    await charge.save();
    ok(res, { id: String(charge._id) });
  } catch (error) {
    failed(res, error, 'Failed to take the charge off');
  }
};

// @desc    Put a waived charge back
// @route   POST /api/admin/billing/charges/:id/restore
const restoreCharge = async (req, res) => {
  try {
    const charge = await findCharge(req, res);
    if (!charge) return;
    if (charge.invoiceId) return bad(res, 'This charge is already on an invoice');
    charge.waived = undefined;
    await charge.save();
    ok(res, { id: String(charge._id) });
  } catch (error) {
    failed(res, error, 'Failed to put the charge back');
  }
};

// @desc    Keep a charge the recycler questioned, with the reason
// @route   POST /api/admin/billing/charges/:id/decline
const declineQuery = async (req, res) => {
  try {
    const charge = await findCharge(req, res);
    if (!charge) return;
    if (charge.query?.status !== 'open') return bad(res, 'There is no open question on this charge');
    const answer = text(req.body.answer, 500);
    if (!answer) return bad(res, 'Tell the recycler why the charge stays');
    charge.query = { ...charge.query.toObject(), status: 'declined', answer, answeredAt: new Date() };
    await charge.save();
    ok(res, { id: String(charge._id) });
  } catch (error) {
    failed(res, error, 'Failed to answer the question');
  }
};

// @desc    Invoice every recycler for a month that has ended
// @route   POST /api/admin/billing/invoices/issue
const issueInvoices = async (req, res) => {
  try {
    const month = text(req.body.month, 7);
    if (!MONTH.test(month)) return bad(res, 'Choose a month');
    const { issued, message } = await billing.issueInvoices(month);
    if (message) return bad(res, message);
    const recyclers = new Map(
      (await Recycler.find({ _id: { $in: issued.map(({ recyclerId }) => recyclerId) } }).select('companyName email').lean()).map((recycler) => [
        String(recycler._id),
        recycler,
      ])
    );
    issued.forEach((invoice) => {
      const recycler = recyclers.get(String(invoice.recyclerId));
      if (recycler) sendInvoiceIssued(invoice, recycler); // not awaited, it never throws
    });
    ok(res, { issued: issued.length, total: billing.round(issued.reduce((sum, { total }) => sum + total, 0)) });
  } catch (error) {
    failed(res, error, 'Failed to issue the invoices');
  }
};

const findInvoice = async (req, res, filter = {}) => {
  if (!isId(req.params.id)) {
    bad(res, 'Invoice not found', HTTP_STATUS.NOT_FOUND);
    return null;
  }
  const invoice = await Invoice.findOne({ _id: req.params.id, ...filter });
  if (!invoice) bad(res, 'Invoice not found', HTTP_STATUS.NOT_FOUND);
  return invoice;
};

/** One invoice with the charges behind it. Recyclers don't see which admin recorded a payment or voided it. */
const invoiceDetail = async (invoice, { forRecycler = false } = {}) => {
  const view = billing.invoiceView(invoice.toObject ? invoice.toObject() : invoice);
  if (forRecycler) {
    view.payments = view.payments.map(({ recordedBy, recordedAt, ...payment }) => payment);
    delete view.voided;
  }
  return { ...view, charges: await billing.listCharges({ invoiceId: invoice._id }) };
};

// @desc    One invoice
// @route   GET /api/admin/billing/invoices/:id
const getAdminInvoice = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res);
    if (invoice) ok(res, await invoiceDetail(invoice));
  } catch (error) {
    failed(res, error, 'Failed to load the invoice');
  }
};

// @desc    Record money received against an invoice
// @route   POST /api/admin/billing/invoices/:id/payments
const recordPayment = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res);
    if (!invoice) return;
    if (invoice.voided?.at) return bad(res, 'This invoice is void');
    const amount = billing.round(Number(req.body.amount));
    const { balance } = billing.invoiceState(invoice);
    if (!Number.isFinite(amount) || amount <= 0) return bad(res, 'Enter the amount received');
    if (amount > balance + 0.001) return bad(res, `Only ${balance.toFixed(2)} is left to pay on this invoice`);
    const paidAt = req.body.paidAt ? new Date(`${text(req.body.paidAt, 10)}T12:00:00Z`) : new Date();
    if (Number.isNaN(paidAt.getTime()) || paidAt > new Date(Date.now() + 86400000)) return bad(res, 'Choose the day the money arrived');
    const method = PAYMENT_METHODS.includes(req.body.method) ? req.body.method : 'Bank transfer';
    invoice.payments.push({ amount, paidAt, method, reference: text(req.body.reference, 120), recordedBy: req.user.email, recordedAt: new Date() });
    await invoice.save();
    ok(res, await invoiceDetail(invoice));
  } catch (error) {
    failed(res, error, 'Failed to record the payment');
  }
};

// @desc    Remove a payment recorded by mistake
// @route   DELETE /api/admin/billing/invoices/:id/payments/:paymentId
const removePayment = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res);
    if (!invoice) return;
    const payment = invoice.payments.id(req.params.paymentId);
    if (!payment) return bad(res, 'Payment not found', HTTP_STATUS.NOT_FOUND);
    payment.deleteOne();
    await invoice.save();
    ok(res, await invoiceDetail(invoice));
  } catch (error) {
    failed(res, error, 'Failed to remove the payment');
  }
};

// @desc    Cancel an unpaid invoice. Its charges go back to the month, ready to be invoiced again.
// @route   POST /api/admin/billing/invoices/:id/void
const voidInvoice = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res);
    if (!invoice) return;
    if (invoice.voided?.at) return bad(res, 'This invoice is already void');
    if (invoice.payments.length) return bad(res, 'Remove the payments on this invoice before voiding it');
    const reason = text(req.body.reason, 300);
    if (!reason) return bad(res, 'Say why the invoice is being voided');
    invoice.voided = { at: new Date(), by: req.user.email, reason };
    await invoice.save();
    await Charge.updateMany({ invoiceId: invoice._id }, { invoiceId: null });
    ok(res, await invoiceDetail(invoice));
  } catch (error) {
    failed(res, error, 'Failed to void the invoice');
  }
};

// @desc    Email the recycler a reminder about what is left to pay
// @route   POST /api/admin/billing/invoices/:id/remind
const remindInvoice = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res);
    if (!invoice) return;
    const { balance, status } = billing.invoiceState(invoice);
    if (status === 'void' || balance <= 0) return bad(res, 'Nothing is left to pay on this invoice');
    const recycler = await Recycler.findById(invoice.recyclerId).select('companyName email').lean();
    if (!recycler?.email) return bad(res, 'This recycler has no email address');
    if (!(await sendInvoiceReminder(invoice, recycler, balance))) return bad(res, 'The email could not be sent. Please try again later.', HTTP_STATUS.INTERNAL_SERVER_ERROR);
    invoice.remindedAt = new Date();
    await invoice.save();
    ok(res, await invoiceDetail(invoice));
  } catch (error) {
    failed(res, error, 'Failed to send the reminder');
  }
};

// ─── Recycler ─────────────────────────────────────────────────────────────────────────────────────────────────────

// @desc    What the signed-in recycler owes, this month so far and every invoice
// @route   GET /api/recycler/billing
const getRecyclerBilling = async (req, res) => {
  try {
    await billing.syncCharges();
    const recyclerId = new mongoose.Types.ObjectId(req.user.id);
    const month = monthOf(new Date());
    const [settings, invoices, thisMonth, notInvoiced] = await Promise.all([
      Settings.current(),
      Invoice.find({ recyclerId }).sort({ issuedAt: -1 }).lean(),
      Charge.find({ recyclerId, month }).lean(),
      Charge.find({ recyclerId, invoiceId: null, month: { $lt: month } }).lean(),
    ]);
    const months = [...new Set((await Charge.distinct('month', { recyclerId })).concat(month))].sort().reverse();
    const terms = billingTerms(settings);
    ok(res, {
      terms: { ...terms, business: { name: terms.business.name, email: terms.business.email } },
      totals: { ...balances(invoices.filter((invoice) => !invoice.voided?.at)), notInvoiced: billing.tally(notInvoiced).amount },
      thisMonth: { month, ...billing.tally(thisMonth) },
      months,
      invoices: invoices.filter((invoice) => !invoice.voided?.at).map(invoiceSummary),
    });
  } catch (error) {
    failed(res, error, 'Failed to load your billing');
  }
};

// @desc    The recycler's charges for one month
// @route   GET /api/recycler/billing/charges?month=
const getRecyclerCharges = async (req, res) => {
  try {
    const month = text(req.query.month, 7) || monthOf(new Date());
    if (!MONTH.test(month)) return bad(res, 'Choose a month');
    await billing.syncCharges();
    ok(res, await billing.listCharges({ recyclerId: req.user.id, month }));
  } catch (error) {
    failed(res, error, 'Failed to load your charges');
  }
};

// @desc    Ask for a charge to be taken off
// @route   POST /api/recycler/billing/charges/:id/query
const queryCharge = async (req, res) => {
  try {
    if (!isId(req.params.id)) return bad(res, 'Charge not found', HTTP_STATUS.NOT_FOUND);
    const charge = await Charge.findOne({ _id: req.params.id, recyclerId: req.user.id });
    if (!charge) return bad(res, 'Charge not found', HTTP_STATUS.NOT_FOUND);
    if (charge.waived?.at) return bad(res, 'This charge has already been taken off');
    if (charge.query?.status === 'open') return bad(res, 'You have already asked about this charge');
    const reason = text(req.body.reason, 500);
    if (reason.length < 5) return bad(res, 'Tell us why this charge looks wrong');
    charge.query = { reason, at: new Date(), status: 'open' };
    await charge.save();
    ok(res, { id: String(charge._id) });
  } catch (error) {
    failed(res, error, 'Failed to send your question');
  }
};

// @desc    One of the recycler's own invoices
// @route   GET /api/recycler/billing/invoices/:id
const getRecyclerInvoice = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res, { recyclerId: req.user.id, 'voided.at': { $exists: false } });
    if (invoice) ok(res, await invoiceDetail(invoice, { forRecycler: true }));
  } catch (error) {
    failed(res, error, 'Failed to load the invoice');
  }
};

// @desc    Tell us a payment has been sent, so we can look out for it
// @route   POST /api/recycler/billing/invoices/:id/paid
const markPaidByRecycler = async (req, res) => {
  try {
    const invoice = await findInvoice(req, res, { recyclerId: req.user.id, 'voided.at': { $exists: false } });
    if (!invoice) return;
    if (billing.invoiceState(invoice).balance <= 0) return bad(res, 'This invoice is already paid');
    invoice.recyclerSaysPaid = { at: new Date(), reference: text(req.body.reference, 120) };
    await invoice.save();
    ok(res, await invoiceDetail(invoice, { forRecycler: true }));
  } catch (error) {
    failed(res, error, 'Failed to save that');
  }
};

module.exports = {
  PAYMENT_METHODS,
  declineQuery,
  getAdminBilling,
  getAdminCharges,
  getAdminInvoice,
  getRecyclerBilling,
  getRecyclerCharges,
  getRecyclerInvoice,
  issueInvoices,
  markPaidByRecycler,
  queryCharge,
  recordPayment,
  remindInvoice,
  removePayment,
  restoreCharge,
  updateBillingSettings,
  voidInvoice,
  waiveCharge,
};
