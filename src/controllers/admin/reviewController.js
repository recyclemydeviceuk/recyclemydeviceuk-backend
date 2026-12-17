// Approving reviews. Signed-in admins only.
const Order = require('../../models/Order');
const Recycler = require('../../models/Recycler');
const Review = require('../../models/Review');
const { HTTP_STATUS, PAGINATION } = require('../../config/constants');
const { overallScore } = require('../../services/reviewScores');
const { RequestError, route } = require('../../utils/respond');
const { contains } = require('../../utils/search');

const FULL = [
  { path: 'recyclerId', select: 'companyName name email phone logo' },
  { path: 'orderId', select: 'orderNumber customerName customerEmail deviceName storage deviceCondition amount completedAt' },
];

/** Reviews whose comment, customer, recycler or order number contains the text. */
const searchFilter = async (text) => {
  const match = contains(text);
  const [orders, recyclers] = await Promise.all([
    Order.find({ $or: [{ orderNumber: match }, { deviceName: match }] }).distinct('_id'),
    Recycler.find({ companyName: match }).distinct('_id'),
  ]);
  return {
    $or: [
      { comment: match },
      { customerName: match },
      { customerEmail: match },
      { orderId: { $in: orders } },
      { recyclerId: { $in: recyclers } },
    ],
  };
};

// @route   GET /api/admin/reviews
const getAllReviews = route(async (req) => {
  const { rating, status, search } = req.query;
  const page = parseInt(req.query.page, 10) || PAGINATION.DEFAULT_PAGE;
  const limit = parseInt(req.query.limit, 10) || PAGINATION.DEFAULT_LIMIT;
  const filter = {
    ...(Number(rating) && { rating: Number(rating) }),
    ...(status && { status }),
    ...(search && (await searchFilter(search))),
  };
  const [data, total] = await Promise.all([
    Review.find(filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).populate(FULL),
    Review.countDocuments(filter),
  ]);
  return { data, pagination: { page, limit, total, pages: Math.ceil(total / limit) } };
}, 'Failed to load the reviews');

// @route   GET /api/admin/reviews/stats
const getReviewStats = route(async () => {
  const [score, byStatus] = await Promise.all([
    overallScore(),
    Review.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);
  const count = (name) => byStatus.find(({ _id }) => _id === name)?.count || 0;
  return {
    data: {
      totalReviews: byStatus.reduce((sum, row) => sum + row.count, 0),
      approvedReviews: count('approved'),
      pendingReviews: count('pending'),
      rejectedReviews: count('rejected'),
      averageRating: score.average || 0,
      ratingDistribution: score.stars,
    },
  };
}, 'Failed to load the review numbers');

const findReview = async (id) => {
  const review = await Review.findById(id);
  if (!review) throw new RequestError('We can’t find that review', HTTP_STATUS.NOT_FOUND);
  return review;
};

const setStatus = (status) => route(async (req) => {
  const review = await findReview(req.params.id);
  review.status = status;
  await review.save();
  return { data: await review.populate(FULL) };
}, 'Failed to update the review');

// @route   DELETE /api/admin/reviews/:id
const deleteReview = route(async (req) => {
  await (await findReview(req.params.id)).deleteOne();
  return { message: 'Deleted' };
}, 'Failed to delete the review');

module.exports = {
  getAllReviews,
  getReviewStats,
  approveReview: setStatus('approved'), // PATCH /api/admin/reviews/:id/approve
  rejectReview: setStatus('rejected'), // PATCH /api/admin/reviews/:id/reject
  deleteReview,
};
