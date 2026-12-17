// Public order routes (no authentication)
const express = require('express');
const router = express.Router();
const {
  createOrder,
  trackOrder,
  answerSent,
  verifyOrder,
  getPriceQuote,
  cancelOrder,
} = require('../../controllers/customer/orderController');
const { sendEmailCode, verifyEmailCode } = require('../../controllers/customer/orderEmailController');
const { checkoutCodeLimiter, checkoutAttemptLimiter, trackingLimiter } = require('../../middlewares/rateLimiter');

// All routes are public (no authentication required)

// Customers prove their email with a 6-digit code before they can place an order
router.post('/email/send-code', checkoutCodeLimiter, sendEmailCode);
router.post('/email/verify-code', checkoutAttemptLimiter, verifyEmailCode);

// Order routes
router.post('/', createOrder);
router.post('/quote', getPriceQuote);
router.post('/verify', verifyOrder);
router.get('/track/:orderNumber', trackingLimiter, trackOrder);
router.post('/track/:orderNumber/sent', trackingLimiter, answerSent);
router.post('/:orderNumber/cancel', cancelOrder);

module.exports = router;
