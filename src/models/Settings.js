// One record of site-wide settings
const mongoose = require('mongoose');

const settingsSchema = new mongoose.Schema({
  // What partners are charged. Each entry applies from its month until the next one, so changing a fee never
  // rewrites the accounts of earlier months.
  fees: [{
    _id: false,
    from: { type: String, match: /^\d{4}-\d{2}$/ }, // for example 2026-12
    order: { type: Number, min: 0 }, // £ for every order placed
    received: { type: Number, min: 0 }, // £ more once the phone arrives
  }],
  // Whether partners see the fees in their own accounts
  showFeesToRecyclers: {
    type: Boolean,
    default: false,
  },
}, {
  timestamps: true,
});

settingsSchema.statics.current = async function () {
  return (await this.findOne()) || this.create({ fees: [{ from: '2000-01', order: 5, received: 10 }] });
};

module.exports = mongoose.model('Settings', settingsSchema);
