// Checkout email verification: a customer enters a 6-digit code, gets a short-lived proof that the
// email is theirs, and sends that proof with the order.
const crypto = require('crypto');
const OTP = require('../models/OTP');
const { HTTP_STATUS } = require('../config/constants');
const { sendCheckoutEmailCode } = require('./email/brevoService');
const { CODE_TTL_MINUTES, issueCode, checkCode } = require('./emailCodes');

const OTP_TYPE = 'customer_email_verification';
const PROOF_TYPE = 'customer_email_proof';
const PROOF_TTL_MINUTES = 120;
const MAX_ORDERS_PER_PROOF = 10;
const RESEND_WAIT_SECONDS = 45;

/** Returns { ok: true } or { ok: false, status, message, retryAfter }. Throws if the email fails to send. */
const sendCheckoutCode = async (email) => {
  const recent = await OTP.findOne({
    email,
    type: OTP_TYPE,
    createdAt: { $gt: new Date(Date.now() - RESEND_WAIT_SECONDS * 1000) },
  });
  if (recent) {
    const retryAfter = Math.max(1, Math.ceil(RESEND_WAIT_SECONDS - (Date.now() - recent.createdAt.getTime()) / 1000));
    return {
      ok: false,
      status: HTTP_STATUS.TOO_MANY_REQUESTS,
      message: 'We have just sent you a code. Please check your inbox and spam folder.',
      retryAfter,
    };
  }

  await issueCode(OTP_TYPE, email, (otp) =>
    sendCheckoutEmailCode(email, { otp, email, expiresInMinutes: CODE_TTL_MINUTES })
  );
  return { ok: true };
};

const checkCheckoutCode = (email, code) => checkCode(OTP_TYPE, email, code);

const hashToken = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** Create the proof a verified customer sends with their order. Only its hash is stored. */
const createEmailProof = async (email) => {
  const emailToken = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + PROOF_TTL_MINUTES * 60 * 1000);
  await OTP.create({ email, otp: hashToken(emailToken), type: PROOF_TYPE, expiresAt });
  return { emailToken, expiresAt };
};

/** True only for an unexpired proof issued for this exact email. Counts one order against it. */
const useEmailProof = async (email, emailToken) => {
  if (!email || typeof emailToken !== 'string' || !emailToken) return false;
  const proof = await OTP.findOneAndUpdate(
    {
      email,
      type: PROOF_TYPE,
      otp: hashToken(emailToken),
      expiresAt: { $gt: new Date() },
      attempts: { $lt: MAX_ORDERS_PER_PROOF },
    },
    { $inc: { attempts: 1 } }
  );
  return Boolean(proof);
};

module.exports = {
  RESEND_WAIT_SECONDS,
  sendCheckoutCode,
  checkCheckoutCode,
  createEmailProof,
  useEmailProof,
};
