// Customer pricing routes
const express = require('express');
const router = express.Router();
const { getAllPrices, getDevicePrices } = require('../../controllers/customer/pricingController');

// All routes are public (no authentication required)
router.get('/', getAllPrices);
router.get('/device/:deviceId', getDevicePrices);

module.exports = router;
