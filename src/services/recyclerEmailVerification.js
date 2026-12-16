// Recycler signup email verification: 6-digit codes emailed to new sellers.
// A seller must verify their email before they can log in to the recycler portal.
const Recycler = require('../models/Recycler');
const RecyclerApplication = require('../models/RecyclerApplication');
const { sendRecyclerEmailVerification } = require('./email/brevoService');
const { HTTP_STATUS } = require('../config/constants');
const { CODE_TTL_MINUTES, normalizeEmail, issueCode, checkCode } = require('./emailCodes');

const OTP_TYPE = 'recycler_email_verification';

/**
 * Find what a seller email belongs to: their recycler account (once approved) and/or
 * their latest open application (pending or approved).
 */
const findSellerByEmail = async (email) => {
  const [recycler, application] = await Promise.all([
    Recycler.findOne({ email }),
    RecyclerApplication.findOne({ email, status: { $in: ['pending', 'approved'] } }).sort({ createdAt: -1 }),
  ]);
  return { recycler, application };
};

// The recycler account is the source of truth once it exists; before that, the application is.
const isSellerEmailVerified = ({ recycler, application }) =>
  recycler ? recycler.emailVerified === true : Boolean(application && application.emailVerified);

/**
 * Email a fresh 6-digit verification code, replacing any earlier unused code.
 * Throws if the email could not be sent.
 */
const sendVerificationCode = (email, name) =>
  issueCode(OTP_TYPE, email, (otp) =>
    sendRecyclerEmailVerification(email, { otp, email, name, expiresInMinutes: CODE_TTL_MINUTES })
  );

/**
 * Check a verification code. Returns { ok: true } or { ok: false, status, message, attemptsLeft? }.
 */
const checkVerificationCode = (email, code) => checkCode(OTP_TYPE, email, code);

/** Mark the email verified on the seller's open application(s) and their recycler account. */
const markSellerEmailVerified = async (email) => {
  const update = { $set: { emailVerified: true, emailVerifiedAt: new Date() } };
  await Promise.all([
    RecyclerApplication.updateMany({ email, status: { $in: ['pending', 'approved'] }, emailVerified: { $ne: true } }, update),
    Recycler.updateMany({ email, emailVerified: { $ne: true } }, update),
  ]);
};

/**
 * Respond 403 EMAIL_NOT_VERIFIED to a login attempt, emailing a fresh code so the seller
 * can verify straight away.
 */
const rejectUnverifiedLogin = async (res, email, name) => {
  let verificationEmailSent = true;
  try {
    await sendVerificationCode(email, name);
  } catch (error) {
    console.error('Recycler verification email failed:', error.message);
    verificationEmailSent = false;
  }

  return res.status(HTTP_STATUS.FORBIDDEN).json({
    success: false,
    code: 'EMAIL_NOT_VERIFIED',
    message: verificationEmailSent
      ? 'Please verify your email before logging in. We have sent a 6-digit code to your email.'
      : 'Please verify your email before logging in. We could not send a code just now, please request a new one.',
    data: { email, verificationEmailSent },
  });
};

module.exports = {
  CODE_TTL_MINUTES,
  normalizeEmail,
  findSellerByEmail,
  isSellerEmailVerified,
  sendVerificationCode,
  checkVerificationCode,
  markSellerEmailVerified,
  rejectUnverifiedLogin,
};
