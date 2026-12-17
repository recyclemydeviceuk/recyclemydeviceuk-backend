// Sends every email, through Postmark when POSTMARK_SERVER_TOKEN is set and through Brevo when it is not.
// Env for Brevo: BREVO_API_KEY, FROM_EMAIL_Brevo, FROM_NAME_Brevo
// Env for Postmark: see postmark.js
const logger = require('../../utils/logger');
const postmark = require('./postmark');

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';
const REQUEST_TIMEOUT_MS = 15000;

// Email templates
const templates = {
  adminOTP: require('./templates/adminOTP'),
  checkoutEmailCode: require('./templates/checkoutEmailCode'),
  contactResponse: require('./templates/contactResponse'),
  orderConfirmation: require('./templates/orderConfirmation'),
  orderStatusUpdate: require('./templates/orderStatusUpdate'),
  paymentConfirmation: require('./templates/paymentConfirmation'),
  recyclerApproval: require('./templates/recyclerApproval'),
  recyclerEmailVerification: require('./templates/recyclerEmailVerification'),
  recyclerRejection: require('./templates/recyclerRejection'),
};

if (!postmark.isOn() && (!process.env.BREVO_API_KEY || !process.env.FROM_EMAIL_Brevo)) {
  logger.warn('BREVO_API_KEY or FROM_EMAIL_Brevo is not set - emails will fail to send');
}

const getSender = () => {
  const email = (process.env.FROM_EMAIL_Brevo || '').trim();
  if (!email) {
    throw new Error('FROM_EMAIL_Brevo is not set');
  }
  const name = (process.env.FROM_NAME_Brevo || '').trim();
  return name ? { email, name } : { email };
};

const toRecipients = (to) =>
  (Array.isArray(to) ? to : [to])
    .filter(Boolean)
    .map((recipient) =>
      typeof recipient === 'string' ? { email: recipient.trim() } : recipient
    );

const stripHtml = (html = '') =>
  html
    .replace(/<(style|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|h[1-6]|li|tr)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n\n')
    .trim();

/**
 * Send an email
 * Accepts both naming styles used in the codebase: html/text and htmlBody/textBody.
 * @param {object} options
 * @param {string|Array} options.to - Recipient email(s)
 * @param {string} options.subject - Subject line
 * @param {string} [options.html|options.htmlBody] - HTML body
 * @param {string} [options.text|options.textBody] - Plain-text body
 * @param {string|Array} [options.replyTo] - Reply-to address (first one is used)
 * @param {Array} [options.attachments] - [{ filename, content: Buffer|string, contentType }]
 * @returns {Promise<{success: boolean, messageId: string}>}
 */
const sendEmail = async ({ to, subject, html, htmlBody, text, textBody, replyTo, attachments }) => {
  const htmlContent = html || htmlBody;
  const textContent = text || textBody || (htmlContent ? stripHtml(htmlContent) : undefined);
  const apiKey = (process.env.BREVO_API_KEY || '').trim();

  try {
    const recipients = toRecipients(to);
    if (recipients.length === 0) {
      throw new Error('No recipient provided');
    }

    if (postmark.isOn()) {
      const messageId = await postmark.send({ recipients, subject, html: htmlContent, text: textContent, replyTo, attachments });
      logger.logEmail('sent', to, { subject, messageId });
      return { success: true, messageId };
    }

    if (!apiKey) {
      throw new Error('BREVO_API_KEY is not set');
    }

    const payload = {
      sender: getSender(),
      to: recipients,
      subject,
      ...(htmlContent && { htmlContent }),
      ...(textContent && { textContent }),
    };

    if (replyTo) {
      const replyToEmail = Array.isArray(replyTo) ? replyTo[0] : replyTo;
      payload.replyTo = typeof replyToEmail === 'string' ? { email: replyToEmail } : replyToEmail;
    }

    if (attachments && attachments.length > 0) {
      payload.attachment = attachments.map((file) => ({
        name: file.filename,
        content: Buffer.isBuffer(file.content)
          ? file.content.toString('base64')
          : Buffer.from(file.content).toString('base64'),
      }));
    }

    const response = await fetch(BREVO_API_URL, {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    const body = await response.json().catch(() => ({}));

    if (!response.ok) {
      throw new Error(`Brevo API ${response.status}: ${body.message || body.code || response.statusText}`);
    }

    logger.logEmail('sent', to, {
      subject,
      messageId: body.messageId,
      ...(attachments && attachments.length > 0 && { attachmentsCount: attachments.length }),
    });

    return {
      success: true,
      messageId: body.messageId,
    };
  } catch (error) {
    logger.logError(error, { context: 'sendEmail', to, subject });
    throw new Error(`Failed to send email: ${error.message}`);
  }
};

/**
 * Send templated email
 * @param {string} templateName - Template name
 * @param {string|Array} to - Recipient email(s)
 * @param {object} data - Template data
 * @returns {Promise<object>} - Send result
 */
const sendTemplatedEmail = async (templateName, to, data) => {
  const template = templates[templateName];

  if (!template) {
    throw new Error(`Email template '${templateName}' not found`);
  }

  const { subject, html, text } = template(data);

  return sendEmail({ to, subject, html, text });
};

const sendAdminOTP = async (email, otp) => sendTemplatedEmail('adminOTP', email, { otp, email });

const sendOrderConfirmation = async (email, orderData) =>
  sendTemplatedEmail('orderConfirmation', email, orderData);

const sendOrderStatusUpdate = async (email, orderData) =>
  sendTemplatedEmail('orderStatusUpdate', email, orderData);

const sendPaymentConfirmation = async (email, paymentData) =>
  sendTemplatedEmail('paymentConfirmation', email, paymentData);

const sendContactResponse = async (email, responseData) =>
  sendTemplatedEmail('contactResponse', email, responseData);

const sendRecyclerApproval = async (email, recyclerData) =>
  sendTemplatedEmail('recyclerApproval', email, recyclerData);

const sendRecyclerRejection = async (email, rejectionData) =>
  sendTemplatedEmail('recyclerRejection', email, rejectionData);

const sendRecyclerEmailVerification = async (email, verificationData) =>
  sendTemplatedEmail('recyclerEmailVerification', email, verificationData);

const sendCheckoutEmailCode = async (email, codeData) =>
  sendTemplatedEmail('checkoutEmailCode', email, codeData);

/**
 * Send bulk emails (with rate limiting)
 * @param {Array} emails - Array of email objects
 * @returns {Promise<Array>} - Send results
 */
const sendBulkEmails = async (emails) => {
  const results = [];

  for (const emailData of emails) {
    try {
      const result = await sendEmail(emailData);
      results.push({ success: true, ...result });

      // Rate limiting: wait 100ms between emails
      await new Promise((resolve) => setTimeout(resolve, 100));
    } catch (error) {
      results.push({ success: false, error: error.message, to: emailData.to });
    }
  }

  return results;
};

module.exports = {
  sendEmail,
  sendTemplatedEmail,
  sendAdminOTP,
  sendOrderConfirmation,
  sendOrderStatusUpdate,
  sendPaymentConfirmation,
  sendContactResponse,
  sendRecyclerApproval,
  sendRecyclerRejection,
  sendRecyclerEmailVerification,
  sendCheckoutEmailCode,
  sendBulkEmails,
};
