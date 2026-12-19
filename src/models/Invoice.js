// One recycler's bill for one month. The details on it are copied in when it is issued, so changing a name, an
// address or a fee later never changes an invoice already sent.
const mongoose = require('mongoose');

const party = {
  name: String,
  address: String,
  email: String,
  companyNumber: String,
  vatNumber: String,
};

const invoiceSchema = new mongoose.Schema({
  number: {
    type: String,
    required: true,
    unique: true,
  },
  recyclerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recycler',
    required: true,
  },
  month: { type: String, match: /^\d{4}-\d{2}$/, required: true },
  issuedAt: { type: Date, required: true },
  dueAt: { type: Date, required: true },
  seller: party,
  buyer: party,
  lines: [{
    _id: false,
    kind: String,
    description: String,
    quantity: Number,
    unitPrice: Number,
    amount: Number,
  }],
  // Charges taken off before the invoice was issued, shown for information
  waived: {
    count: { type: Number, default: 0 },
    amount: { type: Number, default: 0 },
  },
  subtotal: Number,
  vatRate: { type: Number, default: 0 },
  vat: { type: Number, default: 0 },
  total: Number,
  // Where to send the money, as it was when the invoice was issued
  payTo: {
    accountName: String,
    bankName: String,
    sortCode: String,
    accountNumber: String,
    note: String,
  },
  payments: [{
    amount: { type: Number, min: 0.01 },
    paidAt: Date,
    method: String,
    reference: String,
    recordedBy: String,
    recordedAt: Date,
  }],
  // The recycler pressing "I've paid", until an admin records the payment
  recyclerSaysPaid: {
    at: Date,
    reference: String,
  },
  remindedAt: Date,
  voided: {
    at: Date,
    by: String,
    reason: String,
  },
}, {
  timestamps: true,
});

invoiceSchema.index({ recyclerId: 1, month: 1 });
invoiceSchema.index({ issuedAt: -1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
