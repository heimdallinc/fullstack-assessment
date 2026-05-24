const request = require("supertest");
const app = require("../app"); // Your Express app
const { ADMIN_TOKEN } = require("../config/env");
const productsRepository = require("../repositories/productsRepository");

describe("Admin Routes Authentication", () => {
    it("should return 401 Unauthorized if no valid token is provided", async () => {
        // Attempt to hit the admin endpoint with NO authorization header
        const res = await request(app).post("/admin/products").send({
            sku: "HACK-001",
            name: "Hacked Product",
            price: 1,
            stock: 100,
        });

        // Assertion: The request must be blocked
        expect(res.status).toBe(401);
        expect(res.body.error).toMatch(/Unauthorized/);
    });

    it("should allow access if the correct Bearer token is provided", async () => {
        // Mock the DB call so we don't actually write a fake product to PostgreSQL
        const createSpy = jest.spyOn(productsRepository, "createProduct").mockResolvedValue({
            id: 999,
            sku: "TEST-001",
            name: "Test Product",
        });

        // Attempt to hit the endpoint WITH the correct authorization header
        const res = await request(app)
            .post("/admin/products")
            .set("Authorization", `Bearer ${ADMIN_TOKEN}`) // Sending the token!
            .send({
                sku: "TEST-001",
                name: "Test Product",
                price: 10,
                stock: 5,
            });

        // Assertion: The request passes middleware and returns 201 Created
        expect(res.status).toBe(201);

        // Cleanup
        createSpy.mockRestore();
    });
});