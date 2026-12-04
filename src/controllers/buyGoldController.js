
const pool = require("../config/db");
const Decimal = require("decimal.js");
const crypto = require("crypto");

const buyGold = async (req, res) => {
    const { customerId, amountInr, quantityGrams } = req.body;
    const idempotencyKey = req.headers["idempotency-key"];

    // 1. Validate customer ID
    if (
        !Number.isSafeInteger(Number(customerId)) ||
        Number(customerId) <= 0
    ) {
        return res.status(400).json({
            success: false,
            message: "A valid customerId is required"
        });
    }

    // 2. Validate idempotency key
    if (
        typeof idempotencyKey !== "string" ||
        !idempotencyKey.trim() ||
        idempotencyKey.length > 150
    ) {
        return res.status(400).json({
            success: false,
            message: "A valid Idempotency-Key header is required"
        });
    }

    // 3. Customer must provide exactly one purchase option
    const hasAmount = amountInr !== undefined;
    const hasQuantity = quantityGrams !== undefined;

    if (hasAmount === hasQuantity) {
        return res.status(400).json({
            success: false,
            message: "Provide either amountInr or quantityGrams, not both"
        });
    }

    const inputValue = hasAmount ? amountInr : quantityGrams;

    const pattern = hasAmount
        ? /^\d+(\.\d{1,2})?$/
        : /^\d+(\.\d{1,8})?$/;

    if (
        inputValue === null ||
        typeof inputValue === "boolean" ||
        !pattern.test(String(inputValue)) ||
        !Number.isFinite(Number(inputValue)) ||
        Number(inputValue) <= 0
    ) {
        return res.status(400).json({
            success: false,
            message: hasAmount
                ? "amountInr must be positive with up to 2 decimal places"
                : "quantityGrams must be positive with up to 8 decimal places"
        });
    }

    // 4. Generate a hash of the original request
    const normalizedInput = new Decimal(String(inputValue))
        .toFixed(hasAmount ? 2 : 8);

    const requestHash = crypto
        .createHash("sha256")
        .update(JSON.stringify({
            customerId: Number(customerId),
            type: "BUY",
            inputType: hasAmount ? "amountInr" : "quantityGrams",
            inputValue: normalizedInput
        }))
        .digest("hex");

    let connection;
    let transactionStarted = false;

    try {
        connection = await pool.getConnection();

        await connection.beginTransaction();
        transactionStarted = true;

        // 5. Check for an existing request
        const [existingTransactions] = await connection.execute(
            `SELECT transaction_id, reference_id, customer_id,
                    quantity, price_per_gram, amount, status,
                    request_hash
             FROM gold_transactions
             WHERE idempotency_key = ?
             LIMIT 1`,
            [idempotencyKey]
        );

        if (existingTransactions.length > 0) {
            const existing = existingTransactions[0];

            await connection.rollback();
            transactionStarted = false;

            if (Number(existing.customer_id) !== Number(customerId)) {
                return res.status(409).json({
                    success: false,
                    message: "Idempotency key was used for another customer"
                });
            }

            if (
                existing.request_hash &&
                existing.request_hash !== requestHash
            ) {
                return res.status(409).json({
                    success: false,
                    message: "Idempotency key cannot be reused with different purchase details"
                });
            }

            return res.status(200).json({
                success: true,
                message: "This purchase request was already received",
                data: existing
            });
        }

        // 6. Lock and validate customer wallet
        const [wallets] = await connection.execute(
            `SELECT wallet_id, status
             FROM gold_wallets
             WHERE customer_id = ?
             FOR UPDATE`,
            [customerId]
        );

        if (wallets.length === 0) {
            throw new Error("WALLET_NOT_FOUND");
        }

        if (wallets[0].status !== "ACTIVE") {
            throw new Error("WALLET_INACTIVE");
        }

        // 7. Validate customer
        const [customers] = await connection.execute(
            `SELECT status
             FROM customers
             WHERE customer_id = ?`,
            [customerId]
        );

        if (
            customers.length === 0 ||
            customers[0].status !== "ACTIVE"
        ) {
            throw new Error("CUSTOMER_INACTIVE");
        }

        // 8. Retrieve latest gold price
        const [prices] = await connection.execute(
            `SELECT price_per_gram
             FROM gold_prices
             ORDER BY effective_from DESC, price_id DESC
             LIMIT 1`
        );

        if (prices.length === 0) {
            throw new Error("GOLD_PRICE_NOT_FOUND");
        }

        const price = new Decimal(prices[0].price_per_gram);

        let quantity;
        let amount;

        if (hasAmount) {
            amount = new Decimal(String(amountInr));

            quantity = amount.div(price).toDecimalPlaces(
                8,
                Decimal.ROUND_DOWN
            );
        } else {
            quantity = new Decimal(String(quantityGrams));

            amount = quantity.mul(price).toDecimalPlaces(
                2,
                Decimal.ROUND_HALF_UP
            );
        }

        if (quantity.lte(0) || amount.lte(0)) {
            throw new Error("INVALID_PURCHASE_VALUE");
        }

        const referenceId = `TXN-${crypto.randomUUID()}`;

        // 9. Create PENDING transaction
        // Do NOT update wallet until payment succeeds.
        const [transactionResult] = await connection.execute(
            `INSERT INTO gold_transactions
             (reference_id, idempotency_key, request_hash,
              customer_id, transaction_type, quantity,
              price_per_gram, amount, status)
             VALUES (?, ?, ?, ?, 'BUY', ?, ?, ?, 'PENDING')`,
            [
                referenceId,
                idempotencyKey,
                requestHash,
                customerId,
                quantity.toFixed(8),
                price.toFixed(2),
                amount.toFixed(2)
            ]
        );

        await connection.commit();
        transactionStarted = false;

        // 10. Inform customer that payment is pending
        return res.status(202).json({
            success: true,
            message: "Gold purchase initiated. Awaiting payment confirmation.",
            data: {
                transactionId: transactionResult.insertId,
                referenceId,
                customerId: Number(customerId),
                quantityGrams: quantity.toFixed(8),
                pricePerGram: price.toFixed(2),
                amountInr: amount.toFixed(2),
                transactionType: "BUY",
                status: "PENDING",
                paymentStatus: "AWAITING_CONFIRMATION"
            }
        });

    } catch (error) {
        if (connection && transactionStarted) {
            await connection.rollback();
        }

        const errors = {
            WALLET_NOT_FOUND: [404, "Customer wallet not found"],
            WALLET_INACTIVE: [403, "Wallet is not active"],
            CUSTOMER_INACTIVE: [403, "Customer is not active"],
            GOLD_PRICE_NOT_FOUND: [404, "Gold price is not available"],
            INVALID_PURCHASE_VALUE: [400, "Purchase value is too small"]
        };

        if (errors[error.message]) {
            const [status, message] = errors[error.message];

            return res.status(status).json({
                success: false,
                message
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This purchase request has already been received"
            });
        }

        console.error("Buy gold error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to initiate gold purchase"
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
};

module.exports = { buyGold };
