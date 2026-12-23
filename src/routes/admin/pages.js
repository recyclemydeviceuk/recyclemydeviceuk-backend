// Admin routes for landing pages and page SEO
const express = require('express');
const pages = require('../../controllers/admin/pageController');
const { protect, adminOnly } = require('../../middlewares/authMiddleware');

const router = express.Router();
router.use(protect, adminOnly);

router.get('/', pages.listPages);
router.post('/', pages.createPage);
router.get('/existing', pages.getExisting);
router.put('/existing', pages.saveExisting);
router.get('/:id', pages.getPage);
router.put('/:id', pages.updatePage);
router.delete('/:id', pages.deletePage);

module.exports = router;
