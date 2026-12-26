// Recycler profile routes
const express = require('express');
const router = express.Router();
const {
  getProfile,
  updateProfile,
  changePassword,
  getRecyclerStats,
  getActivityLog,
} = require('../../controllers/recycler/profileController');
const { validateRecyclerSession, requireRecycler } = require('../../middlewares/sessionMiddleware');

// All routes require authentication and recycler role
router.use(validateRecyclerSession, requireRecycler);

// Profile routes
router.get('/', getProfile);
router.put('/', updateProfile);
router.put('/password', changePassword);
router.get('/stats', getRecyclerStats);
router.get('/activity-log', getActivityLog);

module.exports = router;
