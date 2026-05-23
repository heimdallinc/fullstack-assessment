const cors = require('cors');
const { FRONTEND_ORIGIN } = require('../config/env');

module.exports = cors({
  origin: FRONTEND_ORIGIN,
  credentials: true,
});
