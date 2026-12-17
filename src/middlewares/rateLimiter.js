// Rate limiting middleware
const rateLimit = require('express-rate-limit');
const { RATE_LIMIT, HTTP_STATUS } = require('../config/constants');

// General API rate limiter
const generalLimiter = rateLimit({
  windowMs: RATE_LIMIT.WINDOW_MS, // 15 minutes
  max: RATE_LIMIT.MAX_REQUESTS, // 100 requests per windowMs
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again later',
  },
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(HTTP_STATUS.TOO_MANY_REQUESTS || 429).json({
      success: false,
      message: 'Too many requests, please try again later',
    });
  },
});

// Strict limiter for authentication routes (prevent brute force)
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 requests per windowMs
  message: {
    success: false,
    message: 'Too many authentication attempts, please try again after 15 minutes',
  },
  skipSuccessfulRequests: true, // Don't count successful requests
  standardHeaders: true,
  legacyHeaders: false,
});

// OTP limiter (prevent OTP spam)
const otpLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 3, // 3 OTP requests per 5 minutes
  message: {
    success: false,
    message: 'Too many OTP requests, please try again after 5 minutes',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Password reset limiter
const passwordResetLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // 3 password reset requests per hour
  message: {
    success: false,
    message: 'Too many password reset attempts, please try again after 1 hour',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// File upload limiter
const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 file uploads per 15 minutes
  message: {
    success: false,
    message: 'Too many file uploads, please try again later',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Contact form limiter (prevent spam)
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 5, // 5 contact form submissions per hour
  message: {
    success: false,
    message: 'Too many contact form submissions, please try again later',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Review submission limiter
const reviewLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20, // checking the order number counts as well as sending the review
  message: {
    success: false,
    message: 'Too many tries. Please wait an hour and try again.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Recycler signup verification emails (applications and code resends)
const verificationEmailLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // 5 verification emails per windowMs
  message: {
    success: false,
    message: 'Too many verification emails requested. Please try again in 15 minutes.',
  },
  skipFailedRequests: true, // only count requests that actually sent an email
  standardHeaders: true,
  legacyHeaders: false,
});

// Recycler signup verification code attempts (only failed attempts count)
const verificationAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10, // 10 failed attempts per windowMs
  message: {
    success: false,
    message: 'Too many verification attempts. Please try again in 15 minutes.',
  },
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
});

// Checkout email codes. Higher than the seller limit because mobile customers often share an IP address;
// each email address also has its own wait between codes.
const checkoutCodeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 15, // 15 emails per windowMs
  message: {
    success: false,
    message: 'Too many codes requested. Please try again in 15 minutes.',
  },
  skipFailedRequests: true, // only count requests that actually sent an email
  standardHeaders: true,
  legacyHeaders: false,
});

// Checkout code attempts (only failed attempts count)
const checkoutAttemptLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 20, // 20 failed attempts per windowMs
  message: {
    success: false,
    message: 'Too many incorrect codes. Please try again in 15 minutes.',
  },
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
});

// Order tracking. Order numbers are short, so this stops anyone working through them.
const trackingLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 40,
  message: {
    success: false,
    message: 'Too many tries. Please wait 15 minutes and try again.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

module.exports = {
  generalLimiter,
  trackingLimiter,
  checkoutCodeLimiter,
  checkoutAttemptLimiter,
  verificationEmailLimiter,
  verificationAttemptLimiter,
  authLimiter,
  otpLimiter,
  passwordResetLimiter,
  uploadLimiter,
  contactLimiter,
  reviewLimiter,
};
