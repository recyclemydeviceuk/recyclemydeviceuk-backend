// Admin review routes
const router = require('express').Router();
const {
  getAllReviews,
  getReviewStats,
  approveReview,
  rejectReview,
  deleteReview,
} = require('../../controllers/admin/reviewController');
const { protect, adminOnly } = require('../../middlewares/authMiddleware');

router.use(protect, adminOnly);

router.get('/', getAllReviews);
router.get('/stats', getReviewStats);
router.patch('/:id/approve', approveReview);
router.patch('/:id/reject', rejectReview);
router.delete('/:id', deleteReview);

module.exports = router;
