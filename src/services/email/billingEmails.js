// Emails to recyclers about what they owe. Sending never throws: an email problem must not undo an invoice.
const logger = require('../../utils/logger');
const { sendEmail } = require('./brevoService');
const { button, details, emailLayout, escapeHtml, money, paragraph, siteUrl } = require('./layout');

const monthName = (month) =>
  new Date(`${month}-15T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Europe/London' });
const day = (date) => new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/London' });

const howToPay = ({ payTo = {}, number }) =>
  payTo.accountNumber && payTo.sortCode
    ? details([
        ['Account name', payTo.accountName],
        ['Bank', payTo.bankName],
        ['Sort code', payTo.sortCode],
        ['Account number', payTo.accountNumber],
        ['Payment reference', number],
      ])
    : paragraph('We’ll send you our bank details separately. Please use the invoice number as your payment reference.');

const send = async (message, context) => {
  try {
    await sendEmail(message);
    return true;
  } catch (error) {
    logger.logError(error, { context, subject: message.subject });
    return false;
  }
};

/** When an invoice is issued. */
const sendInvoiceIssued = (invoice, recycler) =>
  send(
    {
      to: recycler.email,
      subject: `Invoice ${invoice.number} for ${monthName(invoice.month)}: ${money(invoice.total)}`,
      html: emailLayout({
        title: `Your invoice for ${monthName(invoice.month)}`,
        body: [
          paragraph(`Hello ${escapeHtml(recycler.companyName)},`),
          paragraph(`Here is what you owe for the orders and phones you received through Recycle My Device in ${monthName(invoice.month)}.`),
          details([
            ['Invoice', invoice.number],
            ...invoice.lines.map((line) => [`${line.description} (${line.quantity} × ${money(line.unitPrice)})`, money(line.amount)]),
            ...(invoice.vat ? [[`VAT at ${invoice.vatRate}%`, money(invoice.vat)]] : []),
            ['Total', money(invoice.total)],
            ['Due by', day(invoice.dueAt)],
          ]),
          `<h2 style="margin: 0 0 12px; font-size: 18px;">How to pay</h2>`,
          howToPay(invoice),
          button('See the invoice', siteUrl(`/recycler/accounts/invoices/${invoice._id}`)),
          paragraph('If a charge looks wrong, open it in your portal and tell us why. We’ll look at it before you pay.'),
        ].join('\n'),
      }),
    },
    'sendInvoiceIssued'
  );

/** When an admin asks for an unpaid invoice to be chased. */
const sendInvoiceReminder = (invoice, recycler, balance) =>
  send(
    {
      to: recycler.email,
      subject: `Reminder: invoice ${invoice.number} has ${money(balance)} to pay`,
      html: emailLayout({
        title: 'A reminder about your invoice',
        body: [
          paragraph(`Hello ${escapeHtml(recycler.companyName)},`),
          paragraph(
            `Invoice <strong>${escapeHtml(invoice.number)}</strong> for ${monthName(invoice.month)} was due on ${day(invoice.dueAt)} and still has <strong>${money(balance)}</strong> to pay.`
          ),
          howToPay(invoice),
          button('See the invoice', siteUrl(`/recycler/accounts/invoices/${invoice._id}`)),
          paragraph('If you’ve paid already, thank you. Press “I’ve paid” on the invoice so we can match it.'),
        ].join('\n'),
      }),
    },
    'sendInvoiceReminder'
  );

module.exports = { sendInvoiceIssued, sendInvoiceReminder };
