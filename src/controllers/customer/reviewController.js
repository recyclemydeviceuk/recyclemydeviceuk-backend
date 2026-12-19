// Reviews. Only someone whose order is complete can write one, and an admin approves it before it is shown.
const mongoose = require('mongoose');
const Order = require('../../models/Order');
const Review = require('../../models/Review');
const { HTTP_STATUS } = require('../../config/constants');
const { overallScore } = require('../../services/reviewScores');
const { RequestError, route } = require('../../utils/respond');
const { titleCase } = require('../../utils/titleCase');

/** The review's order, if the order number and email belong together, it is complete and it has no review yet. */
const findReviewableOrder = async ({ orderNumber, email }) => {
  if (!orderNumber || !email) throw new RequestError('Enter your order number and email address');

  const order = await Order.findOne({
    orderNumber: String(orderNumber).trim().replace(/^#/, '').toUpperCase(),
    customerEmail: String(email).trim().toLowerCase(),
  });
  if (!order) {
    throw new RequestError('We can’t find an order with that number and email address', HTTP_STATUS.NOT_FOUND);
  }
  if (order.status !== 'completed') {
    throw new RequestError('You can leave a review once your order is complete and you’ve been paid');
  }
  if (await Review.exists({ orderId: order._id })) throw new RequestError('You’ve already reviewed this order. Thank you!');
  return order;
};

// @desc    Check an order can be reviewed, before showing the form
// @route   POST /api/customer/reviews/check-eligibility
// @access  Public
const checkReviewEligibility = route(async (req) => {
  const order = await findReviewableOrder(req.body);
  return {
    data: {
      orderNumber: order.orderNumber,
      device: order.deviceName,
      storage: order.storage,
      recycler: order.recyclerName,
      customerName: order.customerName,
    },
  };
}, 'We couldn’t check your order. Please try again.');

// @desc    Send a review
// @route   POST /api/customer/reviews
// @access  Public
const submitReview = route(async (req) => {
  const rating = Number(req.body.rating);
  const comment = String(req.body.comment || '').trim();
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new RequestError('Choose between 1 and 5 stars');
  if (comment.length > 1000) throw new RequestError('Please keep your review under 1,000 characters');

  const order = await findReviewableOrder(req.body);
  const review = await Review.create({
    orderId: order._id,
    recyclerId: order.recyclerId,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    rating,
    comment,
  });
  return {
    status: HTTP_STATUS.CREATED,
    message: 'Thank you. We check every review before it goes on the site.',
    data: { reviewId: review._id, status: review.status },
  };
}, 'We couldn’t save your review. Please try again.');

/** "Sarah Jane Khan" is shown as "Sarah K." */
const publicName = (name = '') => {
  const [first, ...rest] = name.trim().split(/\s+/);
  const initial = rest.length ? ` ${rest[rest.length - 1][0].toUpperCase()}.` : '';
  return `${first.charAt(0).toUpperCase()}${first.slice(1)}${initial}`;
};

/** What visitors may see. Never the email address, full name or order number. */
const publicReview = ({ _id, customerName, rating, comment, createdAt, recyclerResponse, orderId: order, recyclerId: recycler }) => ({
  id: _id,
  name: publicName(customerName),
  rating,
  comment: comment || '',
  date: createdAt,
  // The day the phone was sold, so visitors can see the review comes from a real sale
  soldOn: order?.createdAt || null,
  phone: order?.deviceId?.name || order?.deviceName || '',
  phoneImage: order?.deviceId?.image || '',
  storage: order?.storage || '',
  condition: titleCase(order?.deviceCondition),
  recycler: { id: recycler?._id, name: recycler?.companyName || order?.recyclerName || '', logo: recycler?.logo || '' },
  reply: recyclerResponse || '',
});

// @desc    Approved reviews, newest first, with the score
// @route   GET /api/customer/reviews?recyclerId=&rating=&page=&limit=
// @access  Public
const getReviews = route(async (req) => {
  const { recyclerId, rating } = req.query;
  const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 50);
  if (recyclerId && !mongoose.isValidObjectId(recyclerId)) throw new RequestError('We can’t find that recycler');

  const match = recyclerId ? { recyclerId: new mongoose.Types.ObjectId(String(recyclerId)) } : {};
  const filter = { ...match, status: 'approved', ...(Number(rating) && { rating: Number(rating) }) };
  const [reviews, total, score] = await Promise.all([
    Review.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate({
        path: 'orderId',
        select: 'deviceId deviceName storage deviceCondition recyclerName createdAt',
        populate: { path: 'deviceId', select: 'name image' },
      })
      .populate('recyclerId', 'companyName logo')
      .lean(),
    Review.countDocuments(filter),
    overallScore(match),
  ]);

  return {
    data: { score, reviews: reviews.map(publicReview) },
    pagination: { page, limit, total, pages: Math.ceil(total / limit) },
  };
}, 'We couldn’t load the reviews. Please try again.');

module.exports = { checkReviewEligibility, getReviews, submitReview };
