// Recycler offer details and terms
const router = require('express').Router();
const { getOwnTerms, publishTerms, updateOffer } = require('../../controllers/recyclerTermsController');
const { validateRecyclerSession, requireRecycler } = require('../../middlewares/sessionMiddleware');

router.use(validateRecyclerSession, requireRecycler);
router.get('/', getOwnTerms);
router.put('/', publishTerms);
router.put('/offer', updateOffer);

module.exports = router;
