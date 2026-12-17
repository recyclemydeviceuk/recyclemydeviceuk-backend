// Public review routes
const router = require('express').Router();
const { checkReviewEligibility, getReviews, submitReview } = require('../../controllers/customer/reviewController');
const { reviewLimiter } = require('../../middlewares/rateLimiter');

router.get('/', getReviews);
router.post('/check-eligibility', reviewLimiter, checkReviewEligibility);
router.post('/', reviewLimiter, submitReview);

module.exports = router;
