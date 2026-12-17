// Batch operations for device pricing and selection
const { HTTP_STATUS } = require('../../config/constants');
const RecyclerDevicePricing = require('../../models/RecyclerDevicePricing');
const RecyclerPreferences = require('../../models/RecyclerPreferences');
const Device = require('../../models/Device');
const { conditionKey } = require('../../services/conditionService');
const { RequestError, route } = require('../../utils/respond');

// @desc    Save prices, which phones are offered, and the sizes, conditions and networks that are switched on
// @route   POST /api/recycler/device-config/batch-save
// @access  Private/Recycler
//
// devicePricing: [{ deviceId, pricing: [{ storage, network, condition, price }] }] - phones to offer at these prices
// removedDevices: [deviceId] - phones to stop offering. Their prices are kept in case they come back.
// Phones in neither list are left as they are, so saving one page never changes another.
const batchSaveConfiguration = route(async (req) => {
  const recyclerId = req.user.id;
  const { devicePricing = [], removedDevices = [], enabledStorage, enabledConditions, enabledNetworks } = req.body;
  if (!Array.isArray(devicePricing) || !Array.isArray(removedDevices)) {
    throw new RequestError('The prices were not sent correctly. Please refresh the page and try again.');
  }

  const known = new Set((await Device.find({ _id: { $in: devicePricing.map(({ deviceId }) => deviceId) } }).distinct('_id')).map(String));
  const updates = devicePricing.map(({ deviceId, pricing }) => {
    if (!known.has(String(deviceId))) throw new RequestError('One of these phones is no longer listed. Please refresh the page.');

    const rows = new Map();
    pricing.forEach(({ storage, network, condition, price }) => {
      const amount = Number(price || 0);
      if (!Number.isFinite(amount) || amount < 0) throw new RequestError('Prices must be £0 or more');
      const key = `${storage}||${network || 'Unlocked'}`;
      if (!rows.has(key)) rows.set(key, { storage, network: network || 'Unlocked', conditions: {} });
      rows.get(key).conditions[conditionKey(condition)] = amount;
    });
    return { deviceId, storagePricing: [...rows.values()] };
  });

  for (const { deviceId, storagePricing } of updates) {
    const prices = (await RecyclerDevicePricing.findOne({ recyclerId, deviceId })) || new RecyclerDevicePricing({ recyclerId, deviceId });
    prices.set({ storagePricing, isActive: true });
    await prices.save();
  }
  await RecyclerDevicePricing.updateMany({ recyclerId, deviceId: { $in: removedDevices } }, { isActive: false });

  const preferences = (await RecyclerPreferences.findOne({ recyclerId })) || new RecyclerPreferences({ recyclerId });
  if (enabledStorage) preferences.enabledStorage = enabledStorage;
  if (enabledConditions) preferences.enabledConditions = enabledConditions;
  if (enabledNetworks) preferences.enabledNetworks = enabledNetworks;
  const removed = new Set(removedDevices.map(String));
  preferences.selectedDevices = [
    ...new Set([...preferences.selectedDevices.map(String), ...updates.map(({ deviceId }) => String(deviceId))]),
  ].filter((id) => !removed.has(id));
  await preferences.save();

  return { data: { saved: updates.length, removed: removedDevices.length } };
}, 'Your prices could not be saved. Please try again.');

// @desc    Get complete device configuration
// @route   GET /api/recycler/device-config
// @access  Private/Recycler
const getConfiguration = async (req, res) => {
  try {
    const recyclerId = req.user._id;

    // Get preferences
    let preferences = await RecyclerPreferences.findOne({ recyclerId })
      .populate('selectedDevices', 'name brand image storageOptions conditionOptions networkOptions');

    if (!preferences) {
      preferences = await RecyclerPreferences.create({
        recyclerId,
        enabledStorage: {},
        enabledConditions: {},
        enabledNetworks: {},
        selectedDevices: [],
      });
    }

    // Get all pricing for this recycler
    const allPricing = await RecyclerDevicePricing.find({ recyclerId })
      .populate('deviceId', 'name brand image storageOptions conditionOptions networkOptions');

    // Transform pricing to frontend format with sync to current device options
    const pricingByDevice = {};
    
    for (const pricing of allPricing) {
      // Handle cases where device might have been deleted or not populated
      if (!pricing.deviceId) {
        console.warn(`Skipping pricing for recycler ${recyclerId} - device not found (deviceId: ${pricing.deviceId})`);
        continue;
      }
      
      // deviceId might be populated object or just an ID string
      const deviceId = pricing.deviceId._id 
        ? pricing.deviceId._id.toString() 
        : pricing.deviceId.toString();
      const device = pricing.deviceId._id ? pricing.deviceId : null;
      
      // Skip if device was deleted or we can't get device info
      if (!device) {
        console.warn(`Skipping pricing - device ${deviceId} not found`);
        continue;
      }
      
      // Get current device options
      const currentStorageOptions = device.storageOptions || [];
      const currentConditionOptions = device.conditionOptions || [];
      const currentNetworkOptions = device.networkOptions && device.networkOptions.length > 0
        ? device.networkOptions
        : ['Unlocked'];
      
      // Build a map of existing pricing for quick lookup (storage+network+condition)
      const existingPricingMap = {};
      pricing.storagePricing.forEach(sp => {
        const conditions = sp.conditions instanceof Map ? 
          Object.fromEntries(sp.conditions) : sp.conditions;
        const networkKey = (sp.network || 'Unlocked').toLowerCase();
        
        Object.keys(conditions).forEach(conditionKey => {
          const key = `${sp.storage.toLowerCase()}-${networkKey}-${conditionKey.toLowerCase()}`;
          existingPricingMap[key] = conditions[conditionKey];
        });
      });
      
      // Build synced pricing array (3D: storage × network × condition)
      const syncedPricingArray = [];
      
      currentStorageOptions.forEach(storage => {
        currentNetworkOptions.forEach(network => {
          currentConditionOptions.forEach(condition => {
            const conditionKey = condition.toLowerCase();
            const networkKeyLower = network.toLowerCase();
            const lookupKey = `${storage.toLowerCase()}-${networkKeyLower}-${conditionKey}`;
            const existingPrice = existingPricingMap[lookupKey];
            
            syncedPricingArray.push({
              condition,
              storage,
              network,
              price: existingPrice !== undefined ? existingPrice : 0,
            });
          });
        });
      });
      
      pricingByDevice[deviceId] = syncedPricingArray;
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: {
        preferences: {
          enabledStorage: preferences.enabledStorage instanceof Map ? 
            Object.fromEntries(preferences.enabledStorage) : preferences.enabledStorage,
          enabledConditions: preferences.enabledConditions instanceof Map ? 
            Object.fromEntries(preferences.enabledConditions) : preferences.enabledConditions,
          enabledNetworks: preferences.enabledNetworks instanceof Map ? 
            Object.fromEntries(preferences.enabledNetworks) : (preferences.enabledNetworks || {}),
          selectedDevices: preferences.selectedDevices,
        },
        pricingByDevice,
      },
    });
  } catch (error) {
    console.error('Get Configuration Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch configuration',
      error: error.message,
    });
  }
};

module.exports = {
  batchSaveConfiguration,
  getConfiguration,
};
