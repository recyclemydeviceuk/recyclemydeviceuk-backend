// Checks and tidies what is typed for a page before it is saved: addresses, links, questions and search details
const Brand = require('../models/Brand');
const Device = require('../models/Device');
const SitePage = require('../models/SitePage');
const { HTTP_STATUS } = require('../config/constants');
const { cleanArticle } = require('./articleService');
const { RequestError } = require('../utils/respond');
const { brandSlug, RESERVED, slugify } = require('../utils/slug');

const OWN_SITE = /^https?:\/\/(www\.)?recyclemydevice\.co\.uk/i;
const text = (value) => String(value ?? '').trim();
const list = (value) => (Array.isArray(value) ? value : []);

/** "/sell-your-phone" stays as it is, our own full addresses lose the domain, and "gov.uk" gets its https:// back. */
const cleanUrl = (value) => {
  const url = text(value);
  if (!url) return '';
  if (OWN_SITE.test(url)) return url.replace(OWN_SITE, '') || '/';
  if (/^(\/(?!\/)|#|https?:\/\/|mailto:|tel:)/i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) || url.startsWith('//')) throw new RequestError(`“${url}” isn’t an address a link can use`);
  return `https://${url}`;
};

const cleanLinks = (value) =>
  list(value)
    .map(({ label, url } = {}) => ({ label: text(label), url: cleanUrl(url) }))
    .filter(({ label, url }) => label || url);

const cleanFaqs = (value) =>
  list(value)
    .map(({ question, answer } = {}) => ({ question: text(question), answer: text(answer) }))
    .filter(({ question, answer }) => question || answer);

const cleanSeo = (value = {}) => ({
  title: text(value?.title),
  description: text(value?.description),
  canonical: cleanUrl(value?.canonical),
  noindex: value?.noindex === true,
});

const cleanGallery = (value) =>
  list(value)
    .map(({ url, alt } = {}) => ({ url: text(url), alt: text(alt) }))
    .filter(({ url }) => /^(https?:\/\/|\/(?!\/))/i.test(url));

const cleanSpecs = (value) =>
  list(value)
    .map(({ label, value: detail } = {}) => ({ label: text(label), value: text(detail) }))
    .filter(({ label, value: detail }) => label && detail);

const uniqueIds = (value) => [...new Set(list(value).map(String).filter((id) => /^[0-9a-f]{24}$/i.test(id)))];

/** How each field is tidied. Fields that aren't sent are left as they are. */
const tidy = (body, rules) =>
  Object.fromEntries(Object.entries(rules).filter(([key]) => body[key] !== undefined).map(([key, rule]) => [key, rule(body[key])]));

const PAGE_PARTS = {
  heading: text,
  content: cleanArticle,
  imageAlt: text,
  faqs: cleanFaqs,
  links: cleanLinks,
  seo: cleanSeo,
};

/** Moves something to a new address and remembers the old one, so links and Google results keep working. */
const changeAddress = (item, field, oldField, next) => {
  const before = item[field];
  if (before === next) return;
  item[oldField] = [...new Set([...(item[oldField] || []), before])].filter((address) => address && address !== next);
  item[field] = next;
};

/** Checks that /sell/<slug> is free for this phone. Returns the tidy slug. */
const phoneSlug = async (wanted, id) => {
  const slug = slugify(wanted);
  if (!slug) throw new RequestError('Give the page a web address');
  const makers = (await Brand.find().distinct('name')).map(brandSlug);
  if (makers.includes(slug) || slug.endsWith('-series')) {
    throw new RequestError(`/sell/${slug} is already the page that lists those phones. Choose another address`);
  }
  const other = await Device.findOne({ _id: { $ne: id }, $or: [{ slug }, { oldSlugs: slug }] }).select('name slug');
  if (other) {
    throw new RequestError(other.slug === slug ? `/sell/${slug} is already the page for ${other.name}` : `/sell/${slug} used to be ${other.name}, and still sends people there`);
  }
  return slug;
};

/** Checks that /<slug> is free for this landing page. Returns the whole path. */
const landingPath = async (wanted, id) => {
  const slug = slugify(wanted);
  if (!slug) throw new RequestError('Give the page a web address');
  if (RESERVED.has(slug)) throw new RequestError(`/${slug} is already used by the website. Choose another address`);
  const path = `/${slug}`;
  const other = await SitePage.findOne({ _id: { $ne: id }, $or: [{ path }, { oldPaths: path }] }).select('name path');
  if (other) {
    throw new RequestError(other.path === path ? `${path} is already the page called “${other.name}”` : `${path} used to be “${other.name}”, and still sends people there`);
  }
  return path;
};

/** Checks an address of a page the website already has, such as /how-it-works or /sell/iphone-17-series. */
const existingPath = async (wanted) => {
  const path = text(wanted).toLowerCase().replace(/\/+$/, '') || '/';
  if (!/^\/([a-z0-9-]+(\/[a-z0-9-]+)?)?$/.test(path)) throw new RequestError('That isn’t a page on the website');
  if (/^\/(api|app|assets|checkout|counter-offer|data|order-confirmation|panel|phone|recycler|review|review-recycler)(\/|$)/.test(path)) {
    throw new RequestError('That page is private, so it doesn’t appear in Google');
  }
  if (path.startsWith('/blog/')) throw new RequestError('Edit articles under Content');
  if (path.startsWith('/sell/') && (await Device.exists({ slug: path.slice(6) }))) throw new RequestError('Edit that page from its phone');
  if (await SitePage.exists({ kind: 'landing', path })) throw new RequestError('That is one of your landing pages. Edit it there', HTTP_STATUS.BAD_REQUEST);
  return path;
};

module.exports = {
  changeAddress,
  cleanGallery,
  cleanSpecs,
  cleanUrl,
  existingPath,
  landingPath,
  PAGE_PARTS,
  phoneSlug,
  text,
  tidy,
  uniqueIds,
};
