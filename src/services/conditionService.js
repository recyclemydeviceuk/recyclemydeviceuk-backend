// Renaming a phone condition. The name is stored in four places, so they all have to move together.
const Condition = require('../models/Condition');
const Device = require('../models/Device');
const Order = require('../models/Order');
const RecyclerDevicePricing = require('../models/RecyclerDevicePricing');
const RecyclerPreferences = require('../models/RecyclerPreferences');

/** Recycler price lists and orders store the lower-case name. */
const conditionKey = (name) => String(name).trim().toLowerCase();

/**
 * Rename conditions everywhere at once. All names are swapped together, so { Fair: 'Poor', Poor: 'Broken' } is safe.
 * @param {Object<string, string>} names - old name to new name, for example { Excellent: 'New' }
 * @returns {Promise<object>} how many records changed in each collection
 */
const renameConditions = async (names) => {
  const pairs = Object.entries(names).filter(([from, to]) => from !== to);
  const byName = new Map(pairs);
  const byKey = new Map(pairs.map(([from, to]) => [conditionKey(from), conditionKey(to)]));
  const swap = (map, key) => (map.has(key) ? map.get(key) : key);

  // The raw collections are used so the maps keep the order of their keys
  const prices = await RecyclerDevicePricing.collection
    .find({}, { projection: { storagePricing: 1 } })
    .toArray();
  const priceUpdates = prices.flatMap(({ _id, storagePricing = [] }) => {
    if (!storagePricing.some(({ conditions = {} }) => Object.keys(conditions).some((key) => byKey.has(key)))) return [];
    const renamed = storagePricing.map((row) => ({
      ...row,
      conditions: Object.fromEntries(Object.entries(row.conditions || {}).map(([key, price]) => [swap(byKey, key), price])),
    }));
    return [{ updateOne: { filter: { _id }, update: { $set: { storagePricing: renamed } } } }];
  });

  const preferences = await RecyclerPreferences.collection
    .find({}, { projection: { enabledConditions: 1 } })
    .toArray();
  const preferenceUpdates = preferences.flatMap(({ _id, enabledConditions = {} }) => {
    if (!Object.keys(enabledConditions).some((name) => byName.has(name))) return [];
    const renamed = Object.fromEntries(Object.entries(enabledConditions).map(([name, on]) => [swap(byName, name), on]));
    return [{ updateOne: { filter: { _id }, update: { $set: { enabledConditions: renamed } } } }];
  });

  const devices = await Device.collection
    .find({ conditionOptions: { $in: [...byName.keys()] } }, { projection: { conditionOptions: 1 } })
    .toArray();
  const deviceUpdates = devices.map(({ _id, conditionOptions }) => ({
    updateOne: { filter: { _id }, update: { $set: { conditionOptions: conditionOptions.map((name) => swap(byName, name)) } } },
  }));

  const orders = await Order.collection
    .find({ deviceCondition: { $in: [...byKey.keys()] } }, { projection: { deviceCondition: 1 } })
    .toArray();
  const orderUpdates = orders.map(({ _id, deviceCondition }) => ({
    updateOne: { filter: { _id }, update: { $set: { deviceCondition: swap(byKey, deviceCondition) } } },
  }));

  // Names are unique, so they step through a temporary name in case two are being swapped
  const conditions = await Condition.find({ name: { $in: [...byName.keys()] } });
  for (const condition of conditions) {
    await Condition.updateOne({ _id: condition._id }, { name: `renaming-${condition._id}` });
  }
  for (const condition of conditions) {
    await Condition.updateOne({ _id: condition._id }, { name: byName.get(condition.name) });
  }

  for (const [model, updates] of [
    [RecyclerDevicePricing, priceUpdates],
    [RecyclerPreferences, preferenceUpdates],
    [Device, deviceUpdates],
    [Order, orderUpdates],
  ]) {
    if (updates.length > 0) await model.collection.bulkWrite(updates);
  }

  return {
    conditions: conditions.length,
    priceLists: priceUpdates.length,
    recyclerSettings: preferenceUpdates.length,
    phones: deviceUpdates.length,
    orders: orderUpdates.length,
  };
};

module.exports = { conditionKey, renameConditions };
