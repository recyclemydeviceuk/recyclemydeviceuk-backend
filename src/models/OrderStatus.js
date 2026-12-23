// Order status types
const mongoose = require('mongoose');

const orderStatusSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Status name is required'],
    unique: true,
    trim: true,
    lowercase: true,
  },
  label: {
    type: String,
    required: [true, 'Status label is required'],
    trim: true,
  },
  description: {
    type: String,
  },
  color: {
    type: String,
    default: '#6B7280',
  },
  emailMessage: {
    type: String,
    trim: true,
  },
  nextSteps: {
    type: String,
    trim: true,
  },
  order: {
    type: Number,
    default: 0,
  },
  // The recycler has the phone at this stage. Used by tracking and the monthly accounts.
  phoneReceived: {
    type: Boolean,
    default: false,
  },
  // Whether the customer gets an email at this stage. A new offer has its own email, so its stage doesn't.
  emailCustomer: {
    type: Boolean,
    default: true,
  },
  isActive: {
    type: Boolean,
    default: true,
  },
  isDefault: {
    type: Boolean,
    default: false,
  },
}, {
  timestamps: true,
});

orderStatusSchema.index({ name: 1 });

module.exports = mongoose.model('OrderStatus', orderStatusSchema);
