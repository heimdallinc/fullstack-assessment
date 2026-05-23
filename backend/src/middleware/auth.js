const { ADMIN_TOKEN } = require("../config/env");

/**
 * FIX: Admin routes had zero authentication — any caller could create or
 * modify products without a token. The frontend sends a Bearer token but
 * the backend never validated it.
 *
 * This middleware checks the Authorization header against ADMIN_TOKEN from
 * environment config. A 401 is returned for missing tokens, 403 for wrong ones.
 */
function requireAdmin(req, res, next) {
  if (!ADMIN_TOKEN) {
    // If no token is configured in env, block all access rather than allowing
    // everything — fail closed, not open.
    return res
      .status(503)
      .json({ error: "Admin access is not configured on this server" });
  }

  const authHeader = req.headers["authorization"] || "";
  const [scheme, token] = authHeader.split(" ");

  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ error: "Authorization header required" });
  }

  if (token !== ADMIN_TOKEN) {
    return res.status(403).json({ error: "Invalid admin token" });
  }

  next();
}

module.exports = { requireAdmin };
