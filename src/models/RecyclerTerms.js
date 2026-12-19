// A recycler's own terms for customers. Every save is a new version, so an order can show exactly what its customer
// agreed to.
const mongoose = require('mongoose');

const recyclerTermsSchema = new mongoose.Schema({
  recyclerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Recycler',
    required: true,
  },
  version: {
    type: Number,
    required: true,
    min: 1,
  },
  sections: [{
    _id: false,
    heading: { type: String, trim: true, maxlength: 120 },
    body: { type: String, trim: true, maxlength: 6000 },
  }],
}, {
  timestamps: true,
});

recyclerTermsSchema.index({ recyclerId: 1, version: -1 }, { unique: true });

/** The newest version, or null when the recycler has none. */
recyclerTermsSchema.statics.latest = function (recyclerId) {
  return this.findOne({ recyclerId }).sort({ version: -1 }).lean();
};

module.exports = mongoose.model('RecyclerTerms', recyclerTermsSchema);
