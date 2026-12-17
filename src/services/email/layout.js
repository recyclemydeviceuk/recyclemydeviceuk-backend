// Shared look for customer and partner emails: white, black text and the logo green.
const { APP_CONFIG } = require('../../config/constants');

const GREEN = '#00bf63';

const escapeHtml = (value = '') =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Text someone typed, with its line breaks kept. */
const multiline = (value) => escapeHtml(value).replace(/\r?\n/g, '<br>');

const siteUrl = (path = '') => `${APP_CONFIG.FRONTEND_URL}${path}`;

const money = (amount) =>
  `£${Number(amount || 0).toLocaleString('en-GB', { minimumFractionDigits: Number.isInteger(Number(amount)) ? 0 : 2, maximumFractionDigits: 2 })}`;

const paragraph = (html) => `<p style="margin: 0 0 16px; color: #40464b; font-size: 15px;">${html}</p>`;

const button = (label, url, { outline = false } = {}) =>
  `<a href="${escapeHtml(url)}" style="display: inline-block; margin: 0 8px 10px 0; padding: 13px 26px; border: 2px solid ${GREEN}; border-radius: 999px; background-color: ${outline ? '#ffffff' : GREEN}; color: ${outline ? '#1a1d1f' : '#ffffff'}; font-size: 15px; font-weight: bold; text-decoration: none;">${escapeHtml(label)}</a>`;

/** rows: [label, value] pairs. Empty values are left out. */
const details = (rows) => `
  <table role="presentation" style="width: 100%; margin: 0 0 24px; border-collapse: collapse; font-size: 15px;">
    ${rows
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(
        ([label, value]) => `<tr>
      <td style="padding: 10px 12px 10px 0; border-bottom: 1px solid #e5e7ea; color: #596066;">${escapeHtml(label)}</td>
      <td style="padding: 10px 0; border-bottom: 1px solid #e5e7ea; color: #1a1d1f; font-weight: bold; text-align: right;">${escapeHtml(value)}</td>
    </tr>`
      )
      .join('\n    ')}
  </table>`;

/** body: HTML made with the helpers above. */
const emailLayout = ({ title, body }) => {
  const header = APP_CONFIG.FRONTEND_URL.includes('localhost')
    ? `<strong style="font-size: 20px; color: #1a1d1f;">${APP_CONFIG.NAME}</strong>` // emails must never load pictures from localhost
    : `<img src="${siteUrl('/logo.png')}" alt="${APP_CONFIG.NAME}" height="56" style="height: 56px; width: auto; border: 0;">`;

  return `<!DOCTYPE html>
<html lang="en-GB">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
</head>
<body style="margin: 0; padding: 24px 16px; background-color: #ffffff; font-family: Arial, sans-serif; color: #1a1d1f; line-height: 1.6;">
  <div style="max-width: 560px; margin: 0 auto; border: 1px solid #e5e7ea; border-radius: 16px; padding: 32px;">
    ${header}
    <h1 style="font-size: 24px; line-height: 1.3; margin: 24px 0 16px;">${escapeHtml(title)}</h1>
    ${body}
    <p style="margin: 28px 0 0; padding-top: 20px; border-top: 1px solid #e5e7ea; font-size: 13px; color: #676e76;">
      Need a hand? Email <a href="mailto:${APP_CONFIG.SUPPORT_EMAIL}" style="color: #007a3f;">${APP_CONFIG.SUPPORT_EMAIL}</a><br>
      ${APP_CONFIG.NAME}
    </p>
  </div>
</body>
</html>`;
};

module.exports = { button, details, emailLayout, escapeHtml, money, multiline, paragraph, siteUrl };
