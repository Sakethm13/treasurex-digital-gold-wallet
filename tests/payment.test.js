
jest.mock("../src/config/db", () => ({
    getConnection: jest.fn()
}));

const db = require("../src/config/db");
const { paymentCallback } = require("../src/controllers/paymentController");

let connection;

const createResponse = () => {
    const res = {
        status: jest.fn(),
        json: jest.fn()
    };

    res.status.mockReturnValue(res);
    return res;
};

const createRequest = (overrides = {}) => ({
    body: {
        providerEventId: "event-test-001",
        referenceId: "TXN-test-001",
        eventStatus: "SUCCESS",
        eventTimestamp: "2026-12-04T14:00:00.000Z",
        ...overrides
    }
});

const setupConnection = (transactionOverrides = {}) => {
    connection = {
        beginTransaction: jest.fn().mockResolvedValue(),
        execute: jest.fn(),
        commit: jest.fn().mockResolvedValue(),
        rollback: jest.fn().mockResolvedValue(),
        release: jest.fn()
    };

    db.getConnection.mockResolvedValue(connection);

    connection.execute.mockResolvedValueOnce([[
        {
            transaction_id: 1,
            reference_id: "TXN-test-001",
            customer_id: 1,
            transaction_type: "BUY",
            quantity: "0.02000000",
            price_per_gram: "7500.00",
            transaction_status: "PENDING",
            last_provider_event_at: null,
            wallet_id: 1,
            gold_quantity: "0.00100000",
            average_purchase_price: "7500.00",
            wallet_status: "ACTIVE",
            customer_status: "ACTIVE",
            ...transactionOverrides
        }
    ]]);
};

beforeEach(() => {
    jest.clearAllMocks();
});

describe("Payment Callback Controller Tests", () => {

    test("should credit gold when payment succeeds", async () => {
        setupConnection();

        const req = createRequest();
        const res = createResponse();

        await paymentCallback(req, res);

        expect(res.status).toHaveBeenCalledWith(200);

        const response = res.json.mock.calls[0][0];

        expect(response.success).toBe(true);
        expect(response.transactionStatus).toBe("SUCCESS");
        expect(response.goldCredited).toBe("0.02000000");
        expect(response.newWalletBalance).toBe("0.02100000");

        expect(connection.commit).toHaveBeenCalled();
        expect(connection.rollback).not.toHaveBeenCalled();

        // Event insert + wallet update + transaction update
        expect(connection.execute).toHaveBeenCalledTimes(4);
        expect(connection.execute.mock.calls[2][0]).toContain(
            "UPDATE gold_wallets"
        );
        expect(connection.execute.mock.calls[3][0]).toContain(
            "UPDATE gold_transactions"
        );

        expect(connection.release).toHaveBeenCalled();
    });

    test("should not credit gold again for duplicate provider event", async () => {
        setupConnection();

        const duplicateError = new Error("Duplicate event");
        duplicateError.code = "ER_DUP_ENTRY";

        connection.execute.mockRejectedValueOnce(duplicateError);

        const req = createRequest();
        const res = createResponse();

        await paymentCallback(req, res);

        expect(res.status).toHaveBeenCalledWith(200);

        const response = res.json.mock.calls[0][0];

        expect(response.success).toBe(true);
        expect(response.duplicate).toBe(true);

        // Only transaction lookup and event insertion
        expect(connection.execute).toHaveBeenCalledTimes(2);

        expect(connection.commit).not.toHaveBeenCalled();
        expect(connection.rollback).toHaveBeenCalled();
        expect(connection.release).toHaveBeenCalled();
    });

    test("should mark failed payment without crediting gold", async () => {
        setupConnection();

        const req = createRequest({
            providerEventId: "event-failed-001",
            eventStatus: "FAILED"
        });

        const res = createResponse();

        await paymentCallback(req, res);

        expect(res.status).toHaveBeenCalledWith(200);

        const response = res.json.mock.calls[0][0];

        expect(response.success).toBe(true);
        expect(response.transactionStatus).toBe("FAILED");

        // No wallet update should happen
        expect(connection.execute).toHaveBeenCalledTimes(3);
        expect(connection.execute.mock.calls[2][0]).toContain(
            "UPDATE gold_transactions"
        );

        expect(connection.commit).toHaveBeenCalled();
        expect(connection.rollback).not.toHaveBeenCalled();
    });

    test("should ignore an older payment event", async () => {
        setupConnection({
            transaction_status: "SUCCESS",
            last_provider_event_at: "2026-12-04 15:00:00.000"
        });

        const req = createRequest({
            providerEventId: "event-old-001",
            eventTimestamp: "2026-12-04T14:00:00.000Z",
            eventStatus: "FAILED"
        });

        const res = createResponse();

        await paymentCallback(req, res);

        expect(res.status).toHaveBeenCalledWith(200);

        const response = res.json.mock.calls[0][0];

        expect(response.success).toBe(true);
        expect(response.message).toBe(
            "Older or duplicate-timestamp event ignored."
        );
        expect(response.transactionStatus).toBe("SUCCESS");

        // No wallet update or transaction update
        expect(connection.execute).toHaveBeenCalledTimes(2);

        expect(connection.commit).toHaveBeenCalled();
        expect(connection.rollback).not.toHaveBeenCalled();
    });

});
