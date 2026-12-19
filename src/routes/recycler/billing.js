// Recycler billing routes
const router = require('express').Router();
const billing = require('../../controllers/billingController');
const { validateRecyclerSession, requireRecycler } = require('../../middlewares/sessionMiddleware');

router.use(validateRecyclerSession, requireRecycler);
router.get('/', billing.getRecyclerBilling);
router.get('/charges', billing.getRecyclerCharges);
router.post('/charges/:id/query', billing.queryCharge);
router.get('/invoices/:id', billing.getRecyclerInvoice);
router.post('/invoices/:id/paid', billing.markPaidByRecycler);

module.exports = router;
