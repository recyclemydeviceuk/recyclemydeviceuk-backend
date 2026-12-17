// Recycler order routes
const express = require('express');
const router = express.Router();
const {
  getAllOrders,
  getOrderById,
  updateOrderStatus,
  addOrderNote,
  getOrdersByStatus,
  getOrderStats,
  getOrderStatuses,
  getPaymentStatuses,
  bulkUpdateOrders,
} = require('../../controllers/recycler/orderController');
const { validateRecyclerSession, requireRecycler } = require('../../middlewares/sessionMiddleware');

// All routes require authentication and recycler role
router.use(validateRecyclerSession, requireRecycler);

// Utility routes (must come before parameterized routes)
router.get('/utilities/statuses', getOrderStatuses);
router.get('/utilities/payment-statuses', getPaymentStatuses);

// Order routes
router.get('/', getAllOrders);
router.get('/stats', getOrderStats);
router.post('/bulk-update', bulkUpdateOrders);
router.get('/status/:status', getOrdersByStatus);
router.get('/:id', getOrderById);
router.patch('/:id/status', updateOrderStatus);
router.post('/:id/notes', addOrderNote);

module.exports = router;
