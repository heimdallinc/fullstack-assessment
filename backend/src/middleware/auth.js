const crypto = require("crypto");
const { ADMIN_TOKEN } = require("../config/env");

function timingSafeStringEqual(received, expected) {
  if (!received || !expected) return false;

  const receivedBuffer = Buffer.from(received);
  const expectedBuffer = Buffer.from(expected);

  return (
    receivedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(receivedBuffer, expectedBuffer)
  );
}

function requireAdmin(req, res, next) {
  const header = req.header("Authorization") || "";
  const [scheme, token] = header.split(" ");

  // Keep admin checks server-side; frontend env/localStorage values are only hints, not trust boundaries.
  if (scheme !== "Bearer" || !timingSafeStringEqual(token, ADMIN_TOKEN)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  next();
}

module.exports = {
  requireAdmin,
};
