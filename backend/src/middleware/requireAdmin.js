const crypto = require("crypto");
const { ADMIN_TOKEN } = require("../config/env");

function timingSafeEqual(a, b) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

module.exports = function requireAdmin(req, res, next) {
  const header = req.header("Authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!ADMIN_TOKEN) {
    return res.status(500).json({ error: "Admin token not configured" });
  }
  if (!token || !timingSafeEqual(token, ADMIN_TOKEN)) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
};