// Fields shared by everything that has its own page: phones, landing pages and the website's fixed pages
const seo = {
  // What Google shows. Empty means the website writes one from the page's own facts.
  title: { type: String, trim: true, maxlength: [120, 'The Google title must be 120 characters or fewer'] },
  description: { type: String, trim: true, maxlength: [320, 'The Google description must be 320 characters or fewer'] },
  // Only when another address should get the credit for this page
  canonical: { type: String, trim: true, maxlength: [300, 'The canonical address is too long'] },
  noindex: { type: Boolean, default: false },
};

const faqs = [{
  _id: false,
  question: { type: String, trim: true, required: [true, 'Every question needs some words'], maxlength: [200, 'Questions must be 200 characters or fewer'] },
  answer: { type: String, trim: true, required: [true, 'Every question needs an answer'], maxlength: [1500, 'Answers must be 1,500 characters or fewer'] },
}];

const links = [{
  _id: false,
  label: { type: String, trim: true, required: [true, 'Every link needs some words'], maxlength: [100, 'Link words must be 100 characters or fewer'] },
  url: { type: String, trim: true, required: [true, 'Every link needs an address'], maxlength: [300, 'That link address is too long'] },
}];

module.exports = { faqs, links, seo };
