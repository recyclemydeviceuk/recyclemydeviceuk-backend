// Web addresses. The website makes phone addresses the same way (src/seo/phones.ts), so keep the two in step.

/** "Samsung Galaxy S26+" becomes "samsung-galaxy-s26-plus". */
const slugify = (text) =>
  String(text || '')
    .toLowerCase()
    .replace(/\+/g, ' plus')
    .replace(/&/g, ' and ')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

// Makers whose page isn't simply their name
const BRAND_PAGES = { apple: 'iphone', samsung: 'samsung-galaxy', google: 'google-pixel' };
const brandSlug = (name) => BRAND_PAGES[String(name).trim().toLowerCase()] || slugify(name);

// First words of addresses the website already uses for something else
const RESERVED = new Set([
  'api', 'app', 'article', 'assets', 'become-a-seller', 'blog', 'checkout', 'contact', 'counter-offer', 'data', 'devices', 'faqs', 'guides',
  'home', 'how-it-works', 'images', 'index', 'order-confirmation', 'panel', 'phone', 'privacy-policy', 'recycler', 'review', 'review-recycler',
  'reviews', 'robots', 'sell', 'sell-my-phone', 'sell-your-phone', 'sitemap', 'terms-and-conditions', 'track-order', '404',
]);

module.exports = { brandSlug, RESERVED, slugify };
