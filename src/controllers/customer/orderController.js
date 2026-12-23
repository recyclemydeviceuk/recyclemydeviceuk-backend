// Guest order placement (no authentication required)
// Customers fill checkout form and place orders anonymously
const { HTTP_STATUS } = require('../../config/constants');
const { emailLayout, escapeHtml, paragraph } = require('../../services/email/layout');
const { sendEmail } = require('../../services/email/brevoService');
const { sendNewOrderToRecycler, sendOrderPlaced, sendPhonePosted } = require('../../services/email/orderEmails');
const { generateOrderNumber } = require('../../utils/generateOTP');
const { titleCase } = require('../../utils/titleCase');
const { generateInvoicePDF } = require('../../utils/pdfGenerator');
const { normalizeEmail } = require('../../services/emailCodes');
const { useEmailProof } = require('../../services/customerEmailVerification');
const RecyclerTerms = require('../../models/RecyclerTerms');
const { conditionKey } = require('../../config/conditions');
const { publicOffer } = require('../../config/offer');
const { conditionMeanings } = require('../../services/conditionService');
const { BEFORE_ARRIVAL, CUSTOMER_TITLES, PACK_SENT, firstStatus } = require('../../config/orderStatuses');

// @desc    Create order (guest/anonymous)
// @route   POST /api/customer/orders
// @access  Public
const createOrder = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const Device = require('../../models/Device');
    const Recycler = require('../../models/Recycler');

    const {
      deviceId,
      recyclerId,
      deviceCondition,
      storage,
      postageOption,
      amount,
      customerName,
      customerPhone,
      address,
      city,
      postcode,
      emailToken,
    } = req.body;
    const customerEmail = normalizeEmail(req.body.customerEmail);

    // Validation
    if (!deviceId || !recyclerId || !deviceCondition || !amount) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Device, recycler, condition, and amount are required',
      });
    }

    if (!customerName || !customerEmail || !customerPhone) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Customer contact information is required',
      });
    }

    // Verify device exists
    const device = await Device.findById(deviceId);
    if (!device) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Device not found',
      });
    }

    // A page left open since the choices changed can still send one we no longer have
    const { conditionOptions = [] } = device;
    if (conditionOptions.length && !conditionOptions.some((name) => conditionKey(name) === conditionKey(deviceCondition))) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Our phone conditions have changed. Please go back to your phone’s page, choose its condition again and check the price.',
      });
    }

    // Verify recycler exists and is approved
    const recycler = await Recycler.findById(recyclerId);
    if (!recycler || recycler.status !== 'approved' || recycler.isActive === false) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Invalid recycler selected',
      });
    }

    // The recycler may only send labels, or only packs
    const offer = publicOffer(recycler.offer);
    const postage = postageOption === 'send_pack' ? 'send_pack' : 'print_label';
    if ((postage === 'send_pack' && !offer.postagePack) || (postage === 'print_label' && !offer.postageLabel)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: postage === 'send_pack'
          ? `${recycler.companyName} doesn’t send postage packs. Please choose the free label instead.`
          : `${recycler.companyName} only sends postage packs. Please choose a postage pack instead.`,
      });
    }

    // Only customers who proved their email with a code can place an order
    if (!(await useEmailProof(customerEmail, emailToken))) {
      return res.status(HTTP_STATUS.FORBIDDEN).json({
        success: false,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email address before placing your order. If you don’t see the option, refresh the page.',
      });
    }

    // Generate unique 6-digit alphanumeric order number
    let orderNumber;
    let isUnique = false;
    
    // Keep generating until we get a unique order number
    while (!isUnique) {
      orderNumber = generateOrderNumber();
      const existingOrder = await Order.findOne({ orderNumber });
      if (!existingOrder) {
        isUnique = true;
      }
    }

    // Create order
    const status = firstStatus(postage);
    const order = await Order.create({
      orderNumber,
      deviceId,
      recyclerId,
      deviceName: device.name, // Store device name for search
      recyclerName: recycler.companyName, // Store recycler name for search
      deviceCondition,
      storage,
      postageOption: postage,
      amount,
      ...(req.body.acceptedTerms === true && {
        termsAccepted: { version: (await RecyclerTerms.latest(recycler._id))?.version || 0, at: new Date() },
      }),
      offerTerms: {
        payPeriod: offer.payPeriod,
        priceHeldDays: offer.priceHeldDays,
        returnFee: offer.returnFee,
        conditionMeaning: offer.conditions?.[conditionKey(deviceCondition)] || (await conditionMeanings())[conditionKey(deviceCondition)],
      },
      customerName,
      customerEmail,
      customerPhone,
      address,
      city,
      postcode,
      status,
      paymentStatus: 'pending',
      statusHistory: [{ status, at: new Date(), by: 'customer' }],
    });

    // Generate PDF invoice
    let pdfBuffer;
    try {
      pdfBuffer = await generateInvoicePDF({
        orderNumber,
        customerName,
        customerEmail,
        customerPhone,
        address,
        city,
        postcode,
        deviceName: device.name,
        deviceCondition,
        storage,
        postageOption: postage,
        amount,
        status,
        paymentStatus: 'pending',
        createdAt: order.createdAt,
      });
      console.log('PDF invoice generated successfully');
    } catch (pdfError) {
      console.error('PDF generation failed:', pdfError);
      // Continue without PDF if generation fails
    }

    // Not awaited, so the customer isn't kept waiting. Each one logs its own problem and never throws.
    sendOrderPlaced(order, pdfBuffer);
    sendNewOrderToRecycler(order, recycler);

    res.status(HTTP_STATUS.CREATED).json({
      success: true,
      message: 'Order placed successfully',
      data: {
        orderNumber: order.orderNumber,
        orderId: order._id,
        amount: order.amount,
        status: order.status,
      },
    });
  } catch (error) {
    console.error('Create Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to create order',
      error: error.message,
    });
  }
};

const ORDER_NUMBER = /^[A-Z0-9]{6}$/;
const cleanOrderNumber = (value) => String(value || '').trim().replace(/^#/, '').toUpperCase();

/**
 * What anyone holding the order number may see. An order number is not proof of who is asking, so this never
 * includes the customer's name, address, email or phone number.
 */
const trackingView = async (order) => {
  const OrderStatus = require('../../models/OrderStatus');
  const status = await OrderStatus.findOne({ name: order.status });

  return {
    orderNumber: order.orderNumber,
    device: { name: order.deviceId?.name || order.deviceName, image: order.deviceId?.image || '' },
    storage: order.storage,
    condition: titleCase(order.deviceCondition),
    amount: order.amount,
    postageOption: order.postageOption,
    recycler: {
      id: order.recyclerId?._id ? String(order.recyclerId._id) : '',
      name: order.recyclerId?.companyName || order.recyclerName,
      logo: order.recyclerId?.logo || '',
    },
    offerTerms: order.offerTerms?.payPeriod || order.offerTerms?.priceHeldDays || order.offerTerms?.conditionMeaning ? order.offerTerms : null,
    termsVersion: order.termsAccepted?.version ?? null,
    status: {
      name: order.status,
      label: status?.label || order.status,
      title: CUSTOMER_TITLES[order.status] || status?.label || order.status,
      description: status?.description || '',
      nextSteps: status?.nextSteps || '',
    },
    sent: order.customerSent?.answer ? { answer: order.customerSent.answer, at: order.customerSent.answeredAt } : null,
    trackingNumber: order.trackingNumber || '',
    canAnswer: BEFORE_ARRIVAL.includes(order.status),
    placedAt: order.createdAt,
    packSentAt: order.statusHistory?.find(({ status: name }) => name === PACK_SENT)?.at || null,
    receivedAt: order.receivedAt || null,
    completedAt: order.completedAt || null,
  };
};

const findForTracking = (value) => {
  const Order = require('../../models/Order');
  const orderNumber = cleanOrderNumber(value);
  if (!ORDER_NUMBER.test(orderNumber)) return null;
  return Order.findOne({ orderNumber }).populate('deviceId', 'name image').populate('recyclerId', 'companyName logo email');
};

const ORDER_NOT_FOUND = {
  success: false,
  message: 'We can’t find that order number. It has 6 letters and numbers, and it’s in your order email.',
};

// @desc    Track order by order number
// @route   GET /api/customer/orders/track/:orderNumber
// @access  Public
const trackOrder = async (req, res) => {
  try {
    const order = await findForTracking(req.params.orderNumber);
    if (!order) return res.status(HTTP_STATUS.NOT_FOUND).json(ORDER_NOT_FOUND);

    res.status(HTTP_STATUS.OK).json({ success: true, data: await trackingView(order) });
  } catch (error) {
    console.error('Track Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to track order',
    });
  }
};

// @desc    Customer says whether they have sent their phone
// @route   POST /api/customer/orders/track/:orderNumber/sent
// @access  Public
const answerSent = async (req, res) => {
  try {
    const { answer } = req.body;
    const trackingNumber = String(req.body.trackingNumber || '').trim().toUpperCase();

    if (!['yes', 'no'].includes(answer)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: 'Please choose yes or no' });
    }
    if (trackingNumber && !/^[A-Z0-9 -]{6,40}$/.test(trackingNumber)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'That tracking number doesn’t look right. It’s on your postage receipt.',
      });
    }

    const order = await findForTracking(req.params.orderNumber);
    if (!order) return res.status(HTTP_STATUS.NOT_FOUND).json(ORDER_NOT_FOUND);
    if (!BEFORE_ARRIVAL.includes(order.status)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'This order has already moved on, so you don’t need to tell us.',
      });
    }

    const firstYes = answer === 'yes' && order.customerSent?.answer !== 'yes';
    order.customerSent = { answer, answeredAt: new Date() };
    if (answer === 'no') order.trackingNumber = undefined;
    else if (trackingNumber) order.trackingNumber = trackingNumber;
    await order.save();

    if (firstYes && order.recyclerId?.email) sendPhonePosted(order, order.recyclerId); // never throws

    res.status(HTTP_STATUS.OK).json({ success: true, data: await trackingView(order) });
  } catch (error) {
    console.error('Answer Sent Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'We couldn’t save your answer. Please try again.',
    });
  }
};

// @desc    Get order by ID and email (for verification)
// @route   POST /api/customer/orders/verify
// @access  Public
const verifyOrder = async (req, res) => {
  try {
    const Order = require('../../models/Order');

    const { orderNumber, email } = req.body;

    if (!orderNumber || !email) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Order number and email are required',
      });
    }

    const order = await Order.findOne({ 
      orderNumber, 
      customerEmail: email 
    })
      .populate('deviceId', 'name brand model image')
      .populate('recyclerId', 'name companyName');

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found or email does not match',
      });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: order,
    });
  } catch (error) {
    console.error('Verify Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to verify order',
      error: error.message,
    });
  }
};

// @desc    Get price quote for device
// @route   POST /api/customer/orders/quote
// @access  Public
const getPriceQuote = async (req, res) => {
  try {
    const Device = require('../../models/Device');
    const { deviceId, condition, storage } = req.body;

    if (!deviceId || !condition) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Device ID and condition are required',
      });
    }

    const device = await Device.findById(deviceId);

    if (!device) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Device not found',
      });
    }

    // Calculate price based on condition (simplified logic)
    let priceMultiplier = 1;
    switch (condition.toLowerCase()) {
      case 'new':
        priceMultiplier = 1;
        break;
      case 'working':
        priceMultiplier = 0.85;
        break;
      case 'broken':
        priceMultiplier = 0.5;
        break;
      default:
        priceMultiplier = 0.8;
    }

    const estimatedPrice = (device.basePrice * priceMultiplier).toFixed(2);

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: {
        deviceId: device._id,
        deviceName: device.name,
        condition,
        storage,
        estimatedPrice: parseFloat(estimatedPrice),
        basePrice: device.basePrice,
      },
    });
  } catch (error) {
    console.error('Get Price Quote Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to get price quote',
      error: error.message,
    });
  }
};

// @desc    Cancel order
// @route   POST /api/customer/orders/:orderNumber/cancel
// @access  Public
const cancelOrder = async (req, res) => {
  try {
    const Order = require('../../models/Order');

    const { orderNumber } = req.params;
    const { email, reason } = req.body;

    if (!email) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Email is required for verification',
      });
    }

    const order = await Order.findOne({ 
      orderNumber, 
      customerEmail: email 
    });

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found or email does not match',
      });
    }

    // Only allow cancellation while the customer still has the phone
    if (!BEFORE_ARRIVAL.includes(order.status)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Order cannot be cancelled at this stage',
      });
    }

    order.status = 'cancelled';
    order.statusHistory.push({ status: 'cancelled', at: new Date(), by: 'customer' });
    order.cancellationReason = reason || 'Customer requested cancellation';
    await order.save();

    // Send cancellation email
    try {
      await sendEmail({
        to: order.customerEmail,
        subject: `Order ${orderNumber} is cancelled`,
        html: emailLayout({
          title: 'Your order is cancelled',
          body:
            paragraph(`Hello ${escapeHtml(order.customerName)},`) +
            paragraph(`We’ve cancelled order <strong>${escapeHtml(orderNumber)}</strong>, as you asked.`),
        }),
      });
    } catch (emailError) {
      console.error('Email sending failed:', emailError);
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Order cancelled successfully',
    });
  } catch (error) {
    console.error('Cancel Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to cancel order',
      error: error.message,
    });
  }
};

module.exports = {
  createOrder,
  trackOrder,
  answerSent,
  verifyOrder,
  getPriceQuote,
  cancelOrder,
};
