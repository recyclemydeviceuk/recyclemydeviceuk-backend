// Articles and FAQs. Signed-in admins only, see routes/index.js.
const Blog = require('../../models/Blog');
const FAQ = require('../../models/FAQ');
const { HTTP_STATUS } = require('../../config/constants');
const { cleanArticle, excerptFrom, minutesToRead } = require('../../services/articleService');
const { changeAddress, cleanUrl, PAGE_PARTS, tidy, uniqueIds } = require('../../services/pageService');
const { RequestError, route } = require('../../utils/respond');
const { contains } = require('../../utils/search');
const { slugify } = require('../../utils/slug');

const pick = (body, fields) => Object.fromEntries(fields.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));

const paging = ({ page, limit }, fallback) => {
  const size = Math.min(Math.max(parseInt(limit, 10) || fallback, 1), 500);
  const current = Math.max(parseInt(page, 10) || 1, 1);
  return { page: current, limit: size, skip: (current - 1) * size };
};

// ===== ARTICLES =====

const ARTICLE_FIELDS = [
  'title', 'slug', 'excerpt', 'content', 'image', 'imageAlt', 'category', 'tags', 'author', 'status', 'featured',
  'metaTitle', 'metaDescription', 'focusKeyword', 'noindex',
];
const ARTICLE_RULES = { canonical: cleanUrl, faqs: PAGE_PARTS.faqs, phones: uniqueIds };

const findArticle = async (id) => {
  const article = await Blog.findById(id);
  if (!article) throw new RequestError('We can’t find that article', HTTP_STATUS.NOT_FOUND);
  return article;
};

const saveArticle = async (article, body) => {
  const data = { ...pick(body, ARTICLE_FIELDS), ...tidy(body, ARTICLE_RULES) };
  // Google and anyone who shared the link know the address once an article has been live, so it goes on working
  if (article.publishedAt && data.slug !== undefined) {
    const slug = slugify(data.slug) || article.slug;
    delete data.slug;
    if (slug !== article.slug && (await Blog.exists({ _id: { $ne: article._id }, $or: [{ slug }, { oldSlugs: slug }] }))) {
      throw new RequestError(`/blog/${slug} is already used by another article`);
    }
    changeAddress(article, 'slug', 'oldSlugs', slug);
  }
  if (data.content !== undefined) data.content = cleanArticle(data.content);
  if (data.tags) data.tags = [...new Set(data.tags.map((tag) => String(tag).trim().replace(/^#/, '')).filter(Boolean))];

  article.set(data);
  if (!article.author) article.author = 'Recycle My Device Team';
  if (!article.excerpt) article.excerpt = excerptFrom(article.content);
  article.readTime = minutesToRead(article.content);
  if (article.status === 'published' && !article.publishedAt) article.publishedAt = new Date();
  return article.save();
};

const getAllBlogs = route(async (req) => {
  const { status, category, search } = req.query;
  const { page, limit, skip } = paging(req.query, 10);
  const filter = {
    ...(status && { status }),
    ...(category && { category }),
    ...(search && { $or: [{ title: contains(search) }, { content: contains(search) }] }),
  };
  const [data, total, byStatus] = await Promise.all([
    Blog.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).select('-content'),
    Blog.countDocuments(filter),
    Blog.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const count = (name) => byStatus.find(({ _id }) => _id === name)?.count || 0;
  return {
    data,
    stats: {
      total: byStatus.reduce((sum, row) => sum + row.count, 0),
      published: count('published'),
      draft: count('draft'),
      archived: count('archived'),
    },
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}, 'Failed to load the articles');

const getBlogById = route(async (req) => ({ data: await findArticle(req.params.id) }), 'Failed to load the article');

const createBlog = route(async (req) => ({
  status: HTTP_STATUS.CREATED,
  data: await saveArticle(new Blog(), req.body),
}), 'Failed to save the article');

const updateBlog = route(async (req) => ({
  data: await saveArticle(await findArticle(req.params.id), req.body),
}), 'Failed to save the article');

const deleteBlog = route(async (req) => {
  await (await findArticle(req.params.id)).deleteOne();
  return { message: 'Deleted' };
}, 'Failed to delete the article');

// ===== FAQS =====

const FAQ_FIELDS = ['question', 'answer', 'category', 'order', 'status'];

const getAllFAQs = route(async (req) => {
  const { category, search, status } = req.query;
  const { page, limit, skip } = paging(req.query, 500); // there are few enough to show them all
  const filter = {
    ...(status && { status }),
    ...(category && { category }),
    ...(search && { $or: [{ question: contains(search) }, { answer: contains(search) }] }),
  };
  const [data, total] = await Promise.all([
    FAQ.find(filter).sort({ order: 1, createdAt: 1 }).skip(skip).limit(limit),
    FAQ.countDocuments(filter),
  ]);
  return { data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}, 'Failed to load the FAQs');

const findFaq = async (id) => {
  const faq = await FAQ.findById(id);
  if (!faq) throw new RequestError('We can’t find that question', HTTP_STATUS.NOT_FOUND);
  return faq;
};

const getFAQById = route(async (req) => ({ data: await findFaq(req.params.id) }), 'Failed to load the question');

const createFAQ = route(async (req) => {
  const last = await FAQ.findOne().sort({ order: -1 }).select('order');
  return {
    status: HTTP_STATUS.CREATED,
    data: await FAQ.create({ order: (last?.order || 0) + 1, ...pick(req.body, FAQ_FIELDS) }),
  };
}, 'Failed to save the question');

const updateFAQ = route(async (req) => {
  const faq = await findFaq(req.params.id);
  faq.set(pick(req.body, FAQ_FIELDS));
  return { data: await faq.save() };
}, 'Failed to save the question');

const deleteFAQ = route(async (req) => {
  await (await findFaq(req.params.id)).deleteOne();
  return { message: 'Deleted' };
}, 'Failed to delete the question');

// @desc    Set the order questions appear in
// @route   PUT /api/admin/content/faqs/reorder   { ids: [first, second, ...] }
const reorderFAQs = route(async (req) => {
  const { ids } = req.body;
  if (!Array.isArray(ids) || !ids.length) throw new RequestError('Send the questions in their new order');
  await FAQ.bulkWrite(ids.map((id, index) => ({ updateOne: { filter: { _id: id }, update: { order: index + 1 } } })));
  return { message: 'Order saved' };
}, 'Failed to save the new order');

module.exports = {
  getAllBlogs,
  getBlogById,
  createBlog,
  updateBlog,
  deleteBlog,
  getAllFAQs,
  getFAQById,
  createFAQ,
  updateFAQ,
  deleteFAQ,
  reorderFAQs,
};
