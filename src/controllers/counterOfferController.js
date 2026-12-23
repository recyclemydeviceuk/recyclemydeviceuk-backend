// Counter Offer Controller
const CounterOffer = require('../models/CounterOffer');
const Order = require('../models/Order');
const Admin = require('../models/Admin');
const Recycler = require('../models/Recycler');
const { HTTP_STATUS } = require('../config/constants');
const { sendOfferAnswer, sendRevisedOffer } = require('../services/email/orderEmails');
const { moveOrder } = require('../services/orderProgress');
const { PAYMENT_PENDING, REVALUED, REVALUE_REJECTED } = require('../config/orderStatuses');
const { uploadMultipleFiles } = require('../services/storage/s3Service');
const crypto = require('crypto');

// @desc    Create counter offer
// @route   POST /api/counter-offers
// @access  Private/Recycler Only
const createCounterOffer = async (req, res) => {
  try {
    const { orderId, amendedPrice, reason, images } = req.body;

    // Validate required fields
    if (!orderId || !amendedPrice || !reason) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Order ID, amended price, and reason are required',
      });
    }

    // Only recyclers can create counter offers
    if (req.user.role !== 'recycler') {
      return res.status(HTTP_STATUS.FORBIDDEN).json({
        success: false,
        message: 'Only recyclers can create counter offers',
      });
    }

    // Get order details. Recyclers can only change the price of their own orders.
    const order = await Order.findOne({ _id: orderId, recyclerId: req.user._id || req.user.id });
    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    // An offer the customer never answered stops counting once it runs out
    await CounterOffer.expireOld({ orderId });

    // Check if there's already a pending counter offer
    const existingOffer = await CounterOffer.findOne({
      orderId,
      status: 'pending',
    });

    if (existingOffer) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'There is already a pending counter offer for this order',
      });
    }

    // Generate unique token for customer access
    const token = crypto.randomBytes(32).toString('hex');

    // Look up the recycler by email
    const creator = await Recycler.findOne({ email: req.user.email });
    
    if (!creator) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Recycler not found',
      });
    }

    // Create counter offer
    const counterOffer = await CounterOffer.create({
      orderId,
      orderNumber: order.orderNumber,
      originalPrice: order.amount,
      amendedPrice,
      reason,
      images: images || [],
      customerName: order.customerName,
      customerEmail: order.customerEmail,
      customerPhone: order.customerPhone,
      createdBy: creator._id,
      createdByModel: 'Recycler',
      createdByName: req.user.name || req.user.email,
      token,
      status: 'pending',
    });

    await moveOrder(order, REVALUED, { by: 'recycler', silent: true }); // the email below covers it

    sendRevisedOffer(counterOffer, order); // never throws

    res.status(HTTP_STATUS.CREATED).json({
      success: true,
      message: 'Counter offer created successfully',
      data: counterOffer,
    });
  } catch (error) {
    console.error('Create Counter Offer Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to create counter offer',
      error: error.message,
    });
  }
};

// @desc    Get counter offer by token (for customer)
// @route   GET /api/counter-offers/token/:token
// @access  Public
const getCounterOfferByToken = async (req, res) => {
  try {
    const { token } = req.params;

    const counterOffer = await CounterOffer.findOne({ token })
      .populate('orderId', 'orderNumber deviceName deviceCondition storage');

    if (!counterOffer) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Counter offer not found',
      });
    }

    // Check if expired
    if (counterOffer.expiresAt < new Date() && counterOffer.status === 'pending') {
      counterOffer.status = 'expired';
      await counterOffer.save();
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: counterOffer,
    });
  } catch (error) {
    console.error('Get Counter Offer By Token Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch counter offer',
      error: error.message,
    });
  }
};

// @desc    Accept counter offer
// @route   POST /api/counter-offers/:token/accept
// @access  Public
const acceptCounterOffer = async (req, res) => {
  try {
    const { token } = req.params;
    const { customerNotes } = req.body;

    const counterOffer = await CounterOffer.findOne({ token });

    if (!counterOffer) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Counter offer not found',
      });
    }

    if (counterOffer.status !== 'pending') {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: `Counter offer has already been ${counterOffer.status}`,
      });
    }

    // Check if expired
    if (counterOffer.expiresAt < new Date()) {
      counterOffer.status = 'expired';
      await counterOffer.save();
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Counter offer has expired',
      });
    }

    // Update counter offer
    counterOffer.status = 'accepted';
    counterOffer.respondedAt = new Date();
    counterOffer.customerNotes = customerNotes;
    await counterOffer.save();

    // Update the order with the new price. It now waits for the recycler to pay, unless the recycler has already moved it on.
    const order = await Order.findById(counterOffer.orderId);
    if (order) {
      order.amount = counterOffer.amendedPrice;
      await order.save();
      if (order.status === REVALUED) await moveOrder(order, PAYMENT_PENDING, { by: 'customer', silent: true }); // the email below covers it
    }

    sendOfferAnswer(counterOffer, await Recycler.findById(counterOffer.createdBy).select('companyName email')); // never throws

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Counter offer accepted successfully',
      data: counterOffer,
    });
  } catch (error) {
    console.error('Accept Counter Offer Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to accept counter offer',
      error: error.message,
    });
  }
};

// @desc    Decline counter offer
// @route   POST /api/counter-offers/:token/decline
// @access  Public
const declineCounterOffer = async (req, res) => {
  try {
    const { token } = req.params;
    const { customerNotes } = req.body;

    const counterOffer = await CounterOffer.findOne({ token });

    if (!counterOffer) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Counter offer not found',
      });
    }

    if (counterOffer.status !== 'pending') {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: `Counter offer has already been ${counterOffer.status}`,
      });
    }

    // Update counter offer
    counterOffer.status = 'declined';
    counterOffer.respondedAt = new Date();
    counterOffer.customerNotes = customerNotes;
    await counterOffer.save();

    const order = await Order.findById(counterOffer.orderId);
    if (order?.status === REVALUED) await moveOrder(order, REVALUE_REJECTED, { by: 'customer', silent: true }); // the email below covers it

    sendOfferAnswer(counterOffer, await Recycler.findById(counterOffer.createdBy).select('companyName email')); // never throws

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Counter offer declined successfully',
      data: counterOffer,
    });
  } catch (error) {
    console.error('Decline Counter Offer Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to decline counter offer',
      error: error.message,
    });
  }
};

// @desc    Get counter offers for an order
// @route   GET /api/counter-offers/order/:orderId
// @access  Private/Admin or Recycler
const getCounterOffersByOrder = async (req, res) => {
  try {
    const { orderId } = req.params;

    if (req.user.role === 'recycler' && !(await Order.exists({ _id: orderId, recyclerId: req.user._id || req.user.id }))) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({ success: false, message: 'Order not found' });
    }

    await CounterOffer.expireOld({ orderId });
    // The token lets its holder answer the offer, so only the customer's email has it
    const counterOffers = await CounterOffer.find({ orderId }).sort({ createdAt: -1, _id: -1 }).select('-token');

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: counterOffers,
    });
  } catch (error) {
    console.error('Get Counter Offers By Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch counter offers',
      error: error.message,
    });
  }
};

// @desc    Upload counter offer images
// @route   POST /api/counter-offers/upload-images
// @access  Private/Admin or Recycler
const uploadImages = async (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'No images provided',
      });
    }

    // Upload images to S3
    const result = await uploadMultipleFiles(req.files, 'counter-offers');

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Images uploaded successfully',
      data: result.files.map(file => ({
        url: file.url,
        publicId: file.key, // Map 'key' to 'publicId' for model compatibility
      })),
    });
  } catch (error) {
    console.error('Upload Images Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to upload images',
      error: error.message,
    });
  }
};

module.exports = {
  createCounterOffer,
  getCounterOfferByToken,
  acceptCounterOffer,
  declineCounterOffer,
  getCounterOffersByOrder,
  uploadImages,
};
