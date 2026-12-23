// Recycler orders
const { HTTP_STATUS, PAGINATION } = require('../../config/constants');
const { contains } = require('../../utils/search');
const { moveOrder, moveOrders } = require('../../services/orderProgress');

// @desc    Get all orders for recycler
// @route   GET /api/recycler/orders
// @access  Private/Recycler
const getAllOrders = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const mongoose = require('mongoose');

    // Get recycler ID from JWT token
    const recyclerIdString = req.user.id || req.user._id;

    // Convert to ObjectId if it's a valid string
    let recyclerId;
    try {
      recyclerId = mongoose.Types.ObjectId.isValid(recyclerIdString) 
        ? new mongoose.Types.ObjectId(recyclerIdString)
        : recyclerIdString;
    } catch (err) {
      console.error('Error converting recyclerId to ObjectId:', err);
      recyclerId = recyclerIdString;
    }

    const page = parseInt(req.query.page) || PAGINATION.DEFAULT_PAGE;
    const limit = parseInt(req.query.limit) || PAGINATION.DEFAULT_LIMIT;
    const skip = (page - 1) * limit;

    const { status, paymentStatus, search, startDate, endDate } = req.query;

    // Build filter
    const filter = { recyclerId };

    if (status) filter.status = status;
    if (paymentStatus) filter.paymentStatus = paymentStatus;

    if (search) {
      filter.$or = [
        { orderNumber: contains(search) },
        { customerName: contains(search) },
        { customerEmail: contains(search) },
        { deviceName: contains(search) },
      ];
    }

    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) filter.createdAt.$lte = new Date(endDate);
    }

    const CounterOffer = require('../../models/CounterOffer');
    await CounterOffer.expireOld();

    const [orders, total] = await Promise.all([
      Order.find(filter)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .populate('deviceId', 'name brand model image'),
      Order.countDocuments(filter),
    ]);

    // Populate counter offers for each order
    for (let order of orders) {
      const counterOffer = await CounterOffer.findOne({ orderId: order._id })
        .sort({ createdAt: -1, _id: -1 })
        .select('status amendedPrice originalPrice reason createdAt respondedAt');
      
      if (counterOffer) {
        order._doc.counterOffer = counterOffer;
      }
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: orders,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Get All Orders Error:', error);
    console.error('Error stack:', error.stack);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch orders',
      error: error.message,
    });
  }
};

// @desc    Get order by ID
// @route   GET /api/recycler/orders/:id
// @access  Private/Recycler
const getOrderById = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const mongoose = require('mongoose');

    const recyclerId = new mongoose.Types.ObjectId(req.user._id || req.user.id);

    const order = await Order.findOne({ _id: req.params.id, recyclerId })
      .populate('deviceId', 'name brand model specifications image');

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: order,
    });
  } catch (error) {
    console.error('Get Order By ID Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch order',
      error: error.message,
    });
  }
};

// @desc    Update order status
// @route   PATCH /api/recycler/orders/:id/status
// @access  Private/Recycler
const updateOrderStatus = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const { status, notes } = req.body;

    if (!status) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Status is required',
      });
    }

    const order = await Order.findOne({ _id: req.params.id, recyclerId: req.user._id || req.user.id })
      .populate('deviceId', 'name brand model image');

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    const result = await moveOrder(order, status, { by: 'recycler', notes });
    if (!result.ok) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: result.message });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Order status updated successfully',
      data: order,
    });
  } catch (error) {
    console.error('Update Order Status Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to update order status',
      error: error.message,
    });
  }
};

// @desc    Add note to order
// @route   POST /api/recycler/orders/:id/notes
// @access  Private/Recycler
const addOrderNote = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const mongoose = require('mongoose');

    const recyclerId = new mongoose.Types.ObjectId(req.user._id || req.user.id);
    const { note } = req.body;

    if (!note) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Note is required',
      });
    }

    const order = await Order.findOne({ _id: req.params.id, recyclerId });

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    if (!order.notes) order.notes = [];

    order.notes.push({
      text: note,
      createdBy: recyclerId,
      createdAt: new Date(),
    });

    await order.save();

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Note added successfully',
      data: order,
    });
  } catch (error) {
    console.error('Add Order Note Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to add note',
      error: error.message,
    });
  }
};

// @desc    Get orders by status
// @route   GET /api/recycler/orders/status/:status
// @access  Private/Recycler
const getOrdersByStatus = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const mongoose = require('mongoose');

    const recyclerId = new mongoose.Types.ObjectId(req.user._id || req.user.id);
    const { status } = req.params;
    const limit = parseInt(req.query.limit) || 50;

    const orders = await Order.find({ recyclerId, status })
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit)
      .populate('deviceId', 'name brand model')
      .select('orderNumber customerName customerEmail status amount deviceCondition createdAt');

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: orders,
    });
  } catch (error) {
    console.error('Get Orders By Status Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch orders by status',
      error: error.message,
    });
  }
};

// @desc    Get order statistics
// @route   GET /api/recycler/orders/stats/summary
// @access  Private/Recycler
const getOrderStats = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const mongoose = require('mongoose');

    const recyclerId = new mongoose.Types.ObjectId(req.user._id || req.user.id);

    const stats = await Order.aggregate([
      {
        $match: { recyclerId: recyclerId },
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 },
          totalAmount: { $sum: '$amount' },
        },
      },
    ]);

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: stats,
    });
  } catch (error) {
    console.error('Get Order Stats Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch order statistics',
      error: error.message,
    });
  }
};

// @desc    Get available order statuses
// @route   GET /api/recycler/orders/utilities/statuses
// @access  Private/Recycler
const getOrderStatuses = async (req, res) => {
  try {
    const OrderStatus = require('../../models/OrderStatus');

    const statuses = await OrderStatus.find({ isActive: true })
      .select('name label description emailCustomer')
      .sort({ order: 1 });

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: statuses,
    });
  } catch (error) {
    console.error('Get Order Statuses Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch order statuses',
      error: error.message,
    });
  }
};

// @desc    Get available payment statuses
// @route   GET /api/recycler/orders/utilities/payment-statuses
// @access  Private/Recycler
const getPaymentStatuses = async (req, res) => {
  try {
    const PaymentStatus = require('../../models/PaymentStatus');

    const statuses = await PaymentStatus.find({ isActive: true })
      .select('name label description')
      .sort({ order: 1 });

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: statuses,
    });
  } catch (error) {
    console.error('Get Payment Statuses Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch payment statuses',
      error: error.message,
    });
  }
};

// @desc    Bulk update order status for recycler
// @route   POST /api/recycler/orders/bulk-update
// @access  Private/Recycler
const bulkUpdateOrders = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const { orderIds, status } = req.body;

    if (!orderIds || !Array.isArray(orderIds) || orderIds.length === 0) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Order IDs are required',
      });
    }

    if (!status) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Status is required',
      });
    }

    // Only update orders belonging to this recycler
    const orders = await Order.find({ _id: { $in: orderIds }, recyclerId: req.user._id || req.user.id });
    const result = await moveOrders(orders, status, { by: 'recycler' });
    if (!result.ok) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: result.message });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: `${result.moved} orders updated successfully`,
      modifiedCount: result.moved,
    });
  } catch (error) {
    console.error('Bulk Update Orders Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to update orders',
      error: error.message,
    });
  }
};

module.exports = {
  getAllOrders,
  getOrderById,
  updateOrderStatus,
  addOrderNote,
  getOrdersByStatus,
  getOrderStats,
  getOrderStatuses,
  getPaymentStatuses,
  bulkUpdateOrders,
};
