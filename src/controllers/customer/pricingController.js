// Customer pricing queries
const { HTTP_STATUS } = require('../../config/constants');
const RecyclerDevicePricing = require('../../models/RecyclerDevicePricing');
const Device = require('../../models/Device');
const Recycler = require('../../models/Recycler');

// @desc    Get all prices for a device from all recyclers
// @route   GET /api/customer/pricing/device/:deviceId
// @access  Public
const getDevicePrices = async (req, res) => {
  try {
    const { deviceId } = req.params;
    const { storage, condition, network } = req.query;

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
        match: { status: 'approved' }, // Only approved recyclers
        select: 'companyName email phone city logo usps status',
      })
      .sort({ createdAt: -1 });

    // Filter out any pricing where recyclerId is null (recycler not approved)
    const approvedPricing = pricingData.filter(p => p.recyclerId !== null);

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
      const selectedNetwork = network || 'Unlocked'; // Default to Unlocked if not specified
      
      const offers = approvedPricing
        .map((pricing) => {
          // Find the storage + network pricing combination
          // First try exact network match, then fall back to Unlocked pricing
          let storagePrice = pricing.storagePricing.find(
            (sp) => sp.storage === storage && sp.network === selectedNetwork
          );
          if (!storagePrice) {
            storagePrice = pricing.storagePricing.find(
              (sp) => sp.storage === storage && (!sp.network || sp.network === 'Unlocked')
            );
          }

          if (!storagePrice) return null;

          // Get the condition price
          const conditionKey = condition.toLowerCase();
          const price = storagePrice.conditions.get(conditionKey);

          if (price === undefined || price === null) return null;

          return {
            recycler: {
              id: pricing.recyclerId._id,
              name: pricing.recyclerId.companyName,
              email: pricing.recyclerId.email,
              phone: pricing.recyclerId.phone,
              city: pricing.recyclerId.city,
              logo: pricing.recyclerId.logo,
              usps: pricing.recyclerId.usps || [],
            },
            price,
            storage,
            condition,
            network: selectedNetwork,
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
          networkOptions: device.networkOptions || [],
        },
        pricing: approvedPricing.map((p) => ({
          recycler: {
            id: p.recyclerId._id,
            name: p.recyclerId.companyName,
            email: p.recyclerId.email,
            phone: p.recyclerId.phone,
            city: p.recyclerId.city,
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
    const [devices, pricing] = await Promise.all([
      Device.find({ status: 'active' }).select('_id').lean(),
      RecyclerDevicePricing.find({ isActive: true })
        .populate({ path: 'recyclerId', match: { status: 'approved' }, select: 'companyName city logo usps' })
        .select('recyclerId deviceId storagePricing')
        .lean(),
    ]);

    const byDevice = new Map(devices.map((device) => [String(device._id), []]));
    pricing.forEach(({ recyclerId, deviceId, storagePricing }) => {
      const prices = byDevice.get(String(deviceId));
      if (!recyclerId || !prices) return; // recycler not approved, or phone no longer listed
      prices.push({
        recycler: {
          id: recyclerId._id,
          name: recyclerId.companyName,
          city: recyclerId.city,
          logo: recyclerId.logo || '',
          usps: recyclerId.usps || [],
        },
        storagePricing: storagePricing.map(({ storage, network, conditions }) => ({ storage, network, conditions })),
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
