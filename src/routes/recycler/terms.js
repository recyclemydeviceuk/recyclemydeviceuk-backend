// Recycler offer details and terms
const router = require('express').Router();
const { getOwnTerms } = require('../../controllers/recyclerTermsController');
const { validateRecyclerSession, requireRecycler } = require('../../middlewares/sessionMiddleware');

router.use(validateRecyclerSession, requireRecycler);
router.get('/', getOwnTerms);

module.exports = router;
