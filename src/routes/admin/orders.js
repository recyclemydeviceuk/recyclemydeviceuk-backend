// Admin order routes
const express = require('express');
const router = express.Router();
const {
  getAllOrders,
  getOrderById,
  updateOrder,
  updateOrderStatus,
  assignOrderToRecycler,
  deleteOrder,
  bulkUpdateOrders,
} = require('../../controllers/admin/orderController');
const { protect, adminOnly } = require('../../middlewares/authMiddleware');

// All routes require authentication and admin role
router.use(protect, adminOnly);

// Order management routes
router.get('/', getAllOrders);
router.post('/bulk-update', bulkUpdateOrders);
router.get('/:id', getOrderById);
router.put('/:id', updateOrder);
router.put('/:id/status', updateOrderStatus);
router.put('/:id/assign-recycler', assignOrderToRecycler);
router.delete('/:id', deleteOrder);

module.exports = router;
