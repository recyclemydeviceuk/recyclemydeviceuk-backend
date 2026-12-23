// Recycler partner schema
const mongoose = require('mongoose');
const { MAX_CONDITION_TEXT, PAY_PERIODS, PRICE_HELD_DAYS } = require('../config/offer');

const recyclerSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Contact name is required'],
    trim: true,
  },
  email: {
    type: String,
    required: [true, 'Email is required'],
    unique: true,
    lowercase: true,
    trim: true,
  },
  // Set once the recycler has confirmed this email with a 6-digit code (or was approved from a verified application).
  emailVerified: {
    type: Boolean,
    default: false,
  },
  emailVerifiedAt: {
    type: Date,
  },
  password: {
    type: String,
  },
  phone: {
    type: String,
    required: [true, 'Phone is required'],
    trim: true,
  },
  companyName: {
    type: String,
    required: [true, 'Company name is required'],
    trim: true,
  },
  website: {
    type: String,
    trim: true,
  },
  logo: {
    type: String,
  },
  usps: [{
    type: String,
  }],
  isActive: {
    type: Boolean,
    default: true,
    index: true,
  },
  businessDescription: {
    type: String,
  },
  address: {
    type: String,
  },
  city: {
    type: String,
  },
  postcode: {
    type: String,
  },
  bankDetails: {
    accountName: String,
    accountNumber: String,
    sortCode: String,
    bankName: String,
  },
  // What customers see next to every offer from this recycler (see config/offer.js)
  offer: {
    payPeriod: { type: String, enum: Object.keys(PAY_PERIODS) },
    priceHeldDays: { type: Number, enum: PRICE_HELD_DAYS },
    // £ to send the phone back when the customer turns down a revised offer. 0 is free.
    returnFee: { type: Number, min: 0, max: 100 },
    postageLabel: { type: Boolean, default: true },
    postagePack: { type: Boolean, default: true },
    // What each condition means to this recycler, in its own words. Empty means the site's standard wording.
    conditions: {
      new: { type: String, trim: true, maxlength: MAX_CONDITION_TEXT },
      working: { type: String, trim: true, maxlength: MAX_CONDITION_TEXT },
      broken: { type: String, trim: true, maxlength: MAX_CONDITION_TEXT },
    },
  },
  // The company's score on a public review site, copied from there by an admin. Shown beside its offers with a link to
  // it, so customers can check it. Reviews written on our own site are counted separately.
  outsideRating: {
    source: { type: String, trim: true, maxlength: 30 },
    average: { type: Number, min: 1, max: 5 },
    count: { type: Number, min: 1 },
    url: { type: String, trim: true, maxlength: 500 },
    updatedAt: Date,
  },
  businessHours: {
    monday: { open: String, close: String },
    tuesday: { open: String, close: String },
    wednesday: { open: String, close: String },
    thursday: { open: String, close: String },
    friday: { open: String, close: String },
    saturday: { open: String, close: String },
    sunday: { open: String, close: String },
  },
  status: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'suspended'],
    default: 'pending',
  },
  rejectionReason: {
    type: String,
  },
  approvalNotes: {
    type: String,
  },
  approvedAt: {
    type: Date,
  },
  approvedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
  },
  lastLogin: {
    type: Date,
  },
}, {
  timestamps: true,
  // The password hash never leaves the server
  toJSON: { transform: (doc, { password, ...rest }) => rest },
});

// Indexes
recyclerSchema.index({ email: 1 });
recyclerSchema.index({ status: 1 });
recyclerSchema.index({ companyName: 1 });

module.exports = mongoose.model('Recycler', recyclerSchema);
