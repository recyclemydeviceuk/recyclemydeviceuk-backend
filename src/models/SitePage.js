// Pages the team manages from the panel. A "landing" page is one they made, such as /sell-iphone. An "existing" page is
// one the website already has, such as /how-it-works, with their own title, heading, extra text and so on.
const mongoose = require('mongoose');
const { faqs, links, seo } = require('./parts/seo');

const BLOCKS = ['phones', 'prices', 'recyclers', 'steps', 'articles'];

const sitePageSchema = new mongoose.Schema({
  kind: { type: String, enum: ['landing', 'existing'], required: true },
  // The address after the domain, for example /sell-iphone
  path: { type: String, required: true, unique: true, trim: true, lowercase: true },
  // Addresses it had before. They redirect to the current one.
  oldPaths: [{ type: String }],
  // Short name for breadcrumbs, menus and the panel
  name: { type: String, trim: true, required: [true, 'Give the page a name'], maxlength: [80, 'The name must be 80 characters or fewer'] },
  template: { type: String, default: 'blank' },
  status: { type: String, enum: ['draft', 'published'], default: 'draft' },
  publishedAt: Date,
  heading: { type: String, trim: true, maxlength: [150, 'The heading must be 150 characters or fewer'] },
  intro: { type: String, trim: true, maxlength: [600, 'The introduction must be 600 characters or fewer'] },
  content: { type: String, default: '' },
  image: { type: String, default: '' },
  imageAlt: { type: String, trim: true, maxlength: 200 },
  // Ready-made sections to show, filled with live phones and prices
  blocks: [{ type: String, enum: BLOCKS }],
  // Which phones those sections use: the chosen ones, or else every phone from this brand, or else all of them
  brand: { type: mongoose.Schema.Types.ObjectId, ref: 'Brand', default: null },
  phones: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Device' }],
  faqs,
  links,
  seo,
}, {
  timestamps: true,
});

sitePageSchema.index({ kind: 1, status: 1 });
sitePageSchema.index({ oldPaths: 1 });

module.exports = mongoose.model('SitePage', sitePageSchema);
