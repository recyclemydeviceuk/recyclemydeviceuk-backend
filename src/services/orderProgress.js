// The one place that moves an order to a new stage, so every way of doing it (partner, admin, one or many
// orders) sets the same dates and sends the same email.
const OrderStatus = require('../models/OrderStatus');
const { sendStatusUpdate } = require('./email/orderEmails');

// A revised offer has its own email with the accept and decline buttons
const NO_EMAIL = ['pending', 'counter_offer_pending'];

/**
 * @param {object} order - Order document
 * @param {string} name - OrderStatus name
 * @param {object} options - by: 'recycler' | 'admin' | 'customer', notes, silent (no email)
 * @returns {Promise<{ ok: boolean, changed?: boolean, message?: string }>}
 */
const moveOrder = async (order, name, { by, notes, silent = false } = {}) => {
  const status = await OrderStatus.findOne({ name: String(name).trim().toLowerCase(), isActive: true });
  if (!status) return { ok: false, message: `There is no order status called “${name}”` };

  if (notes) order.statusNotes = notes;
  if (order.status === status.name) {
    if (notes) await order.save();
    return { ok: true, changed: false };
  }

  const now = new Date();
  order.status = status.name;
  order.statusHistory.push({ status: status.name, at: now, by });

  if (status.phoneReceived) order.receivedAt = order.receivedAt || now;
  else if (status.name === 'pending') order.receivedAt = undefined; // moved back by mistake

  const done = status.name === 'completed';
  order.paymentStatus = done ? 'paid' : 'pending';
  order.paidAt = done ? now : undefined;
  order.completedAt = done ? now : undefined;
  await order.save();

  if (!silent && !NO_EMAIL.includes(status.name)) sendStatusUpdate(order, status, { notes }); // not awaited: it never throws, and nobody should wait for it
  return { ok: true, changed: true };
};

/** Same for many orders. Orders already at that stage are left alone. */
const moveOrders = async (orders, name, options) => {
  let moved = 0;
  for (const order of orders) {
    const result = await moveOrder(order, name, options);
    if (!result.ok) return result;
    if (result.changed) moved += 1;
  }
  return { ok: true, moved };
};

module.exports = { moveOrder, moveOrders };
