const HTTP_STATUS = require('../http/status');

function errorHandler(error, req, res, _next) {
  console.error('Request failed', error.message);
  const status = error.status || HTTP_STATUS.INTERNAL_SERVER_ERROR;
  res.status(status).json({
    error: error.message || 'Internal server error',
  });
}

module.exports = errorHandler;
