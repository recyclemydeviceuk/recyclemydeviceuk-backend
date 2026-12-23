// Device listings schema
const mongoose = require('mongoose');
const { slugify } = require('../utils/slug');
const { faqs, links, seo } = require('./parts/seo');

const deviceSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Device name is required'],
    trim: true,
  },
  // The page's address: /sell/<slug>. Made from the name, then left alone unless someone changes it.
  slug: {
    type: String,
    trim: true,
    lowercase: true,
  },
  // Addresses the page had before. They redirect to the current one.
  oldSlugs: [{
    type: String,
  }],
  brand: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Brand',
    required: [true, 'Brand is required'],
  },
  category: {
    type: String,
    required: [true, 'Category is required'],
    lowercase: true,
    trim: true,
  },
  image: {
    type: String,
    default: '',
  },
  images: [{
    type: String,
  }],
  // What the main picture shows. Empty means the phone's name.
  imageAlt: {
    type: String,
    trim: true,
    maxlength: 200,
  },
  // More pictures for the phone's page
  gallery: [{
    _id: false,
    url: { type: String, required: true },
    alt: { type: String, trim: true, maxlength: 200 },
  }],
  // A short introduction on the phone's page
  description: {
    type: String,
    default: '',
  },
  // The rest of the phone's page. Everything here is optional: the page writes its own title, heading and questions.
  heading: {
    type: String,
    trim: true,
    maxlength: [150, 'The heading must be 150 characters or fewer'],
  },
  content: {
    type: String,
    default: '',
  },
  specs: [{
    _id: false,
    label: { type: String, trim: true, required: true, maxlength: 60 },
    value: { type: String, trim: true, required: true, maxlength: 200 },
  }],
  faqs,
  // Phones to link to first. The page adds similar ones by itself.
  related: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Device',
  }],
  links,
  seo,
  // Admin-managed storage options (e.g., ['64GB', '128GB', '256GB'])
  storageOptions: [{
    type: String,
    trim: true,
  }],
  // Admin-managed condition options (e.g., ['New', 'Good', 'Poor', 'Broken'])
  conditionOptions: [{
    type: String,
    trim: true,
  }],
  // Admin-managed network options (e.g., ['Unlocked', 'Locked', 'EE', 'Vodafone'])
  networkOptions: [{
    type: String,
    trim: true,
  }],
  specifications: {
    processor: String,
    ram: String,
    display: String,
    camera: String,
    battery: String,
    color: [String],
    connectivity: [String],
  },
  status: {
    type: String,
    enum: ['active', 'inactive', 'discontinued'],
    default: 'active',
  },
  views: {
    type: Number,
    default: 0,
  },
  popularityScore: {
    type: Number,
    default: 0,
  },
}, {
  timestamps: true,
});

// Index for search
deviceSchema.index({ name: 'text' });
deviceSchema.index({ brand: 1, category: 1 });
deviceSchema.index({ status: 1 });
deviceSchema.index({ slug: 1 });
deviceSchema.index({ oldSlugs: 1 });

deviceSchema.pre('save', function () {
  if (!this.slug) this.slug = slugify(this.name);
});

module.exports = mongoose.model('Device', deviceSchema);
