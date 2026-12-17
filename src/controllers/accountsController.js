// Monthly accounts for the admin panel and the recycler portal
const mongoose = require('mongoose');
const Settings = require('../models/Settings');
const { HTTP_STATUS } = require('../config/constants');
const { MONTH, feesFor, monthOf, monthOrders, monthlyAccounts } = require('../services/accountsService');

const failed = (res, error, message) => {
  console.error(message, error);
  res.status(HTTP_STATUS.INTERNAL_SERVER_ERROR).json({ success: false, message });
};

const feeSettings = (settings) => {
  const { order, received } = feesFor(monthOf(new Date()), settings.fees);
  return { order, received, showToRecyclers: settings.showFeesToRecyclers };
};

// @desc    Accounts for every recycler, month by month
// @route   GET /api/admin/accounts
// @access  Private/Admin
const getAdminAccounts = async (req, res) => {
  try {
    const [months, settings] = await Promise.all([monthlyAccounts(), Settings.current()]);
    res.status(HTTP_STATUS.OK).json({ success: true, data: { months, fees: feeSettings(settings) } });
  } catch (error) {
    failed(res, error, 'Failed to load the accounts');
  }
};

// @desc    Change the fees from this month on
// @route   PUT /api/admin/accounts/fees
// @access  Private/Admin
const updateFees = async (req, res) => {
  try {
    const order = Number(req.body.order);
    const received = Number(req.body.received);
    if (![order, received].every((fee) => Number.isFinite(fee) && fee >= 0 && fee <= 1000)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: 'Fees must be between £0 and £1,000' });
    }

    const settings = await Settings.current();
    const from = monthOf(new Date());
    const now = feesFor(from, settings.fees);
    if (now.order !== order || now.received !== received) {
      settings.fees = [...settings.fees.filter((fee) => fee.from !== from), { from, order, received }];
    }
    settings.showFeesToRecyclers = Boolean(req.body.showToRecyclers);
    await settings.save();
    res.status(HTTP_STATUS.OK).json({ success: true, data: feeSettings(settings) });
  } catch (error) {
    failed(res, error, 'Failed to save the fees');
  }
};

// @desc    Every order behind one month's numbers
// @route   GET /api/admin/accounts/:month?recyclerId=
// @access  Private/Admin
const getAdminMonth = async (req, res) => {
  try {
    const { month } = req.params;
    const { recyclerId } = req.query;
    if (!MONTH.test(month) || (recyclerId && !mongoose.isValidObjectId(recyclerId))) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: 'Choose a month' });
    }
    res.status(HTTP_STATUS.OK).json({ success: true, data: await monthOrders(month, { recyclerId }) });
  } catch (error) {
    failed(res, error, 'Failed to load the orders for that month');
  }
};

/** Takes the fees out when the admin has not switched them on for partners. */
const withoutFees = ({ fees, feePerOrder, feePerPhone, ...rest }) => rest;

// @desc    The signed-in recycler's own accounts
// @route   GET /api/recycler/accounts
// @access  Private/Recycler
const getRecyclerAccounts = async (req, res) => {
  try {
    const recyclerId = new mongoose.Types.ObjectId(req.user.id);
    const [months, { showFeesToRecyclers }] = await Promise.all([monthlyAccounts({ recyclerId }), Settings.current()]);
    res.status(HTTP_STATUS.OK).json({
      success: true,
      data: {
        showFees: showFeesToRecyclers,
        months: months.map(({ recyclers, ...month }) =>
          showFeesToRecyclers ? month : { ...withoutFees(month), totals: withoutFees(month.totals) }
        ),
      },
    });
  } catch (error) {
    failed(res, error, 'Failed to load your accounts');
  }
};

// @desc    Every order behind one month of the recycler's numbers
// @route   GET /api/recycler/accounts/:month
// @access  Private/Recycler
const getRecyclerMonth = async (req, res) => {
  try {
    const { month } = req.params;
    if (!MONTH.test(month)) {
      return res.status(HTTP_STATUS.BAD_REQUEST).json({ success: false, message: 'Choose a month' });
    }
    const [orders, { showFeesToRecyclers }] = await Promise.all([
      monthOrders(month, { recyclerId: req.user.id }),
      Settings.current(),
    ]);
    res.status(HTTP_STATUS.OK).json({ success: true, data: showFeesToRecyclers ? orders : orders.map(withoutFees) });
  } catch (error) {
    failed(res, error, 'Failed to load the orders for that month');
  }
};

module.exports = { getAdminAccounts, getAdminMonth, getRecyclerAccounts, getRecyclerMonth, updateFees };
