// Shared replies for the simpler admin endpoints
const { HTTP_STATUS } = require('../config/constants');

/** An error whose message is safe, and useful, to show to the person who made the request. */
class RequestError extends Error {
  constructor(message, status = HTTP_STATUS.BAD_REQUEST) {
    super(message);
    this.status = status;
  }
}

const messageFor = (error) => {
  if (error.code === 11000) return 'That name is already being used';
  if (error.name === 'ValidationError') return Object.values(error.errors)[0].message;
  return error.message;
};

/**
 * Turns `async (req) => data` into a route handler. A RequestError, a missing field or a duplicate name is sent back
 * as a message the panel can show. Anything else is logged and answered with `failure`.
 */
const route = (work, failure = 'Something went wrong. Please try again.') => async (req, res) => {
  try {
    const { status = HTTP_STATUS.OK, ...body } = (await work(req)) || {};
    res.status(status).json({ success: true, ...body });
  } catch (error) {
    const known = error instanceof RequestError || error.code === 11000 || ['ValidationError', 'CastError'].includes(error.name);
    if (!known) console.error(failure, error);
    res
      .status(known ? error.status || HTTP_STATUS.BAD_REQUEST : HTTP_STATUS.INTERNAL_SERVER_ERROR)
      .json({ success: false, message: known ? messageFor(error) : failure });
  }
};

module.exports = { RequestError, route };
