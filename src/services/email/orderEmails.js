// Every email about an order. Sending never throws: an email problem must not undo an order change.
const logger = require('../../utils/logger');
const { titleCase } = require('../../utils/titleCase');
const { sendEmail } = require('./brevoService');
const { button, details, emailLayout, escapeHtml, money, multiline, paragraph, siteUrl } = require('./layout');

const trackUrl = (order, answer) =>
  siteUrl(`/track-order?order=${encodeURIComponent(order.orderNumber)}${answer ? `&sent=${answer}` : ''}`);

const reviewUrl = (order) => siteUrl(`/review?order=${encodeURIComponent(order.orderNumber)}`);

const phoneRows = (order) => [
  ['Order number', order.orderNumber],
  ['Phone', order.deviceName],
  ['Storage', order.storage],
  ['Network', order.network === 'Unlocked' ? '' : order.network],
  ['Condition', titleCase(order.deviceCondition)],
];

const send = async (message, context) => {
  try {
    await sendEmail(message);
    return true;
  } catch (error) {
    logger.logError(error, { context, subject: message.subject });
    return false;
  }
};

/** To the customer, straight after checkout. */
const sendOrderPlaced = (order, invoicePdf) => {
  const ownPack = order.postageOption !== 'send_pack';
  return send(
    {
      to: order.customerEmail,
      subject: `Your order ${order.orderNumber} is in`,
      html: emailLayout({
        title: 'Thanks, your order is in',
        body: [
          paragraph(`Hello ${escapeHtml(order.customerName)},`),
          paragraph(`<strong>${escapeHtml(order.recyclerName || 'Your chosen recycler')}</strong> is expecting your phone.`),
          details([
            ...phoneRows(order),
            ['Postage', ownPack ? 'Print a free label' : 'Free postage pack sent to you'],
            ['You get', money(order.amount)],
          ]),
          `<h2 style="margin: 0 0 12px; font-size: 18px;">What to do now</h2>
          <ol style="margin: 0 0 24px; padding-left: 20px; color: #40464b; font-size: 15px;">
            <li style="margin-bottom: 8px;">Back up your phone, sign out of iCloud, Google or Samsung, then reset it.</li>
            <li style="margin-bottom: 8px;">${ownPack ? 'Pack it safely and send it with the free label.' : 'Put it in the postage pack when it arrives, then post it.'}</li>
            <li>The recycler checks it, then pays you.</li>
          </ol>`,
          `<h2 style="margin: 0 0 12px; font-size: 18px;">Have you sent your phone?</h2>`,
          `<div>${button('Yes, I’ve sent it', trackUrl(order, 'yes'))}${button('Not yet', trackUrl(order, 'no'), { outline: true })}</div>`,
          paragraph(`You can follow your order any time at <a href="${escapeHtml(trackUrl(order))}" style="color: #007a3f;">${escapeHtml(siteUrl('/track-order').replace(/^https?:\/\/(www\.)?/, ''))}</a> with order number <strong>${escapeHtml(order.orderNumber)}</strong>.`),
        ].join('\n'),
      }),
      ...(invoicePdf && {
        attachments: [{ filename: `Order-${order.orderNumber}.pdf`, content: invoicePdf, contentType: 'application/pdf' }],
      }),
    },
    'sendOrderPlaced'
  );
};

/** To the recycler the customer chose. */
const sendNewOrderToRecycler = (order, recycler) =>
  send(
    {
      to: recycler.email,
      subject: `New order ${order.orderNumber}: ${order.deviceName}`,
      html: emailLayout({
        title: 'You have a new order',
        body: [
          paragraph(`Hello ${escapeHtml(recycler.companyName)},`),
          paragraph('A customer chose your offer.'),
          details([
            ...phoneRows(order),
            ['Postage', order.postageOption === 'send_pack' ? 'Customer wants a postage pack' : 'Customer prints a label'],
            ['Your offer', money(order.amount)],
            ['Customer', order.customerName],
          ]),
          button('Open the order', siteUrl('/recycler/orders')),
        ].join('\n'),
      }),
    },
    'sendNewOrderToRecycler'
  );

// Words used when the panel has none of its own for a status
const STANDARD_MESSAGES = {
  processing: 'Your phone has arrived and is being checked.',
  completed: 'Your phone has been checked and accepted, and your payment has been sent.',
  cancelled: 'Your order has been cancelled.',
};

/** To the customer, when the order moves to a new stage. `status` is the OrderStatus record. */
const sendStatusUpdate = (order, status, { notes } = {}) => {
  const done = status.name === 'completed';
  return send(
    {
      to: order.customerEmail,
      subject: `Order ${order.orderNumber}: ${status.label}`,
      html: emailLayout({
        title: done ? 'Your order is complete' : `Your order is now: ${status.label}`,
        body: [
          paragraph(`Hello ${escapeHtml(order.customerName)},`),
          paragraph(multiline(status.emailMessage || STANDARD_MESSAGES[status.name] || status.description || `Your order is now: ${status.label}.`)),
          status.nextSteps ? paragraph(multiline(status.nextSteps)) : '',
          notes ? paragraph(`<strong>Note from the recycler:</strong> ${multiline(notes)}`) : '',
          details([...phoneRows(order), ['Recycler', order.recyclerName], [done ? 'Paid' : 'Price', money(order.amount)]]),
          done ? paragraph('How did it go? Reviews come only from people who sold a phone here, and we check each one before it goes on the site.') : '',
          done ? button('Leave a review', reviewUrl(order)) : '',
          button('Track your order', trackUrl(order), { outline: done }),
        ].join('\n'),
      }),
    },
    'sendStatusUpdate'
  );
};

/** To the recycler, when the customer says the phone is in the post. */
const sendPhonePosted = (order, recycler) =>
  send(
    {
      to: recycler.email,
      subject: `Order ${order.orderNumber}: the customer has sent the phone`,
      html: emailLayout({
        title: 'A phone is on its way to you',
        body: [
          paragraph(`Hello ${escapeHtml(recycler.companyName)},`),
          paragraph(`${escapeHtml(order.customerName)} says they have sent their phone.`),
          details([...phoneRows(order), ['Tracking number', order.trackingNumber], ['Your offer', money(order.amount)]]),
          paragraph('When it arrives, move the order to the next stage so the customer knows you have it.'),
          button('Open the order', siteUrl('/recycler/orders')),
        ].join('\n'),
      }),
    },
    'sendPhonePosted'
  );

/** To the customer, when the recycler checks the phone and changes the price. */
const sendRevisedOffer = (offer, order) =>
  send(
    {
      to: offer.customerEmail,
      subject: `Order ${offer.orderNumber}: a new offer for your phone`,
      html: emailLayout({
        title: 'You have a new offer',
        body: [
          paragraph(`Hello ${escapeHtml(offer.customerName)},`),
          paragraph(`${escapeHtml(order.recyclerName || 'The recycler')} has checked your phone and would like to change the price.`),
          details([...phoneRows(order), ['First offer', money(offer.originalPrice)], ['New offer', money(offer.amendedPrice)]]),
          paragraph(`<strong>Why it changed:</strong> ${multiline(offer.reason)}`),
          offer.images
            .map(({ url }) => `<img src="${escapeHtml(url)}" alt="Your phone" width="150" style="width: 150px; margin: 0 8px 8px 0; border-radius: 12px;">`)
            .join(''),
          paragraph('You have 7 days to accept or decline. Nothing happens until you choose.'),
          button('See the offer', siteUrl(`/counter-offer/${offer.token}`)),
        ].join('\n'),
      }),
    },
    'sendRevisedOffer'
  );

/** To both sides, once the customer has answered a revised offer. */
const sendOfferAnswer = (offer, recycler) => {
  const accepted = offer.status === 'accepted';
  const rows = [['Order number', offer.orderNumber], ['First offer', money(offer.originalPrice)], ['New offer', money(offer.amendedPrice)]];
  const note = offer.customerNotes ? paragraph(`<strong>Their note:</strong> ${multiline(offer.customerNotes)}`) : '';
  const toCustomer = send(
    {
      to: offer.customerEmail,
      subject: `Order ${offer.orderNumber}: you ${offer.status} the new offer`,
      html: emailLayout({
        title: accepted ? 'You accepted the new offer' : 'You declined the new offer',
        body: [
          paragraph(`Hello ${escapeHtml(offer.customerName)},`),
          paragraph(accepted ? 'The recycler will now finish your order and pay you the new price.' : 'We’ve told the recycler. They’ll be in touch about your phone.'),
          details(rows),
          button('Track your order', trackUrl(offer)),
        ].join('\n'),
      }),
    },
    'sendOfferAnswer customer'
  );
  if (!recycler?.email) return toCustomer;

  const toRecycler = send(
    {
      to: recycler.email,
      subject: `Order ${offer.orderNumber}: new offer ${offer.status}`,
      html: emailLayout({
        title: `The customer ${offer.status} your new offer`,
        body: [
          paragraph(`Hello ${escapeHtml(recycler.companyName)},`),
          details([...rows, ['Customer', offer.customerName]]),
          note,
          paragraph(accepted ? 'You can now finish the order at the new price.' : 'Please agree the next step with the customer, then update the order.'),
          button('Open the order', siteUrl('/recycler/orders')),
        ].join('\n'),
      }),
    },
    'sendOfferAnswer recycler'
  );
  return Promise.all([toCustomer, toRecycler]);
};

module.exports = { sendNewOrderToRecycler, sendOfferAnswer, sendOrderPlaced, sendPhonePosted, sendRevisedOffer, sendStatusUpdate };
