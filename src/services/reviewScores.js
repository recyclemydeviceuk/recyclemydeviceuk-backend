// Recycle Score: the average star rating from reviews an admin has approved, out of 5.
const Review = require('../models/Review');

const oneDecimal = (number) => Math.round(number * 10) / 10;

/** @returns {Promise<Map<string, { average: number, count: number }>>} by recycler id. No reviews means no entry. */
const recyclerScores = async () => {
  const rows = await Review.aggregate([
    { $match: { status: 'approved' } },
    { $group: { _id: '$recyclerId', average: { $avg: '$rating' }, count: { $sum: 1 } } },
  ]);
  return new Map(rows.map(({ _id, average, count }) => [String(_id), { average: oneDecimal(average), count }]));
};

/** A recycler's score on a public review site, for the replies the website reads. Nothing when the admin hasn't added one. */
const outsideRating = ({ outsideRating: rating } = {}) =>
  rating?.average ? { outsideRating: { source: rating.source, average: rating.average, count: rating.count, url: rating.url } } : {};

/** The score for the whole site, with how many reviews gave each number of stars. */
const overallScore = async (match = {}) => {
  const rows = await Review.aggregate([
    { $match: { status: 'approved', ...match } },
    { $group: { _id: '$rating', count: { $sum: 1 } } },
  ]);
  const count = rows.reduce((sum, row) => sum + row.count, 0);
  const stars = rows.reduce((sum, row) => sum + row._id * row.count, 0);
  return {
    average: count ? oneDecimal(stars / count) : null,
    count,
    stars: [5, 4, 3, 2, 1].map((rating) => ({ rating, count: rows.find((row) => row._id === rating)?.count || 0 })),
  };
};

module.exports = { outsideRating, overallScore, recyclerScores };
