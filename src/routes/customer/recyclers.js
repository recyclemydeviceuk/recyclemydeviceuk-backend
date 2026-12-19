// What customers can read about a recycler
const router = require('express').Router();
const { getPublicTerms } = require('../../controllers/recyclerTermsController');

router.get('/:id/terms', getPublicTerms);

module.exports = router;
