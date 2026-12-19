// What a recycler owes for one order: the fee for the order itself, and the fee once the phone arrives.
// services/billingService.js creates these from the orders. Each order has at most one of each kind.
const mongoose = require('mongoose');

const chargeSchema = new mongoose.Schema({
  recyclerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recycler',
    required: true,
  },
  orderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    required: true,
  },
  orderNumber: String,
  kind: {
    type: String,
    enum: ['order', 'received'],
    required: true,
  },
  // When the order was placed or the phone arrived, and the UK month that puts it in
  at: { type: Date, required: true },
  month: { type: String, match: /^\d{4}-\d{2}$/, required: true },
  amount: { type: Number, min: 0, required: true },
  invoiceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Invoice',
    default: null,
  },
  // Taken off by an admin, for example a test or a duplicate order
  waived: {
    at: Date,
    by: String,
    reason: String,
  },
  // The recycler asking for a charge to be taken off
  query: {
    reason: String,
    at: Date,
    status: { type: String, enum: ['open', 'accepted', 'declined'] },
    answer: String,
    answeredAt: Date,
  },
}, {
  timestamps: true,
});

chargeSchema.index({ orderId: 1, kind: 1 }, { unique: true });
chargeSchema.index({ recyclerId: 1, month: 1 });
chargeSchema.index({ month: 1, invoiceId: 1 });

module.exports = mongoose.model('Charge', chargeSchema);
