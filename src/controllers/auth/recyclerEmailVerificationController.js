// Recycler signup email verification (6-digit code)
const { HTTP_STATUS } = require('../../config/constants');
const {
  normalizeEmail,
  findSellerByEmail,
  isSellerEmailVerified,
  sendVerificationCode,
  checkVerificationCode,
  markSellerEmailVerified,
} = require('../../services/recyclerEmailVerification');

// What the seller can do next, once their email is verified.
const nextStep = ({ recycler }) => {
  if (recycler && recycler.status === 'approved') return { canLogin: true, accountStatus: 'approved' };
  if (recycler) return { canLogin: false, accountStatus: recycler.status };
  return { canLogin: false, accountStatus: 'pending_review' };
};

const notFound = (res) =>
  res.status(HTTP_STATUS.NOT_FOUND).json({
    success: false,
    message: 'No seller account or application was found for this email.',
  });

// @desc    Verify a seller's email with the 6-digit code sent at signup
// @route   POST /api/auth/recycler/verify-email
// @access  Public
const verifyRecyclerEmail = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const otp = String(req.body.otp || '').trim();

    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Email and a 6-digit code are required',
      });
    }

    const seller = await findSellerByEmail(email);
    if (!seller.recycler && !seller.application) return notFound(res);

    if (isSellerEmailVerified(seller)) {
      return res.status(HTTP_STATUS.OK).json({
        success: true,
        message: 'Your email is already verified.',
        data: { email, emailVerified: true, alreadyVerified: true, ...nextStep(seller) },
      });
    }

    const result = await checkVerificationCode(email, otp);
    if (!result.ok) {
      return res.status(result.status).json({
        success: false,
        message: result.message,
        ...(result.attemptsLeft !== undefined && { attemptsLeft: result.attemptsLeft }),
      });
    }

    await markSellerEmailVerified(email);
    const step = nextStep(seller);

    return res.status(HTTP_STATUS.OK).json({
      success: true,
      message: step.canLogin
        ? 'Email verified. You can now log in.'
        : 'Email verified. Our team will review your application and email you once it is approved.',
      data: { email, emailVerified: true, ...step },
    });
  } catch (error) {
    console.error('Verify Recycler Email Error:', error);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Email verification failed. Please try again.',
    });
  }
};

// @desc    Send a new verification code to a seller's email
// @route   POST /api/auth/recycler/resend-verification
// @access  Public
const resendRecyclerVerification = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);

    if (!email) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Email is required',
      });
    }

    const seller = await findSellerByEmail(email);
    if (!seller.recycler && !seller.application) return notFound(res);

    if (isSellerEmailVerified(seller)) {
      return res.status(HTTP_STATUS.OK).json({
        success: true,
        message: 'Your email is already verified.',
        data: { email, emailVerified: true, alreadyVerified: true, ...nextStep(seller) },
      });
    }

    const name = (seller.recycler && seller.recycler.name) || (seller.application && seller.application.name);
    try {
      await sendVerificationCode(email, name);
    } catch (error) {
      console.error('Recycler verification email failed:', error.message);
      return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
        success: false,
        message: 'We could not send the verification email. Please try again shortly.',
      });
    }

    return res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'A new verification code has been sent to your email.',
      data: { email, emailVerified: false },
    });
  } catch (error) {
    console.error('Resend Recycler Verification Error:', error);
    return res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Could not send a new code. Please try again.',
    });
  }
};

module.exports = {
  verifyRecyclerEmail,
  resendRecyclerVerification,
};
