// Pages the team manages: their own landing pages, and extra details for pages the website already has.
// Signed-in admins only, see routes/index.js.
const SitePage = require('../../models/SitePage');
const { HTTP_STATUS } = require('../../config/constants');
const { changeAddress, existingPath, landingPath, PAGE_PARTS, text, tidy, uniqueIds } = require('../../services/pageService');
const { RequestError, route } = require('../../utils/respond');
const { contains } = require('../../utils/search');

const RULES = {
  ...PAGE_PARTS,
  name: text,
  intro: text,
  image: text,
  template: text,
  blocks: (value) => [...new Set(Array.isArray(value) ? value : [])],
  brand: (value) => value || null,
  phones: uniqueIds,
  status: text,
};

const findPage = async (id) => {
  const page = await SitePage.findById(id);
  if (!page) throw new RequestError('We can’t find that page', HTTP_STATUS.NOT_FOUND);
  return page;
};

// @desc    Every managed page, newest change first
// @route   GET /api/admin/pages?kind=landing&status=draft&search=iphone
const listPages = route(async (req) => {
  const { kind, search, status } = req.query;
  const filter = {
    ...(kind && { kind }),
    ...(status && { status }),
    ...(search && { $or: [{ name: contains(search) }, { path: contains(search) }, { heading: contains(search) }] }),
  };
  const data = await SitePage.find(filter).sort({ updatedAt: -1 }).limit(1000).select('-content');
  return { data };
}, 'Failed to load the pages');

const getPage = route(async (req) => ({ data: await findPage(req.params.id) }), 'Failed to load the page');

const saveLanding = async (page, body) => {
  page.set(tidy(body, RULES));
  const wanted = body.path !== undefined ? body.path : page.path || page.name;
  const path = await landingPath(wanted, page._id);
  // Only an address people could have visited is worth remembering
  if (page.publishedAt) changeAddress(page, 'path', 'oldPaths', path);
  else page.path = path;
  if (page.status === 'published' && !page.publishedAt) page.publishedAt = new Date();
  return page.save();
};

const createPage = route(async (req) => ({
  status: HTTP_STATUS.CREATED,
  data: await saveLanding(new SitePage({ kind: 'landing' }), req.body),
}), 'Failed to save the page');

const updatePage = route(async (req) => {
  const page = await findPage(req.params.id);
  if (page.kind !== 'landing') throw new RequestError('That page belongs to the website. Edit it under Website pages');
  return { data: await saveLanding(page, req.body) };
}, 'Failed to save the page');

const deletePage = route(async (req) => {
  await (await findPage(req.params.id)).deleteOne();
  return { message: 'Deleted' };
}, 'Failed to delete the page');

// @desc    The team's details for a page the website already has. Null when it still has its original ones.
// @route   GET /api/admin/pages/existing?path=/how-it-works
const getExisting = route(async (req) => ({
  data: await SitePage.findOne({ kind: 'existing', path: await existingPath(req.query.path) }),
}), 'Failed to load the page');

// @route   PUT /api/admin/pages/existing   { path, name, seo, heading, content, ... }
const saveExisting = route(async (req) => {
  const path = await existingPath(req.body.path);
  const page = (await SitePage.findOne({ kind: 'existing', path })) || new SitePage({ kind: 'existing', path });
  page.set({ ...tidy(req.body, RULES), status: 'published', template: 'existing', blocks: [] });
  if (!page.publishedAt) page.publishedAt = new Date();
  return { data: await page.save() };
}, 'Failed to save the page');

module.exports = { createPage, deletePage, getExisting, getPage, listPages, saveExisting, updatePage };
