
const request = require("supertest");

// Mock database so tests never connect to the real MySQL database
jest.mock("../src/config/db", () => ({
    getConnection: jest.fn()
}));

const app = require("../src/app");

describe("TreasureX Gold Wallet API", () => {

    test("GET / should return API running message", async () => {
        const response = await request(app).get("/");

        expect(response.statusCode).toBe(200);
        expect(response.body.success).toBe(true);
        expect(response.body.message).toBe(
            "TreasureX Gold Wallet API is running!"
        );
    });

    test("GET /api/health should return UP status", async () => {
        const response = await request(app).get("/api/health");

        expect(response.statusCode).toBe(200);
        expect(response.body.success).toBe(true);
        expect(response.body.status).toBe("UP");
    });

});
