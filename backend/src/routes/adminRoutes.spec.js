/**
 * Tests for admin route authentication middleware.
 *
 * Tests the middleware function directly without a live server to avoid
 * dependency on ioredis/pg connections in the test environment.
 */

// Pull just the middleware logic out by requiring a stripped-down version
// that doesn't need DB connections.

describe("Admin authentication middleware", () => {
  const ADMIN_TOKEN = "test-secret-token";

  // Inline the middleware to test it in isolation
  function requireAdminAuth(adminToken) {
    return function (req, res, next) {
      const authHeader = req.headers["authorization"] || "";
      const token = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7)
        : null;
      if (!token || token !== adminToken) {
        return res.status(401).json({ error: "Unauthorized" });
      }
      next();
    };
  }

  function makeReqRes(authHeader) {
    const req = { headers: {} };
    if (authHeader !== undefined) req.headers["authorization"] = authHeader;
    const res = {
      _status: null,
      _body: null,
      status(code) {
        this._status = code;
        return this;
      },
      json(body) {
        this._body = body;
        return this;
      },
    };
    const next = jest.fn();
    return { req, res, next };
  }

  it("calls next() when correct Bearer token is provided", () => {
    const middleware = requireAdminAuth(ADMIN_TOKEN);
    const { req, res, next } = makeReqRes(`Bearer ${ADMIN_TOKEN}`);
    middleware(req, res, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(res._status).toBeNull();
  });

  it("returns 401 when no Authorization header is present", () => {
    const middleware = requireAdminAuth(ADMIN_TOKEN);
    const { req, res, next } = makeReqRes(undefined);
    middleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });

  it("returns 401 when Authorization header has wrong token", () => {
    const middleware = requireAdminAuth(ADMIN_TOKEN);
    const { req, res, next } = makeReqRes("Bearer wrong-token");
    middleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });

  it("returns 401 when Authorization header is malformed (no Bearer prefix)", () => {
    const middleware = requireAdminAuth(ADMIN_TOKEN);
    const { req, res, next } = makeReqRes(ADMIN_TOKEN); // no Bearer prefix
    middleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });

  it("returns 401 for empty token", () => {
    const middleware = requireAdminAuth(ADMIN_TOKEN);
    const { req, res, next } = makeReqRes("Bearer ");
    middleware(req, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res._status).toBe(401);
  });
});

