// Recycler accounts routes
const router = require('express').Router();
const { getRecyclerAccounts, getRecyclerMonth } = require('../../controllers/accountsController');
const { validateRecyclerSession, requireRecycler } = require('../../middlewares/sessionMiddleware');

router.use(validateRecyclerSession, requireRecycler);
router.get('/', getRecyclerAccounts);
router.get('/:month', getRecyclerMonth);

module.exports = router;
