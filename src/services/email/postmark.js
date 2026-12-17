// Postmark, used instead of Brevo once its token is set.
// Env: POSTMARK_SERVER_TOKEN, POSTMARK_FROM_EMAIL (an address Postmark has verified), and optionally
// POSTMARK_FROM_NAME and POSTMARK_MESSAGE_STREAM.
const { APP_CONFIG } = require('../../config/constants');

const API_URL = 'https://api.postmarkapp.com/email';
const REQUEST_TIMEOUT_MS = 15000;

const env = (name) => (process.env[name] || '').trim();
const address = ({ email, name }) => (name ? `"${name.replace(/["\\]/g, '')}" <${email}>` : email);

const isOn = () => Boolean(env('POSTMARK_SERVER_TOKEN'));

/** @returns {Promise<string>} Postmark's id for the message */
const send = async ({ recipients, subject, html, text, replyTo, attachments = [] }) => {
  const from = env('POSTMARK_FROM_EMAIL') || env('FROM_EMAIL_Brevo');
  if (!from) throw new Error('POSTMARK_FROM_EMAIL is not set');
  const reply = Array.isArray(replyTo) ? replyTo[0] : replyTo;

  const response = await fetch(API_URL, {
    method: 'POST',
    headers: {
      'X-Postmark-Server-Token': env('POSTMARK_SERVER_TOKEN'),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      From: address({ email: from, name: env('POSTMARK_FROM_NAME') || env('FROM_NAME_Brevo') || APP_CONFIG.NAME }),
      To: recipients.map(address).join(', '),
      Subject: subject,
      HtmlBody: html,
      TextBody: text,
      ...(reply && { ReplyTo: typeof reply === 'string' ? reply : address(reply) }),
      MessageStream: env('POSTMARK_MESSAGE_STREAM') || 'outbound',
      Attachments: attachments.map(({ filename, content, contentType }) => ({
        Name: filename,
        Content: Buffer.from(content).toString('base64'),
        ContentType: contentType || 'application/octet-stream',
      })),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Postmark ${response.status}: ${body.Message || response.statusText}`);
  return body.MessageID;
};

module.exports = { isOn, send };
