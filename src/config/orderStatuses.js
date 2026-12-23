// The order statuses the code itself relies on. The full list, with its labels and wording, is in the OrderStatus
// collection and is managed under Utilities. A status keeps its name for good, only its label can change:
// "pending" is shown as Awaiting Device, "processing" as Device Received, "counter_offer_pending" as Device Revalued.

const AWAITING_DEVICE = 'pending';
const PENDING_PACK = 'pending_pack';
const PACK_SENT = 'pack_sent';
const REVALUED = 'counter_offer_pending';
const REVALUE_REJECTED = 'revalue_rejected';
const PAYMENT_PENDING = 'payment_pending';
const PAYMENT_FAILED = 'payment_failed';
const COMPLETED = 'completed';
const CANCELLED = 'cancelled';
const TEST = 'test';
const ACTION_REQUIRED = 'customer_action_required';

/** The customer still has the phone. */
const BEFORE_ARRIVAL = [PENDING_PACK, PACK_SENT, AWAITING_DEVICE];

/** Nothing more happens to the order. */
const CLOSED = [COMPLETED, CANCELLED, 'returned', TEST];

/** Where a new order starts: an order that needs a postage pack waits for that first. */
const firstStatus = (postageOption) => (postageOption === 'send_pack' ? PENDING_PACK : AWAITING_DEVICE);

/** What the customer reads instead of the panel's label, in emails and on the tracking page. */
const CUSTOMER_TITLES = {
  pending_pack: 'Your postage pack is being prepared',
  pack_sent: 'Your postage pack is on its way',
  pending: 'Waiting for your phone',
  processing: 'Your phone has arrived',
  device_inspected: 'Your phone has been checked',
  counter_offer_pending: 'You have a new offer',
  return_requested: 'Your phone is being returned',
  returned: 'Your phone has been sent back',
  payment_pending: 'Your payment is being arranged',
  completed: 'Your order is complete',
  cancelled: 'Your order is cancelled',
  test: 'This is a test order',
  payment_failed: 'Your payment didn’t go through',
  revalue_rejected: 'You turned down the new offer',
  on_hold: 'Your order is on hold',
  customer_action_required: 'We need something from you',
  customer_actioned: 'Thanks, that’s everything we need',
};

module.exports = {
  ACTION_REQUIRED,
  AWAITING_DEVICE,
  BEFORE_ARRIVAL,
  CANCELLED,
  CLOSED,
  COMPLETED,
  CUSTOMER_TITLES,
  PACK_SENT,
  PAYMENT_FAILED,
  PAYMENT_PENDING,
  PENDING_PACK,
  REVALUED,
  REVALUE_REJECTED,
  TEST,
  firstStatus,
};
