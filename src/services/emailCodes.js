// 6-digit codes sent by email to prove an address is real and belongs to the person using it.
// Shared by seller signup and customer checkout; `type` keeps their codes apart.
const crypto = require('crypto');
const OTP = require('../models/OTP');
const { HTTP_STATUS } = require('../config/constants');

const CODE_TTL_MINUTES = 10;
const MAX_ATTEMPTS = 5;

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

/**
 * Create a fresh code, replacing any earlier one, and hand it to `send`.
 * Throws if the email could not be sent, leaving no unused code behind.
 */
const issueCode = async (type, email, send) => {
  const otp = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000);

  await OTP.deleteMany({ email, type });
  const record = await OTP.create({ email, otp, type, expiresAt });

  try {
    await send(otp);
  } catch (error) {
    await OTP.deleteOne({ _id: record._id });
    throw error;
  }
};

const codesMatch = (expected, given) => {
  const a = Buffer.from(String(expected));
  const b = Buffer.from(String(given).trim());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

/**
 * Check a code. Returns { ok: true } or { ok: false, status, message, attemptsLeft? }.
 * The attempt is counted before comparing, so parallel guesses cannot get past the limit.
 */
const checkCode = async (type, email, code) => {
  const latest = await OTP.findOne({ email, type, verified: false }).sort({ createdAt: -1 });

  if (!latest) {
    return { ok: false, status: HTTP_STATUS.BAD_REQUEST, message: 'No active verification code. Please request a new one.' };
  }

  if (new Date() > latest.expiresAt) {
    await OTP.deleteOne({ _id: latest._id });
    return { ok: false, status: HTTP_STATUS.BAD_REQUEST, message: 'This code has expired. Please request a new one.' };
  }

  const record = await OTP.findOneAndUpdate(
    { _id: latest._id, attempts: { $lt: MAX_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { new: true }
  );

  if (!record) {
    return { ok: false, status: HTTP_STATUS.TOO_MANY_REQUESTS, message: 'Too many incorrect attempts. Please request a new code.' };
  }

  if (!codesMatch(record.otp, code)) {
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

  // Each code works once, even if it is submitted twice at the same moment.
  const { deletedCount } = await OTP.deleteOne({ _id: record._id });
  if (deletedCount === 0) {
    return { ok: false, status: HTTP_STATUS.BAD_REQUEST, message: 'This code has already been used. Please request a new one.' };
  }
  return { ok: true };
};

module.exports = { CODE_TTL_MINUTES, normalizeEmail, issueCode, checkCode };
