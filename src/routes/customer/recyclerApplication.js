const express = require('express');
const router = express.Router();
const {
  submitApplication,
} = require('../../controllers/customer/recyclerApplicationController');
const { verificationEmailLimiter } = require('../../middlewares/rateLimiter');

// Submit recycler application (emails a 6-digit code to verify the applicant's email)
router.post('/apply', verificationEmailLimiter, submitApplication);

module.exports = router;
