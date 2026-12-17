// Admin accounts routes (signed-in admins only, see routes/index.js)
const router = require('express').Router();
const { getAdminAccounts, getAdminMonth, updateFees } = require('../../controllers/accountsController');

router.get('/', getAdminAccounts);
router.put('/fees', updateFees);
router.get('/:month', getAdminMonth);

module.exports = router;
