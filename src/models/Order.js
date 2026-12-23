// Orders schema
// Note: Customers are guests (no account creation)
// Store customer data inline: name, email, phone, address, etc.
const mongoose = require('mongoose');

const orderSchema = new mongoose.Schema({
  orderNumber: {
    type: String,
    required: true,
    unique: true,
    trim: true,
  },
  deviceId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Device',
    required: true,
  },
  recyclerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recycler',
    required: true,
  },
  deviceName: {
    type: String,
    trim: true,
  },
  recyclerName: {
    type: String,
    trim: true,
  },
  // Guest customer information (inline)
  customerName: {
    type: String,
    required: [true, 'Customer name is required'],
    trim: true,
  },
  customerEmail: {
    type: String,
    required: [true, 'Customer email is required'],
    lowercase: true,
    trim: true,
  },
  customerPhone: {
    type: String,
    required: [true, 'Customer phone is required'],
    trim: true,
  },
  address: {
    type: String,
    trim: true,
  },
  city: {
    type: String,
    trim: true,
  },
  postcode: {
    type: String,
    trim: true,
  },
  // Device details at time of order (dynamic - uses Condition collection)
  deviceCondition: {
    type: String,
    required: true,
    lowercase: true,
    trim: true,
  },
  storage: {
    type: String,
  },
  postageOption: {
    type: String,
    enum: ['print_label', 'send_pack'],
    default: 'print_label',
  },
  deviceNotes: {
    type: String,
  },
  // The customer's answer to "have you sent your phone?" on the tracking page
  customerSent: {
    answer: {
      type: String,
      enum: ['yes', 'no'],
    },
    answeredAt: Date,
  },
  // What the customer agreed to when ordering: the recycler's terms (version 0 when it had none of its own yet)
  termsAccepted: {
    version: Number,
    at: Date,
  },
  // The recycler's promises on the day of the order, in case they change later
  offerTerms: {
    payPeriod: String,
    priceHeldDays: Number,
    returnFee: Number,
    // What the recycler said the chosen condition means, as the customer saw it
    conditionMeaning: String,
  },
  // Pricing
  amount: {
    type: Number,
    required: true,
    min: 0,
  },
  // Order status (dynamic - no enum validation, uses OrderStatus collection)
  status: {
    type: String,
    required: true,
    default: 'pending',
    lowercase: true,
    trim: true,
  },
  statusNotes: {
    type: String,
  },
  statusHistory: [{
    _id: false,
    status: String,
    at: Date,
    by: {
      type: String,
      enum: ['customer', 'recycler', 'admin'],
    },
  }],
  // Emails asking the customer to post the phone: which day's, and when it went. See services/reminderService.js.
  reminders: [{
    _id: false,
    day: Number,
    sentAt: Date,
  }],
  // When the recycler first moved the order to a stage where they have the phone. Monthly accounts count this.
  receivedAt: {
    type: Date,
  },
  // Payment (dynamic - no enum validation, uses PaymentStatus collection)
  paymentStatus: {
    type: String,
    required: true,
    default: 'pending',
    lowercase: true,
    trim: true,
  },
  transactionId: {
    type: String,
  },
  paidAt: {
    type: Date,
  },
  // Tracking
  trackingNumber: {
    type: String,
  },
  shippingLabel: {
    type: String,
  },
  // Timestamps
  completedAt: {
    type: Date,
  },
  cancellationReason: {
    type: String,
  },
  // Notes
  notes: [{
    text: String,
    createdBy: mongoose.Schema.Types.ObjectId,
    createdAt: {
      type: Date,
      default: Date.now,
    },
  }],
}, {
  timestamps: true,
});

// Indexes
orderSchema.index({ orderNumber: 1 });
orderSchema.index({ customerEmail: 1 });
orderSchema.index({ recyclerId: 1, status: 1 });
orderSchema.index({ createdAt: -1 });
orderSchema.index({ receivedAt: -1 });

module.exports = mongoose.model('Order', orderSchema);
