// The lists an admin looks after: brands, conditions, sizes, categories and statuses.
// Signed-in admins only, see routes/index.js.
const { HTTP_STATUS } = require('../../config/constants');
const { uploadToS3, deleteFromS3 } = require('../../config/aws');
const Blog = require('../../models/Blog');
const BlogCategory = require('../../models/BlogCategory');
const Brand = require('../../models/Brand');
const Condition = require('../../models/Condition');
const Device = require('../../models/Device');
const DeviceCategory = require('../../models/DeviceCategory');
const FAQ = require('../../models/FAQ');
const FAQCategory = require('../../models/FAQCategory');
const Order = require('../../models/Order');
const OrderStatus = require('../../models/OrderStatus');
const PaymentStatus = require('../../models/PaymentStatus');
const StorageOption = require('../../models/StorageOption');
const { MAX_WORDS, wordCount } = require('../../config/offer');
const { RequestError, route } = require('../../utils/respond');

const count = (number, one, many) => `${number} ${number === 1 ? one : many}`;
const phones = (number) => `${count(number, 'phone uses', 'phones use')} it`;
const pick = (body, fields) => Object.fromEntries(fields.filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
const toKey = (label) => String(label || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

const findOr404 = async (Model, id, what) => {
  const item = await Model.findById(id);
  if (!item) throw new RequestError(`We can’t find that ${what}`, HTTP_STATUS.NOT_FOUND);
  return item;
};

/** "ee" counts as the same name as "EE". */
const nameTaken = (Model, name, id) =>
  Model.exists({ name: String(name).trim(), ...(id && { _id: { $ne: id } }) }).collation({ locale: 'en', strength: 2 });

/**
 * List, create, update and delete for one list.
 * @param {object} options
 * @param {string} options.what - what one item is called, used in messages
 * @param {string[]} options.fields - what the panel may set
 * @param {object} options.sort
 * @param {Function} [options.prepare] - (data) => data, when creating
 * @param {Function} [options.usage] - async (item) => text such as "3 phones use it", or '' when nothing does
 * @param {Function} [options.rename] - async (from, to) updates everything that stores the name. Without it, an
 *   item that is being used cannot be renamed.
 */
const listRoutes = (Model, { what, fields, sort, prepare = (data) => data, usage, rename }) => ({
  list: route(async () => ({ data: await Model.find().sort(sort) }), `Failed to load the ${what} list`),

  create: route(async (req) => {
    const data = prepare(pick(req.body, fields));
    if (data.name && (await nameTaken(Model, data.name))) throw new RequestError('That name is already being used');
    return { status: HTTP_STATUS.CREATED, data: await Model.create(data) };
  }, `Failed to add the ${what}`),

  update: route(async (req) => {
    const item = await findOr404(Model, req.params.id, what);
    const oldName = item.name;
    item.set(pick(req.body, fields));

    if (item.name !== oldName) {
      await item.validate();
      if (await nameTaken(Model, item.name, item._id)) throw new RequestError('That name is already being used');
      if (rename) {
        await rename(oldName, item.name);
      } else {
        const used = usage && (await usage({ ...item.toObject(), name: oldName }));
        if (used) throw new RequestError(`${oldName} can’t be renamed because ${used}. Add a new one instead.`);
      }
    }
    await item.save();
    return { data: item };
  }, `Failed to save the ${what}`),

  remove: route(async (req) => {
    const item = await findOr404(Model, req.params.id, what);
    if (item.isDefault) throw new RequestError(`${item.label} is needed for orders to work, so it can’t be deleted`);
    const used = usage && (await usage(item));
    if (used) throw new RequestError(`${item.label || item.name} can’t be deleted because ${used}`);
    await item.deleteOne();
    return { message: 'Deleted' };
  }, `Failed to delete the ${what}`),
});

const phonesWith = (field) => async ({ name }) => {
  const used = await Device.countDocuments({ [field]: name });
  return used ? phones(used) : '';
};

const storageOptions = listRoutes(StorageOption, {
  what: 'storage size',
  fields: ['name', 'category', 'description', 'order'],
  sort: { category: 1, order: 1, name: 1 },
  usage: phonesWith('storageOptions'),
});

// New, Working and Broken are fixed (config/conditions.js), because prices, phones and orders all share them. Only what
// each one means can be changed, and it changes for customers, recyclers and admins together.
const conditionRoutes = listRoutes(Condition, { what: 'condition', fields: ['description'], sort: { order: 1, name: 1 } });
const conditions = {
  list: conditionRoutes.list,
  update: (req, res, next) => {
    const description = String(req.body.description || '').trim();
    const problem = !description ? 'Write what this condition means' : wordCount(description) > MAX_WORDS ? `Keep it to ${MAX_WORDS} words or fewer` : '';
    if (problem) return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: problem });
    req.body.description = description;
    return conditionRoutes.update(req, res, next);
  },
};

const deviceCategories = listRoutes(DeviceCategory, {
  what: 'category',
  fields: ['label', 'description', 'order'],
  sort: { order: 1, label: 1 },
  prepare: (data) => ({ ...data, value: toKey(data.label) }), // the key phones are saved with, so it never changes
  usage: async ({ value }) => {
    const used = await Device.countDocuments({ category: value });
    return used ? phones(used) : '';
  },
});

const contentCategory = (Model, Content, one, many) => ({
  what: 'category',
  fields: ['name', 'description', 'order'],
  sort: { order: 1, name: 1 },
  usage: async ({ name }) => {
    const used = await Content.countDocuments({ category: name });
    return used ? `${count(used, one, many)} it` : '';
  },
  rename: (from, to) => Content.updateMany({ category: from }, { category: to }, { timestamps: false }),
});

const blogCategories = listRoutes(BlogCategory, {
  ...contentCategory(BlogCategory, Blog, 'article uses', 'articles use'),
  prepare: (data) => ({ ...data, slug: toKey(data.name).replace(/_/g, '-') }),
});
const faqCategories = listRoutes(FAQCategory, contentCategory(FAQCategory, FAQ, 'question uses', 'questions use'));

/** Orders are saved with a status's name, so that is made once from the label and then stays the same. */
const statusList = (field, what, extraFields) => ({
  what,
  fields: ['label', 'description', 'color', 'order', ...extraFields],
  sort: { order: 1, name: 1 },
  prepare: (data) => ({ ...data, name: toKey(data.label) }),
  usage: async ({ name }) => {
    const used = await Order.countDocuments({ [field]: name });
    return used ? `${count(used, 'order has', 'orders have')} this status` : '';
  },
});
const orderStatuses = listRoutes(OrderStatus, statusList('status', 'order status', ['emailMessage', 'nextSteps', 'phoneReceived', 'emailCustomer']));
const paymentStatuses = listRoutes(PaymentStatus, statusList('paymentStatus', 'payment status', []));

// ===== Brands, which can have a logo =====

const removeLogo = (key) =>
  deleteFromS3(key).catch((error) => console.error('Could not delete the old brand logo:', error.message));

const getAllBrands = route(async () => ({ data: await Brand.find().sort({ name: 1 }) }), 'Failed to load the brands');

const createBrand = route(async (req) => {
  const brand = new Brand({ name: req.body.name });
  await brand.validate();
  if (await nameTaken(Brand, brand.name)) throw new RequestError('That brand is already in the list');
  if (req.file) {
    const { url, key } = await uploadToS3(req.file, 'brand-logos');
    brand.set({ logo: url, logoKey: key });
  }
  return { status: HTTP_STATUS.CREATED, data: await brand.save() };
}, 'Failed to add the brand');

const updateBrand = route(async (req) => {
  const brand = await findOr404(Brand, req.params.id, 'brand');
  const oldLogo = brand.logoKey;
  brand.name = req.body.name;
  await brand.validate();
  if (await nameTaken(Brand, brand.name, brand._id)) throw new RequestError('That brand is already in the list');

  const replaced = Boolean(req.file) || req.body.deleteLogo === 'true';
  if (req.file) {
    const { url, key } = await uploadToS3(req.file, 'brand-logos');
    brand.set({ logo: url, logoKey: key });
  } else if (replaced) {
    brand.set({ logo: undefined, logoKey: undefined });
  }
  await brand.save();
  if (replaced && oldLogo) await removeLogo(oldLogo);
  return { data: brand };
}, 'Failed to save the brand');

const deleteBrand = route(async (req) => {
  const brand = await findOr404(Brand, req.params.id, 'brand');
  const used = await Device.countDocuments({ brand: brand._id });
  if (used) throw new RequestError(`${brand.name} can’t be deleted because ${phones(used)}`);
  await brand.deleteOne();
  if (brand.logoKey) await removeLogo(brand.logoKey);
  return { message: 'Deleted' };
}, 'Failed to delete the brand');

// ===== Picture uploads =====

const IMAGE_FOLDERS = { blog: 'blog-images', device: 'device-images', pages: 'page-images' };

// @desc    Upload a picture
// @route   POST /api/admin/utilities/upload-image
const uploadImage = route(async (req) => {
  if (!req.file) throw new RequestError('Choose a picture first');
  if (!req.file.mimetype.startsWith('image/')) throw new RequestError('Pictures must be JPG, PNG or WebP');
  const { url, key } = await uploadToS3(req.file, IMAGE_FOLDERS[req.body.folder] || IMAGE_FOLDERS.device);
  return { data: { url, key } };
}, 'The picture could not be uploaded. Please try again.');

module.exports = {
  blogCategories,
  conditions,
  deviceCategories,
  faqCategories,
  orderStatuses,
  paymentStatuses,
  storageOptions,
  createBrand,
  deleteBrand,
  getAllBrands,
  updateBrand,
  uploadImage,
};
