// Customer pricing queries
const { HTTP_STATUS } = require('../../config/constants');
const RecyclerDevicePricing = require('../../models/RecyclerDevicePricing');
const Device = require('../../models/Device');
const RecyclerPreferences = require('../../models/RecyclerPreferences');
const { outsideRating, recyclerScores } = require('../../services/reviewScores');
const RecyclerTerms = require('../../models/RecyclerTerms');
const { conditionKey } = require('../../config/conditions');
const { publicOffer } = require('../../config/offer');

// Approved, and not paused by the recycler or an admin
const TRADING = { status: 'approved', isActive: { $ne: false } };

/**
 * Recyclers can switch a storage size or condition off for every phone at once. This returns a function that removes
 * those prices, and any left empty, from one recycler's list. So does a condition the phone isn't sold in.
 */
const offeredPrices = async () => {
  const settings = await RecyclerPreferences.find().select('recyclerId enabledStorage enabledConditions').lean();
  const byRecycler = new Map(settings.map((item) => [String(item.recyclerId), item]));

  return (recyclerId, storagePricing, conditionOptions = []) => {
    const sold = conditionOptions.map(conditionKey);
    const { enabledStorage = {}, enabledConditions = {} } = byRecycler.get(String(recyclerId)) || {};
    const offKeys = new Set(
      Object.entries(enabledConditions)
        .filter(([, on]) => on === false)
        .map(([name]) => name.toLowerCase())
    );
    return storagePricing
      .filter(({ storage }) => enabledStorage[storage] !== false)
      .map(({ storage, conditions }) => ({
        storage,
        conditions: Object.fromEntries(
          Object.entries(conditions || {}).filter(([key, price]) => price > 0 && !offKeys.has(key) && (!sold.length || sold.includes(key)))
        ),
      }))
      .filter(({ conditions }) => Object.keys(conditions).length > 0);
  };
};

// @desc    Get all prices for a device from all recyclers
// @route   GET /api/customer/pricing/device/:deviceId
// @access  Public
const getDevicePrices = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { storage, condition } = req.query;

    // Verify device exists
    const device = await Device.findById(deviceId).populate('brand', 'name');
    if (!device) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Device not found',
      });
    }

    // Get all pricing for this device from active recyclers
    const pricingData = await RecyclerDevicePricing.find({
      deviceId,
      isActive: true,
    })
      .populate({
        path: 'recyclerId',
        match: TRADING,
        select: 'companyName city logo usps status offer outsideRating',
      })
      .sort({ createdAt: -1, _id: -1 })
      .lean();

    // recyclerId is null when the recycler is not trading
    const [offered, scores, withTerms] = await Promise.all([offeredPrices(), recyclerScores(), RecyclerTerms.distinct('recyclerId')]);
    const hasTerms = new Set(withTerms.map(String));
    const approvedPricing = pricingData
      .filter((p) => p.recyclerId)
      .map((p) => ({ ...p, storagePricing: offered(p.recyclerId._id, p.storagePricing, device.conditionOptions) }));

    if (!approvedPricing || approvedPricing.length === 0) {
      return res.status(HTTP_STATUS.OK).json({
        success: true,
        data: {
          device: {
            id: device._id,
            name: device.name,
            brand: device.brand.name,
            image: device.image,
            category: device.category,
          },
          offers: [],
        },
      });
    }

    // If storage and condition are provided, filter and format the results
    if (storage && condition) {
      const offers = approvedPricing
        .map((pricing) => {
          const price = pricing.storagePricing.find((sp) => sp.storage === storage)?.conditions[condition.toLowerCase()];
          if (!price) return null;

          return {
            recycler: {
              id: pricing.recyclerId._id,
              name: pricing.recyclerId.companyName,
              city: pricing.recyclerId.city,
              logo: pricing.recyclerId.logo,
              usps: pricing.recyclerId.usps || [],
              score: scores.get(String(pricing.recyclerId._id)) || null,
              ...outsideRating(pricing.recyclerId),
              offer: publicOffer(pricing.recyclerId.offer),
              hasTerms: hasTerms.has(String(pricing.recyclerId._id)),
            },
            price,
            storage,
            condition,
          };
        })
        .filter((offer) => offer !== null)
        .sort((a, b) => b.price - a.price); // Sort by price descending

      return res.status(HTTP_STATUS.OK).json({
        success: true,
        data: {
          device: {
            id: device._id,
            name: device.name,
            brand: device.brand.name,
            image: device.image,
            category: device.category,
          },
          offers,
        },
      });
    }

    // If no storage/condition specified, return all pricing data
    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: {
        device: {
          id: device._id,
          name: device.name,
          brand: device.brand.name,
          image: device.image,
          category: device.category,
          storageOptions: device.storageOptions,
          conditionOptions: device.conditionOptions,
        },
        pricing: approvedPricing.map((p) => ({
          recycler: {
            id: p.recyclerId._id,
            name: p.recyclerId.companyName,
            city: p.recyclerId.city,
            score: scores.get(String(p.recyclerId._id)) || null,
            ...outsideRating(p.recyclerId),
            offer: publicOffer(p.recyclerId.offer),
            hasTerms: hasTerms.has(String(p.recyclerId._id)),
          },
          storagePricing: p.storagePricing,
        })),
      },
    });
  } catch (error) {
    console.error('Get Device Prices Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch device prices',
      error: error.message,
    });
  }
};

// @desc    Get every active phone's prices in one request, without recycler contact details
// @route   GET /api/customer/pricing
// @access  Public
const getAllPrices = async (req, res) => {
  try {
    const [devices, pricing, offered, scores, withTerms] = await Promise.all([
      Device.find({ status: 'active' }).select('conditionOptions').lean(),
      RecyclerDevicePricing.find({ isActive: true })
        .populate({ path: 'recyclerId', match: TRADING, select: 'companyName city logo usps offer outsideRating' })
        .select('recyclerId deviceId storagePricing')
        .lean(),
      offeredPrices(),
      recyclerScores(),
      RecyclerTerms.distinct('recyclerId'),
    ]);
    const hasTerms = new Set(withTerms.map(String));

    const soldIn = new Map(devices.map(({ _id, conditionOptions }) => [String(_id), conditionOptions]));
    const byDevice = new Map(devices.map((device) => [String(device._id), []]));
    pricing.forEach(({ recyclerId, deviceId, storagePricing }) => {
      const prices = byDevice.get(String(deviceId));
      if (!recyclerId || !prices) return; // recycler not trading, or phone no longer listed
      prices.push({
        recycler: {
          id: recyclerId._id,
          name: recyclerId.companyName,
          city: recyclerId.city,
          logo: recyclerId.logo || '',
          usps: recyclerId.usps || [],
          score: scores.get(String(recyclerId._id)) || null,
          ...outsideRating(recyclerId),
          offer: publicOffer(recyclerId.offer),
          hasTerms: hasTerms.has(String(recyclerId._id)),
        },
        storagePricing: offered(recyclerId._id, storagePricing, soldIn.get(String(deviceId))),
      });
    });

    res.set('Cache-Control', 'public, max-age=300');
    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: [...byDevice].map(([deviceId, prices]) => ({ deviceId, pricing: prices })),
    });
  } catch (error) {
    console.error('Get All Prices Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch prices',
    });
  }
};

module.exports = {
  getAllPrices,
  getDevicePrices,
};
