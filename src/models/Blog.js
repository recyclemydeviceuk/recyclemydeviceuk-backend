// Blog posts schema
const mongoose = require('mongoose');
const { faqs } = require('./parts/seo');

// "iPhone 15: What's it Worth?" becomes "iphone-15-whats-it-worth"
const createSlug = (text) =>
  String(text)
    .toLowerCase()
    .trim()
    .replace(/&/g, ' and ')
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

const blogSchema = new mongoose.Schema({
  title: {
    type: String,
    required: [true, 'Title is required'],
    trim: true,
  },
  slug: {
    type: String,
    unique: true,
    trim: true,
  },
  excerpt: {
    type: String,
    trim: true,
  },
  content: {
    type: String,
    required: [true, 'Content is required'],
  },
  image: {
    type: String,
  },
  // What the picture shows, for screen readers and Google Images
  imageAlt: {
    type: String,
    trim: true,
  },
  // What Google shows. Empty means the title and the excerpt are used.
  metaTitle: {
    type: String,
    trim: true,
    maxlength: [120, 'The Google title must be 120 characters or fewer'],
  },
  metaDescription: {
    type: String,
    trim: true,
    maxlength: [320, 'The Google description must be 320 characters or fewer'],
  },
  // Only when another address should get the credit for this article
  canonical: {
    type: String,
    trim: true,
    maxlength: [300, 'The canonical address is too long'],
  },
  // Keeps the article out of Google
  noindex: {
    type: Boolean,
    default: false,
  },
  // Addresses it had before. They redirect to the current one.
  oldSlugs: [{
    type: String,
  }],
  // Phones to link to. Empty means the ones the article mentions.
  phones: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Device',
  }],
  faqs,
  // The search the article is written for. Only used by the checklist in the editor.
  focusKeyword: {
    type: String,
    trim: true,
  },
  category: {
    type: String,
    required: true,
  },
  tags: [{
    type: String,
  }],
  author: {
    type: String,
    default: 'Recycle My Device Team',
  },
  status: {
    type: String,
    enum: ['draft', 'published', 'archived'],
    default: 'draft',
  },
  featured: {
    type: Boolean,
    default: false,
  },
  views: {
    type: Number,
    default: 0,
  },
  readTime: {
    type: Number,
  },
  publishedAt: {
    type: Date,
  },
}, {
  timestamps: true,
});

// Index for search
blogSchema.index({ title: 'text', content: 'text', excerpt: 'text' });
blogSchema.index({ slug: 1 });
blogSchema.index({ oldSlugs: 1 });
blogSchema.index({ status: 1, publishedAt: -1 });

// The web address. It is made from the title when the writer leaves it empty.
blogSchema.pre('save', async function () {
  if (this.slug && !this.isModified('slug')) return;
  const base = createSlug(this.slug || this.title) || 'article';
  let slug = base;
  for (let number = 2; await this.constructor.exists({ slug, _id: { $ne: this._id } }); number += 1) {
    slug = `${base}-${number}`;
  }
  this.slug = slug;
});

module.exports = mongoose.model('Blog', blogSchema);
