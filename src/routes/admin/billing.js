// Admin billing routes (signed-in admins only, see routes/index.js)
const router = require('express').Router();
const billing = require('../../controllers/billingController');

router.get('/', billing.getAdminBilling);
router.put('/settings', billing.updateBillingSettings);
router.get('/charges', billing.getAdminCharges);
router.post('/charges/:id/waive', billing.waiveCharge);
router.post('/charges/:id/restore', billing.restoreCharge);
router.post('/charges/:id/decline', billing.declineQuery);
router.post('/invoices/issue', billing.issueInvoices);
router.get('/invoices/:id', billing.getAdminInvoice);
router.post('/invoices/:id/payments', billing.recordPayment);
router.delete('/invoices/:id/payments/:paymentId', billing.removePayment);
router.post('/invoices/:id/void', billing.voidInvoice);
router.post('/invoices/:id/remind', billing.remindInvoice);

module.exports = router;
