// What each condition means, in the admin's words. The website, both panels, checkout and orders all read it from here.
const { CONDITIONS, conditionKey } = require('../config/conditions');
const Condition = require('../models/Condition');

/** { new: '…', working: '…', broken: '…' } */
const conditionMeanings = async () => {
  const saved = await Condition.find().select('name description').lean();
  const byKey = new Map(saved.map(({ name, description }) => [conditionKey(name), String(description || '').trim()]));
  return Object.fromEntries(CONDITIONS.map(({ key, description }) => [key, byKey.get(key) || description]));
};

module.exports = { conditionMeanings };
