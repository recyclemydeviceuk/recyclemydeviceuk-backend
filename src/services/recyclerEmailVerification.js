// Recycler signup email verification: 6-digit codes emailed to new sellers.
// A seller must verify their email before they can log in to the recycler portal.
const crypto = require('crypto');
const OTP = require('../models/OTP');
const Recycler = require('../models/Recycler');
const RecyclerApplication = require('../models/RecyclerApplication');
const { sendRecyclerEmailVerification } = require('./email/brevoService');
const { HTTP_STATUS } = require('../config/constants');

const OTP_TYPE = 'recycler_email_verification';
const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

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
const sendVerificationCode = async (email, name) => {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);

  await OTP.deleteMany({ email, type: OTP_TYPE });
  await OTP.create({ email, otp, type: OTP_TYPE, expiresAt });

  await sendRecyclerEmailVerification(email, { otp, email, name, expiresInMinutes: CODE_TTL_MINUTES });
};

const codesMatch = (expected, given) => {
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(given).trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Check a verification code. Returns { ok: true } or { ok: false, status, message, attemptsLeft? }.
 */
const checkVerificationCode = async (email, code) => {
  const record = await OTP.findOne({ email, type: OTP_TYPE, verified: false }).sort({ createdAt: -1 });

  if (!record) {
    return { ok: false, status: HTTP_STATUS.BAD_REQUEST, message: 'No active verification code. Please request a new one.' };
  }

  if (new Date() > record.expiresAt) {
    await OTP.deleteOne({ _id: record._id });
    return { ok: false, status: HTTP_STATUS.BAD_REQUEST, message: 'This code has expired. Please request a new one.' };
  }

  if (record.attempts >= MAX_ATTEMPTS) {
    await OTP.deleteOne({ _id: record._id });
    return { ok: false, status: HTTP_STATUS.TOO_MANY_REQUESTS, message: 'Too many incorrect attempts. Please request a new code.' };
  }

  if (!codesMatch(record.otp, code)) {
    record.attempts += 1;
    await record.save();
    const attemptsLeft = MAX_ATTEMPTS - record.attempts;
    return {
      ok: false,
      status: HTTP_STATUS.BAD_REQUEST,
      message: attemptsLeft > 0
        ? `Incorrect code. ${attemptsLeft} attempt${attemptsLeft === 1 ? '' : 's'} left.`
        : 'Incorrect code. Please request a new one.',
      attemptsLeft,
    };
  }

  await OTP.deleteOne({ _id: record._id });
  return { ok: true };
};

/** Mark the email verified on the seller's open application(s) and their recycler account. */
const markSellerEmailVerified = async (email) => {
  const update = { $set: { emailVerified: true, emailVerifiedAt: new Date() } };
  await Promise.all([
    RecyclerApplication.updateMany({ email, status: { $in: ['pending', 'approved'] }, emailVerified: { $ne: true } }, update),
    Recycler.updateOne({ email, emailVerified: { $ne: true } }, update),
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
