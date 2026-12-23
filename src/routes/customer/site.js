// Public: what the website's pages are made from
const express = require('express');
const { getSite } = require('../../controllers/customer/siteController');

const router = express.Router();
router.get('/', getSite);

module.exports = router;
