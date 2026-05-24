const { ADMIN_TOKEN } = require("../config/env");

 const requireAdmin = (req, res, next) => {
  const token = req.headers["x-admin-token"];

  if (token !== ADMIN_TOKEN) {
    return res.status(401).json({
      error: "Unauthorized",
    });
  }

  next();
}

module.exports = {
  requireAdmin
}
