// Orders management
const { HTTP_STATUS, PAGINATION } = require('../../config/constants');
const { BEFORE_ARRIVAL } = require('../../config/orderStatuses');
const { contains } = require('../../utils/search');
const { sendNewOrderToRecycler } = require('../../services/email/orderEmails');
const { moveOrder, moveOrders } = require('../../services/orderProgress');

// @desc    Get all orders
// @route   GET /api/admin/orders
// @access  Private/Admin
const getAllOrders = async (req, res) => {
  try {
    const Order = require('../../models/Order');

    const page = parseInt(req.query.page) || PAGINATION.DEFAULT_PAGE;
    const limit = parseInt(req.query.limit) || PAGINATION.DEFAULT_LIMIT;
    const skip = (page - 1) * limit;

    const { status, paymentStatus, search, startDate, endDate } = req.query;

    // Build filter
    const filter = {};
    if (status) filter.status = status;
    if (paymentStatus) filter.paymentStatus = paymentStatus;
    
    // Handle search across orderNumber, customer name/email
    if (search) {
      filter.$or = [
        { orderNumber: contains(search) },
        { customerName: contains(search) },
        { customerEmail: contains(search) },
        { deviceName: contains(search) },
        { recyclerName: contains(search) },
      ];
    }
    
    if (startDate && endDate) {
      filter.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(endDate),
      };
    }

    const CounterOffer = require('../../models/CounterOffer');
    await CounterOffer.expireOld();

    const orders = await Order.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .populate('recyclerId', 'companyName email')
      .populate('deviceId', 'name');

    // Populate counter offers for each order
    for (let order of orders) {
      const counterOffer = await CounterOffer.findOne({ orderId: order._id })
        .sort({ createdAt: -1, _id: -1 })
        .select('status amendedPrice originalPrice createdAt respondedAt');
      
      if (counterOffer) {
        order._doc.counterOffer = counterOffer;
      }
    }

    const total = await Order.countDocuments(filter);

    // Calculate total revenue from completed & paid orders (all, not just current page)
    const revenueFilter = { $and: [filter, { status: 'completed', paymentStatus: 'paid' }] };
    const revenueResult = await Order.aggregate([
      { $match: revenueFilter },
      { $group: { _id: null, total: { $sum: '$amount' } } }
    ]);
    const totalRevenue = Math.floor(revenueResult[0]?.total || 0);

    // Orders whose phone hasn't arrived yet
    const pendingFilter = { $and: [filter, { status: { $in: BEFORE_ARRIVAL } }] };
    const pendingCount = await Order.countDocuments(pendingFilter);

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: orders,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
      stats: {
        totalRevenue: Math.floor(totalRevenue),
        pendingOrders: pendingCount,
        totalOrders: total,
      },
    });
  } catch (error) {
    console.error('Get All Orders Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch orders',
      error: error.message,
    });
  }
};

// @desc    Get order by ID
// @route   GET /api/admin/orders/:id
// @access  Private/Admin
const getOrderById = async (req, res) => {
  try {
    const Order = require('../../models/Order');

    const order = await Order.findById(req.params.id)
      .populate('recyclerId', 'companyName email phone logo')
      .populate('deviceId', 'name');

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    const CounterOffer = require('../../models/CounterOffer');
    const counterOffer = await CounterOffer.findOne({ orderId: order._id })
      .sort({ createdAt: -1, _id: -1 })
      .select('status amendedPrice originalPrice reason createdAt respondedAt customerNotes');

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: { ...order.toObject(), counterOffer },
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
// @route   PUT /api/admin/orders/:id/status
// @access  Private/Admin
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

    const order = await Order.findById(req.params.id)
      .populate('recyclerId', 'companyName email phone logo')
      .populate('deviceId', 'name');

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    const result = await moveOrder(order, status, { by: 'admin', notes });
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

const EDITABLE = [
  'customerName', 'customerEmail', 'customerPhone', 'address', 'city', 'postcode',
  'deviceCondition', 'storage', 'postageOption', 'amount', 'trackingNumber',
];

// @desc    Correct an order's details
// @route   PUT /api/admin/orders/:id
// @access  Private/Admin
const updateOrder = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const Device = require('../../models/Device');
    const Recycler = require('../../models/Recycler');

    const order = await Order.findById(req.params.id);
    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({ success: false, message: 'Order not found' });
    }

    EDITABLE.forEach((field) => {
      if (req.body[field] !== undefined) order[field] = req.body[field];
    });

    const { deviceId, recyclerId, note } = req.body;
    if (deviceId && deviceId !== String(order.deviceId)) {
      const device = await Device.findById(deviceId);
      if (!device) return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: 'Phone not found' });
      order.deviceId = device._id;
      order.deviceName = device.name;
    }
    let newRecycler = null;
    if (recyclerId && recyclerId !== String(order.recyclerId)) {
      newRecycler = await Recycler.findById(recyclerId);
      if (!newRecycler) return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: 'Recycler not found' });
      order.recyclerId = newRecycler._id;
      order.recyclerName = newRecycler.companyName;
    }
    if (String(note || '').trim()) order.notes.push({ text: String(note).trim() });

    await order.save();
    if (newRecycler) sendNewOrderToRecycler(order, newRecycler); // never throws

    await order.populate([
      { path: 'recyclerId', select: 'companyName email phone logo' },
      { path: 'deviceId', select: 'name' },
    ]);
    res.status(HTTP_STATUS.OK).json({ success: true, message: 'Order saved', data: order });
  } catch (error) {
    if (error.name === 'ValidationError' || error.name === 'CastError') {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: error.message });
    }
    console.error('Update Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ success: false, message: 'Failed to save the order' });
  }
};

// @desc    Assign order to recycler
// @route   PATCH /api/admin/orders/:id/assign
// @access  Private/Admin
const assignOrderToRecycler = async (req, res) => {
  try {
    const Order = require('../../models/Order');
    const Recycler = require('../../models/Recycler');
    const { recyclerId } = req.body;

    if (!recyclerId) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Recycler ID is required',
      });
    }

    const recycler = await Recycler.findById(recyclerId);
    if (!recycler) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Recycler not found',
      });
    }

    const order = await Order.findByIdAndUpdate(
      req.params.id,
      { recyclerId, recyclerName: recycler.companyName },
      { new: true }
    ).populate('recyclerId', 'companyName email phone logo');

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    sendNewOrderToRecycler(order, recycler); // never throws

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Order assigned to recycler successfully',
      data: order,
    });
  } catch (error) {
    console.error('Assign Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to assign order',
      error: error.message,
    });
  }
};

// @desc    Delete order
// @route   DELETE /api/admin/orders/:id
// @access  Private/Admin
const deleteOrder = async (req, res) => {
  try {
    const Order = require('../../models/Order');

    const order = await Order.findByIdAndDelete(req.params.id);

    if (!order) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Order not found',
      });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Order deleted successfully',
    });
  } catch (error) {
    console.error('Delete Order Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to delete order',
      error: error.message,
    });
  }
};

// @desc    Bulk update order status
// @route   POST /api/admin/orders/bulk-update
// @access  Private/Admin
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

    const result = await moveOrders(await Order.find({ _id: { $in: orderIds } }), status, { by: 'admin' });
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
  updateOrder,
  updateOrderStatus,
  assignOrderToRecycler,
  deleteOrder,
  bulkUpdateOrders,
};
