
jest.mock("../src/config/db", () => ({
    getConnection: jest.fn()
}));

const pool = require("../src/config/db");
const { buyGold } = require("../src/controllers/buyGoldController");
const { sellGold } = require("../src/controllers/sellGoldController");

let connection;

const createResponse = () => {
    const res = {
        status: jest.fn(),
        json: jest.fn()
    };

    res.status.mockReturnValue(res);
    return res;
};

const createRequest = (body = {}, headers = {}) => ({
    body,
    headers
});

const setupConnection = () => {
    connection = {
        beginTransaction: jest.fn().mockResolvedValue(),
        execute: jest.fn(),
        commit: jest.fn().mockResolvedValue(),
        rollback: jest.fn().mockResolvedValue(),
        release: jest.fn()
    };

    pool.getConnection.mockResolvedValue(connection);
};

beforeEach(() => {
    jest.clearAllMocks();
});

describe("BUY Gold Controller Tests", () => {

    test("should reject BUY when customerId is invalid", async () => {
        const req = createRequest(
            { customerId: 0, amountInr: "100" },
            { "idempotency-key": "buy-test-001" }
        );

        const res = createResponse();

        await buyGold(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json.mock.calls[0][0].success).toBe(false);
        expect(pool.getConnection).not.toHaveBeenCalled();
    });

    test("should reject BUY when both amount and quantity are provided", async () => {
        const req = createRequest(
            {
                customerId: 1,
                amountInr: "100",
                quantityGrams: "0.01"
            },
            { "idempotency-key": "buy-test-002" }
        );

        const res = createResponse();

        await buyGold(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(pool.getConnection).not.toHaveBeenCalled();
    });

    test("should create a PENDING BUY transaction successfully", async () => {
        setupConnection();

        connection.execute
            .mockResolvedValueOnce([[]]) // Existing transaction
            .mockResolvedValueOnce([[{ wallet_id: 1, status: "ACTIVE" }]])
            .mockResolvedValueOnce([[{ status: "ACTIVE" }]])
            .mockResolvedValueOnce([[{ price_per_gram: "7500.00" }]])
            .mockResolvedValueOnce([{ insertId: 101 }]);

        const req = createRequest(
            {
                customerId: 1,
                amountInr: "150"
            },
            { "idempotency-key": "buy-test-003" }
        );

        const res = createResponse();

        await buyGold(req, res);

        expect(res.status).toHaveBeenCalledWith(202);

        const responseBody = res.json.mock.calls[0][0];

        expect(responseBody.success).toBe(true);
        expect(responseBody.data.status).toBe("PENDING");
        expect(responseBody.data.quantityGrams).toBe("0.02000000");

        expect(connection.commit).toHaveBeenCalled();
        expect(connection.release).toHaveBeenCalled();
    });

});

describe("SELL Gold Controller Tests", () => {

    test("should reject SELL when quantity is zero", async () => {
        const req = createRequest(
            {
                customerId: 1,
                quantityGrams: "0"
            },
            { "idempotency-key": "sell-test-001" }
        );

        const res = createResponse();

        await sellGold(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(pool.getConnection).not.toHaveBeenCalled();
    });

    test("should reject SELL when idempotency key is missing", async () => {
        const req = createRequest({
            customerId: 1,
            quantityGrams: "0.001"
        });

        const res = createResponse();

        await sellGold(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(pool.getConnection).not.toHaveBeenCalled();
    });

    test("should reject SELL when gold balance is insufficient", async () => {
        setupConnection();

        connection.execute
            .mockResolvedValueOnce([[]]) // Existing transaction
            .mockResolvedValueOnce([[
                {
                    wallet_id: 1,
                    customer_id: 1,
                    gold_quantity: "0.01000000",
                    average_purchase_price: "7500.00",
                    status: "ACTIVE"
                }
            ]])
            .mockResolvedValueOnce([[{ status: "ACTIVE" }]]);

        const req = createRequest(
            {
                customerId: 1,
                quantityGrams: "0.50000000"
            },
            { "idempotency-key": "sell-test-002" }
        );

        const res = createResponse();

        await sellGold(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json.mock.calls[0][0].message).toBe(
            "Insufficient gold balance"
        );

        expect(connection.rollback).toHaveBeenCalled();
        expect(connection.commit).not.toHaveBeenCalled();
        expect(connection.release).toHaveBeenCalled();
    });

    test("should sell gold successfully and update wallet", async () => {
        setupConnection();

        connection.execute
            .mockResolvedValueOnce([[]]) // Existing transaction
            .mockResolvedValueOnce([[
                {
                    wallet_id: 1,
                    customer_id: 1,
                    gold_quantity: "0.02000000",
                    average_purchase_price: "7500.00",
                    status: "ACTIVE"
                }
            ]])
            .mockResolvedValueOnce([[{ status: "ACTIVE" }]])
            .mockResolvedValueOnce([[{ price_per_gram: "7500.00" }]])
            .mockResolvedValueOnce([{ insertId: 102 }])
            .mockResolvedValueOnce([{ affectedRows: 1 }]);

        const req = createRequest(
            {
                customerId: 1,
                quantityGrams: "0.00100000"
            },
            { "idempotency-key": "sell-test-003" }
        );

        const res = createResponse();

        await sellGold(req, res);

        expect(res.status).toHaveBeenCalledWith(201);

        const responseBody = res.json.mock.calls[0][0];

        expect(responseBody.success).toBe(true);
        expect(responseBody.data.status).toBe("SUCCESS");
        expect(responseBody.data.amountReceived).toBe("7.50");
        expect(responseBody.data.remainingGold).toBe("0.01900000");

        expect(connection.commit).toHaveBeenCalled();
        expect(connection.release).toHaveBeenCalled();

        // Verify that the wallet UPDATE query was executed
        expect(connection.execute).toHaveBeenCalledTimes(6);
        expect(connection.execute.mock.calls[5][0]).toContain(
            "UPDATE gold_wallets"
        );
    });

});
