// Recycler signup email verification code template
const { APP_CONFIG } = require('../../../config/constants');

const escapeHtml = (value = '') =>
  String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

module.exports = (data) => {
  const { otp, email, name, expiresInMinutes = 10 } = data;
  const greeting = name ? `Hello ${escapeHtml(name)},` : 'Hello,';
  // Only link to the site when FRONTEND_URL is configured, so emails never point at localhost.
  const verifyUrl = process.env.FRONTEND_URL
    ? `${process.env.FRONTEND_URL.replace(/\/+$/, '')}/recycler/verify-email?email=${encodeURIComponent(email)}`
    : null;

  const subject = `Verify your email - ${APP_CONFIG.NAME}`;

  const html = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Verify your email</title>
</head>
<body style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 20px;">
  <div style="background-color: #f8f9fa; border-radius: 10px; padding: 30px; margin-bottom: 20px;">
    <h1 style="color: #1b981b; margin-top: 0;">Verify your email address</h1>

    <p>${greeting}</p>

    <p>Thanks for applying to become a recycler partner with ${APP_CONFIG.NAME}. Enter this 6-digit code to verify your email address:</p>

    <div style="background-color: #fff; border: 2px solid #1b981b; border-radius: 8px; padding: 20px; text-align: center; margin: 30px 0;">
      <h2 style="color: #1b981b; font-size: 36px; letter-spacing: 10px; margin: 0;">${otp}</h2>
    </div>

    <p><strong>This code expires in ${expiresInMinutes} minutes.</strong></p>
    ${verifyUrl ? `<p>You can enter it on the <a href="${verifyUrl}" style="color: #1b981b;">verification page</a>.</p>` : ''}

    <p>You need to verify your email before you can log in to the recycler portal. If you didn't apply, you can ignore this email.</p>

    <hr style="border: none; border-top: 1px solid #ddd; margin: 30px 0;">

    <p style="font-size: 12px; color: #666;">
      This email was sent to ${escapeHtml(email)}<br>
      For security reasons, do not share this code with anyone.
    </p>
  </div>

  <div style="text-align: center; color: #666; font-size: 12px;">
    <p>&copy; ${new Date().getFullYear()} ${APP_CONFIG.NAME}. All rights reserved.</p>
    <p>${APP_CONFIG.SUPPORT_EMAIL}</p>
  </div>
</body>
</html>
  `;

  const text = `
Verify your email address

${name ? `Hello ${name},` : 'Hello,'}

Your ${APP_CONFIG.NAME} verification code is: ${otp}

This code expires in ${expiresInMinutes} minutes.
${verifyUrl ? `Enter it at: ${verifyUrl}\n` : ''}
You need to verify your email before you can log in to the recycler portal. If you didn't apply, you can ignore this email.

${APP_CONFIG.NAME}
${APP_CONFIG.SUPPORT_EMAIL}
  `;

  return { subject, html, text };
};
