// A recycler's promises to customers (how fast it pays, how long a price is held, the return fee, postage) and its
// own terms and conditions. An admin saves them when the recycler asks, and customers read them before ordering.
const mongoose = require('mongoose');
const Recycler = require('../models/Recycler');
const RecyclerTerms = require('../models/RecyclerTerms');
const { HTTP_STATUS } = require('../config/constants');
const { CONDITION_KEYS } = require('../config/conditions');
const { conditionMeanings } = require('../services/conditionService');
const { MAX_CONDITION_TEXT, MAX_WORDS, PAY_PERIODS, PRICE_HELD_DAYS, conditionTexts, publicOffer, wordCount } = require('../config/offer');

const failed = (res, error, message) => {
  console.error(message, error);
  res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ success: false, message });
};
const bad = (res, message, status = HTTP_STATUS.BAD_REQUEST) => res.status(status).json({ success: false, message });
const ok = (res, data) => res.status(HTTP_STATUS.OK).json({ success: true, data });

const MAX_SECTIONS = 20;

const termsView = (terms) =>
  terms ? { version: terms.version, publishedAt: terms.createdAt, sections: terms.sections.map(({ heading, body }) => ({ heading, body })) } : null;

/** The offer and the terms of one recycler: the newest, or the version asked for. Also what each condition means to us. */
const offerAndTerms = async (recyclerId, version) => {
  const [recycler, terms, conditions] = await Promise.all([
    Recycler.findById(recyclerId).select('companyName logo offer status isActive').lean(),
    version ? RecyclerTerms.findOne({ recyclerId, version }).lean() : RecyclerTerms.latest(recyclerId),
    conditionMeanings(),
  ]);
  return recycler && { recycler, offer: publicOffer(recycler.offer), terms: termsView(terms), conditions };
};

/** Everything the panels show about one recycler's offer and terms, with the versions there have been. */
const sendTerms = async (res, recyclerId) => {
  const found = await offerAndTerms(recyclerId);
  if (!found) return bad(res, 'Recycler not found', HTTP_STATUS.NOT_FOUND);
  const versions = await RecyclerTerms.find({ recyclerId }).select('version createdAt').sort({ version: -1 }).limit(20).lean();
  ok(res, {
    offer: found.recycler.offer || {},
    terms: found.terms,
    conditions: found.conditions,
    history: versions.map(({ version, createdAt }) => ({ version, publishedAt: createdAt })),
  });
};

// @desc    The signed-in recycler's offer and terms, to read. An admin changes them.
// @route   GET /api/recycler/terms
const getOwnTerms = async (req, res) => {
  try {
    await sendTerms(res, req.user.id);
  } catch (error) {
    failed(res, error, 'Failed to load your terms');
  }
};

// @desc    Save what the recycler promises next to every offer
// @route   PUT /api/admin/recyclers/:id/offer
const updateOffer = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Recycler not found', HTTP_STATUS.NOT_FOUND);
    const { payPeriod, priceHeldDays, returnFee, postageLabel, postagePack } = req.body;
    if (!PAY_PERIODS[payPeriod]) return bad(res, 'Choose how soon the recycler pays customers');
    if (!PRICE_HELD_DAYS.includes(Number(priceHeldDays))) return bad(res, 'Choose how long the price is held');
    const fee = Number(returnFee);
    if (!Number.isFinite(fee) || fee < 0 || fee > 100) return bad(res, 'The return fee must be between £0 and £100');
    if (!postageLabel && !postagePack) return bad(res, 'Choose at least one way for customers to post their phone');
    const conditions = conditionTexts(req.body.conditions);
    const long = CONDITION_KEYS.find((key) => (conditions[key] || '').length > MAX_CONDITION_TEXT || wordCount(conditions[key]) > MAX_WORDS);
    if (long) return bad(res, `Keep what ${long[0].toUpperCase()}${long.slice(1)} means to ${MAX_WORDS} words or fewer`);

    const recycler = await Recycler.findByIdAndUpdate(
      req.params.id,
      {
        offer: {
          payPeriod,
          priceHeldDays: Number(priceHeldDays),
          returnFee: Math.round(fee * 100) / 100,
          postageLabel: Boolean(postageLabel),
          postagePack: Boolean(postagePack),
          conditions,
        },
      },
      { new: true, runValidators: true }
    ).lean();
    if (!recycler) return bad(res, 'Recycler not found', HTTP_STATUS.NOT_FOUND);
    ok(res, recycler.offer);
  } catch (error) {
    failed(res, error, 'Failed to save the offer details');
  }
};

// @desc    Publish a new version of the recycler's terms
// @route   PUT /api/admin/recyclers/:id/terms
const publishTerms = async (req, res) => {
  try {
    const recyclerId = req.params.id;
    if (!mongoose.isValidObjectId(recyclerId) || !(await Recycler.exists({ _id: recyclerId }))) {
      return bad(res, 'Recycler not found', HTTP_STATUS.NOT_FOUND);
    }
    const input = Array.isArray(req.body.sections) ? req.body.sections : [];
    const sections = input
      .map((section) => ({ heading: String(section?.heading || '').trim(), body: String(section?.body || '').trim() }))
      .filter(({ heading, body }) => heading || body);
    if (!sections.length) return bad(res, 'Write at least one section');
    if (sections.length > MAX_SECTIONS) return bad(res, `Use ${MAX_SECTIONS} sections or fewer`);
    if (sections.some(({ heading }) => !heading)) return bad(res, 'Give every section a heading');
    if (sections.some(({ body }) => !body)) return bad(res, 'Every section needs some text');
    const wordy = sections.find(({ body }) => wordCount(body) > MAX_WORDS);
    if (wordy) return bad(res, `Keep “${wordy.heading}” to ${MAX_WORDS} words or fewer (it has ${wordCount(wordy.body)})`);
    if (sections.some(({ heading }) => heading.length > 120)) return bad(res, 'Keep headings under 120 characters');
    if (sections.some(({ body }) => body.length > 6000)) return bad(res, 'Keep each section under 6,000 characters');

    const latest = await RecyclerTerms.latest(recyclerId);
    const same = latest && JSON.stringify(termsView(latest).sections) === JSON.stringify(sections);
    if (same) return ok(res, termsView(latest));
    const terms = await RecyclerTerms.create({ recyclerId, version: (latest?.version || 0) + 1, sections });
    ok(res, termsView(terms.toObject()));
  } catch (error) {
    if (error.code === 11000) return bad(res, 'These terms were saved from somewhere else at the same time. Please try again.', HTTP_STATUS.CONFLICT);
    failed(res, error, 'Failed to publish the terms');
  }
};

// @desc    A recycler's offer and terms, for the admin
// @route   GET /api/admin/recyclers/:id/terms
const getRecyclerTermsForAdmin = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Recycler not found', HTTP_STATUS.NOT_FOUND);
    await sendTerms(res, req.params.id);
  } catch (error) {
    failed(res, error, 'Failed to load the recycler’s terms');
  }
};

// @desc    What a customer reads before choosing a recycler. ?version=N gives the terms a customer agreed to, which
//          stay readable after the recycler changes them or leaves.
// @route   GET /api/customer/recyclers/:id/terms
const getPublicTerms = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.id)) return bad(res, 'Recycler not found', HTTP_STATUS.NOT_FOUND);
    const version = req.query.version === undefined ? 0 : Number(req.query.version);
    if (!Number.isInteger(version) || version < 0 || version > 100000) return bad(res, 'Unknown version');
    const found = await offerAndTerms(req.params.id, version);
    const listed = found && found.recycler.status === 'approved' && found.recycler.isActive !== false;
    if (!found || (!version && !listed) || (version && !found.terms)) {
      return bad(res, version ? 'Those terms were not found' : 'Recycler not found', HTTP_STATUS.NOT_FOUND);
    }
    // A published version never changes, so it can be kept for longer
    res.set('Cache-Control', `public, max-age=${version ? 3600 : 60}`);
    ok(res, {
      recycler: { id: String(found.recycler._id), name: found.recycler.companyName, logo: found.recycler.logo || '' },
      offer: found.offer,
      terms: found.terms,
      conditions: found.conditions,
    });
  } catch (error) {
    failed(res, error, 'Failed to load the recycler’s terms');
  }
};

module.exports = { getOwnTerms, getPublicTerms, getRecyclerTermsForAdmin, publishTerms, updateOffer };
