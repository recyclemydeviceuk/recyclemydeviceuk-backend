// Admin utilities routes (signed-in admins only, see routes/index.js)
const router = require('express').Router();
const utilities = require('../../controllers/admin/utilitiesController');
const { handleMulterError, uploadSingle } = require('../../middlewares/upload');

router.post('/upload-image', uploadSingle('image'), utilities.uploadImage);

router.get('/brands', utilities.getAllBrands);
router.post('/brands', uploadSingle('logo'), utilities.createBrand);
router.put('/brands/:id', uploadSingle('logo'), utilities.updateBrand);
router.delete('/brands/:id', utilities.deleteBrand);

// Every other list works the same way. Conditions are fixed, so they can only be edited.
Object.entries({
  'storage-options': utilities.storageOptions,
  'device-categories': utilities.deviceCategories,
  conditions: utilities.conditions,
  'blog-categories': utilities.blogCategories,
  'faq-categories': utilities.faqCategories,
  'order-statuses': utilities.orderStatuses,
  'payment-statuses': utilities.paymentStatuses,
}).forEach(([path, { list, create, update, remove }]) => {
  router.get(`/${path}`, list);
  router.put(`/${path}/:id`, update);
  if (create) router.post(`/${path}`, create);
  if (remove) router.delete(`/${path}/:id`, remove);
});

// Older addresses, kept until the new panel is live
router.get('/constants/order-statuses', utilities.orderStatuses.list);
router.get('/constants/payment-statuses', utilities.paymentStatuses.list);

router.use(handleMulterError); // says what is wrong with a picture that is too big or the wrong type

module.exports = router;
