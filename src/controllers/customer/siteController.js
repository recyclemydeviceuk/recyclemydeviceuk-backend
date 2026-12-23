// Everything the website needs to write its pages, in one reply. It asks for prices and reviews separately.
const Blog = require('../../models/Blog');
const Device = require('../../models/Device');
const FAQ = require('../../models/FAQ');
const SitePage = require('../../models/SitePage');
const { conditionMeanings } = require('../../services/conditionService');
const { route } = require('../../utils/respond');
const { slugify } = require('../../utils/slug');

const PHONE_FIELDS =
  'name slug oldSlugs brand category image imageAlt gallery heading description content specs faqs related links seo storageOptions conditionOptions updatedAt';
const POST_FIELDS = 'title slug oldSlugs excerpt image imageAlt category author featured publishedAt updatedAt readTime phones tags canonical noindex';
const PAGE_FIELDS = '-_id kind path oldPaths name template heading intro content image imageAlt blocks brand phones faqs links seo publishedAt updatedAt';

// @desc    Active phones, published articles, questions and managed pages
// @route   GET /api/customer/site
// @access  Public
const getSite = route(async () => {
  const [devices, posts, faqs, pages, conditions] = await Promise.all([
    Device.find({ status: 'active' }).sort({ createdAt: -1 }).select(PHONE_FIELDS).populate('brand', 'name').lean(),
    Blog.find({ status: 'published' }).sort({ publishedAt: -1, createdAt: -1 }).select(POST_FIELDS).lean(),
    FAQ.find({ status: 'active' }).sort({ order: 1, createdAt: -1 }).select('-_id category question answer').lean(),
    SitePage.find({ status: 'published' }).sort({ publishedAt: 1 }).select(PAGE_FIELDS).populate('brand', 'name').lean(),
    conditionMeanings(),
  ]);
  return {
    data: {
      devices: devices.filter(({ brand, name }) => brand?.name && name).map((device) => ({ ...device, slug: device.slug || slugify(device.name) })),
      posts,
      faqs,
      conditions, // what New, Working and Broken mean
      pages: pages.map(({ brand, ...page }) => ({ ...page, ...(brand?.name && { brand: brand.name }) })),
    },
  };
}, 'Failed to load the website’s pages');

module.exports = { getSite };
