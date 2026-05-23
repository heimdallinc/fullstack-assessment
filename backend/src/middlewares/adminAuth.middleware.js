const { ADMIN_TOKEN } = require("../config/env");
const HTTP_STATUS = require("../http/status");

function adminAuth(req, res, next) {
    const authHeader = req.headers.authorization;

    if (authHeader !== `Bearer ${ADMIN_TOKEN}`) {
        return res.status(HTTP_STATUS.UNAUTHORIZED).json({
            error: "Unauthorized User",
        });
    }

    next();
}

module.exports = adminAuth;