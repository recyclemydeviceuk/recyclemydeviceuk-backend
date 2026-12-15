// Checkout email verification code template (white and logo green)
const { APP_CONFIG } = require('../../../config/constants');

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

module.exports = ({ otp, email, expiresInMinutes = 10 }) => {
  // Only use the hosted logo when FRONTEND_URL is configured, so emails never point at localhost.
  const header = process.env.FRONTEND_URL
    ? `<img src="${process.env.FRONTEND_URL.replace(/\/+$/, '')}/logo.png" alt="${APP_CONFIG.NAME}" height="56" style="height: 56px; width: auto; border: 0;">`
    : `<strong style="font-size: 20px; color: #1a1d1f;">${APP_CONFIG.NAME}</strong>`;

  const subject = `${otp} is your ${APP_CONFIG.NAME} code`;

  const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Your verification code</title>
</head>
<body style="margin: 0; padding: 24px 16px; background-color: #ffffff; font-family: Arial, sans-serif; color: #1a1d1f; line-height: 1.6;">
  <div style="max-width: 520px; margin: 0 auto; border: 1px solid #e5e7ea; border-radius: 16px; padding: 32px;">
    ${header}
    <h1 style="font-size: 24px; line-height: 1.3; margin: 24px 0 8px;">Confirm your email</h1>
    <p style="margin: 0; color: #596066;">Enter this code at checkout to carry on selling your phone.</p>
    <p style="margin: 24px 0; padding: 18px 0; border: 2px solid #00bf63; border-radius: 12px; text-align: center; font-size: 36px; font-weight: bold; letter-spacing: 10px;">${otp}</p>
    <p style="margin: 0; color: #596066;">It works for ${expiresInMinutes} minutes. Please don’t share it with anyone.</p>
    <p style="margin: 24px 0 0; padding-top: 20px; border-top: 1px solid #e5e7ea; font-size: 13px; color: #676e76;">
      Sent to ${escapeHtml(email)}. If you didn’t ask for this code, you can ignore this email. No order has been placed.
    </p>
  </div>
</body>
</html>
  `;

  const text = `
Confirm your email

Your ${APP_CONFIG.NAME} code is: ${otp}

Enter it at checkout to carry on selling your phone. It works for ${expiresInMinutes} minutes. Please don't share it with anyone.

If you didn't ask for this code, you can ignore this email. No order has been placed.
  `;

  return { subject, html, text };
};
