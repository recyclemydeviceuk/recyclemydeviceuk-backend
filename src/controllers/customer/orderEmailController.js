// Checkout email verification (6-digit code)
const { HTTP_STATUS } = require('../../config/constants');
const { normalizeEmail } = require('../../services/emailCodes');
const {
  RESEND_WAIT_SECONDS,
  sendCheckoutCode,
  checkCheckoutCode,
  createEmailProof,
} = require('../../services/customerEmailVerification');

const EMAIL_PATTERN = /^[^\s@<>(),;:"[\]\\]+@[^\s@<>(),;:"[\]\\]+\.[a-z]{2,}$/i;

const readEmail = (value) => {
  const email = typeof value === 'string' ? normalizeEmail(value) : '';
  return email.length <= 254 && EMAIL_PATTERN.test(email) ? email : null;
};

// @desc    Email a 6-digit code to a customer at checkout
// @route   POST /api/customer/orders/email/send-code
// @access  Public
const sendEmailCode = async (req, res) => {
  const email = readEmail(req.body.email);
  if (!email) {
    return res.status(HTTP_STATUS.BAD_REQUEST).json({
      success: false,
      message: 'Please enter a valid email address.',
    });
  }

  try {
    const result = await sendCheckoutCode(email);
    if (!result.ok) {
      return res.status(result.status).json({
        success: false,
        code: 'CODE_RECENTLY_SENT',
        message: result.message,
        data: { email, retryAfter: result.retryAfter },
      });
    }

    return res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'We have emailed you a 6-digit code.',
      data: { email, retryAfter: RESEND_WAIT_SECONDS },
    });
  } catch (error) {
    console.error('Checkout email code failed:', error.message);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'We could not send the code. Please check the email address and try again.',
    });
  }
};

// @desc    Check the code and return proof that the email is verified
// @route   POST /api/customer/orders/email/verify-code
// @access  Public
const verifyEmailCode = async (req, res) => {
  const email = readEmail(req.body.email);
  const code = String(req.body.code || '').trim();
  if (!email || !/^\d{6}$/.test(code)) {
    return res.status(HTTP_STATUS.BAD_REQUEST).json({
      success: false,
      message: 'Please enter the 6-digit code from your email.',
    });
  }

  try {
    const result = await checkCheckoutCode(email, code);
    if (!result.ok) {
      return res.status(result.status).json({
        success: false,
        message: result.message,
        ...(result.attemptsLeft !== undefined && { data: { attemptsLeft: result.attemptsLeft } }),
      });
    }

    return res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Email verified.',
      data: { email, ...(await createEmailProof(email)) },
    });
  } catch (error) {
    console.error('Checkout code check failed:', error.message);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'We could not check the code. Please try again.',
    });
  }
};

module.exports = { sendEmailCode, verifyEmailCode };
