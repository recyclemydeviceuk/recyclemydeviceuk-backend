// Device CRUD
const { HTTP_STATUS, PAGINATION } = require('../../config/constants');
const Device = require('../../models/Device');
const { changeAddress, cleanGallery, cleanSpecs, PAGE_PARTS, phoneSlug, text, tidy, uniqueIds } = require('../../services/pageService');
const { RequestError, route } = require('../../utils/respond');
const { contains } = require('../../utils/search');

// @desc    Get all devices
// @route   GET /api/admin/devices
// @access  Private/Admin
const getAllDevices = async (req, res) => {
  try {
    const page = parseInt(req.query.page) || PAGINATION.DEFAULT_PAGE;
    const limit = parseInt(req.query.limit) || PAGINATION.DEFAULT_LIMIT;
    const skip = (page - 1) * limit;

    const { search, brand, category, status } = req.query;

    // Build filter
    const filter = {};
    if (search) {
      filter.$or = [
        { name: contains(search) },
      ];
    }
    if (brand) filter.brand = brand;
    if (category) filter.category = category;
    if (status) filter.status = status;

    const devices = await Device.find(filter)
      .populate('brand', 'name')
      .sort({ createdAt: -1, _id: -1 })
      .skip(skip)
      .limit(limit);

    const total = await Device.countDocuments(filter);

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: devices,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    console.error('Get All Devices Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch devices',
      error: error.message,
    });
  }
};

// @desc    Get device by ID
// @route   GET /api/admin/devices/:id
// @access  Private/Admin
const getDeviceById = async (req, res) => {
  try {
    const device = await Device.findById(req.params.id).populate('brand', 'name');

    if (!device) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Device not found',
      });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: device,
    });
  } catch (error) {
    console.error('Get Device By ID Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to fetch device',
      error: error.message,
    });
  }
};

const PHONE_RULES = {
  ...PAGE_PARTS,
  description: text,
  gallery: cleanGallery,
  specs: cleanSpecs,
  related: uniqueIds,
};
const PHONE_FIELDS = ['name', 'brand', 'category', 'image', 'images', 'storageOptions', 'conditionOptions', 'networkOptions', 'specifications', 'status'];

const saveDevice = async (device, body) => {
  device.set({
    ...Object.fromEntries(PHONE_FIELDS.filter((key) => body[key] !== undefined).map((key) => [key, body[key]])),
    ...tidy(body, PHONE_RULES),
  });
  // A new phone, or one that is being given another address. Its page keeps its address when only the name changes.
  if (!device.slug || body.slug !== undefined) {
    const slug = await phoneSlug(body.slug || device.slug || device.name, device._id);
    changeAddress(device, 'slug', 'oldSlugs', slug);
  }
  return device.save();
};

// @desc    Create new device
// @route   POST /api/admin/devices
// @access  Private/Admin
const createDevice = route(async (req) => ({
  status: HTTP_STATUS.CREATED,
  message: 'Device created successfully',
  data: await saveDevice(new Device(), req.body),
}), 'Failed to create device');

// @desc    Update device
// @route   PUT /api/admin/devices/:id
// @access  Private/Admin
const updateDevice = route(async (req) => {
  const device = await Device.findById(req.params.id);
  if (!device) throw new RequestError('Device not found', HTTP_STATUS.NOT_FOUND);
  return { message: 'Device updated successfully', data: await saveDevice(device, req.body) };
}, 'Failed to update device');

// @desc    Delete device
// @route   DELETE /api/admin/devices/:id
// @access  Private/Admin
const deleteDevice = async (req, res) => {
  try {
    const device = await Device.findByIdAndDelete(req.params.id);

    if (!device) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Device not found',
      });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Device deleted successfully',
    });
  } catch (error) {
    console.error('Delete Device Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to delete device',
      error: error.message,
    });
  }
};

// @desc    Bulk delete devices
// @route   POST /api/admin/devices/bulk-delete
// @access  Private/Admin
const bulkDeleteDevices = async (req, res) => {
  try {
    const { deviceIds } = req.body;

    if (!deviceIds || !Array.isArray(deviceIds) || deviceIds.length === 0) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Device IDs are required',
      });
    }

    const result = await Device.deleteMany({ _id: { $in: deviceIds } });

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: `${result.deletedCount} devices deleted successfully`,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    console.error('Bulk Delete Devices Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to delete devices',
      error: error.message,
    });
  }
};

// @desc    Update device status
// @route   PATCH /api/admin/devices/:id/status
// @access  Private/Admin
const updateDeviceStatus = async (req, res) => {
  try {
    const { status } = req.body;

    if (!status) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({
        success: false,
        message: 'Status is required',
      });
    }

    const device = await Device.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    );

    if (!device) {
      return res.status(HTTP_STATUS.NOT_FOUND).json({
        success: false,
        message: 'Device not found',
      });
    }

    res.status(HTTP_STATUS.OK).json({
      success: true,
      message: 'Device status updated successfully',
      data: device,
    });
  } catch (error) {
    console.error('Update Device Status Error:', error);
    res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({
      success: false,
      message: 'Failed to update device status',
      error: error.message,
    });
  }
};

module.exports = {
  getAllDevices,
  getDeviceById,
  createDevice,
  updateDevice,
  deleteDevice,
  bulkDeleteDevices,
  updateDeviceStatus,
};
