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
  // Whether partners see the fees in their own accounts. No longer used: they always see their billing now.
  showFeesToRecyclers: {
    type: Boolean,
    default: false,
  },
  // How recyclers are billed. Orders placed and phones received before startsOn are never charged.
  billing: {
    startsOn: { type: Date, default: () => new Date('2027-01-01T00:00:00Z') },
    dueDays: { type: Number, min: 1, max: 90, default: 14 },
    vatRate: { type: Number, min: 0, max: 50, default: 0 }, // percent. 0 until the business is VAT registered.
    // Our details at the top of every invoice
    business: {
      name: { type: String, default: 'Recycle My Device' },
      address: { type: String, default: '90 Watery Lane, Preston, Lancashire, PR2 1AU' },
      email: { type: String, default: 'support@recyclemydevice.co.uk' },
      companyNumber: { type: String, default: '' },
      vatNumber: { type: String, default: '' },
    },
    // Where recyclers send the money
    payTo: {
      accountName: { type: String, default: '' },
      bankName: { type: String, default: '' },
      sortCode: { type: String, default: '' },
      accountNumber: { type: String, default: '' },
      note: { type: String, default: '' },
    },
  },
  // The last invoice number used
  invoiceCounter: {
    type: Number,
    default: 0,
  },
}, {
  timestamps: true,
});

settingsSchema.statics.current = async function () {
  return (await this.findOne()) || this.create({ fees: [{ from: '2000-01', order: 5, received: 10 }] });
};

module.exports = mongoose.model('Settings', settingsSchema);
