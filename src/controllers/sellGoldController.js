
const pool = require("../config/db");
const Decimal = require("decimal.js");
const crypto = require("crypto");

const sellGold = async (req, res) => {
    const { customerId, quantityGrams } = req.body;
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

    // 2. Validate quantity
    if (
        quantityGrams === undefined ||
        !/^\d+(\.\d{1,8})?$/.test(String(quantityGrams)) ||
        new Decimal(quantityGrams).lte(0)
    ) {
        return res.status(400).json({
            success: false,
            message: "quantityGrams must be a positive number with up to 8 decimal places"
        });
    }

    // 3. Validate idempotency key
    if (
        !idempotencyKey ||
        typeof idempotencyKey !== "string" ||
        idempotencyKey.trim().length === 0 ||
        idempotencyKey.length > 150
    ) {
        return res.status(400).json({
            success: false,
            message: "A valid Idempotency-Key header is required"
        });
    }

    const normalizedCustomerId = Number(customerId);
    const normalizedQuantity = new Decimal(quantityGrams).toFixed(8);

    // Create a unique hash for this exact SELL request
    const requestHash = crypto
        .createHash("sha256")
        .update(
            `${normalizedCustomerId}|SELL|${normalizedQuantity}`
        )
        .digest("hex");

    const connection = await pool.getConnection();
    let transactionStarted = false;

    try {
        await connection.beginTransaction();
        transactionStarted = true;

        // 4. Check existing idempotency key
        const [existingTransactions] = await connection.execute(
            `SELECT transaction_id, reference_id, customer_id,
                    transaction_type, quantity, amount, status,
                    request_hash
             FROM gold_transactions
             WHERE idempotency_key = ?`,
            [idempotencyKey]
        );

        if (existingTransactions.length > 0) {
            const existing = existingTransactions[0];

            await connection.rollback();
            transactionStarted = false;

            // Check legacy records that don't have request_hash
            let sameRequest;

            if (existing.request_hash) {
                sameRequest =
                    existing.request_hash === requestHash;
            } else {
                sameRequest =
                    Number(existing.customer_id) === normalizedCustomerId &&
                    existing.transaction_type === "SELL" &&
                    new Decimal(existing.quantity).eq(normalizedQuantity);
            }

            if (!sameRequest) {
                return res.status(409).json({
                    success: false,
                    message: "Idempotency key cannot be reused with different sell details"
                });
            }

            return res.status(200).json({
                success: true,
                message: "This sell request was already processed",
                data: {
                    transactionId: existing.transaction_id,
                    referenceId: existing.reference_id,
                    customerId: existing.customer_id,
                    transactionType: existing.transaction_type,
                    quantity: existing.quantity,
                    amount: existing.amount,
                    status: existing.status
                }
            });
        }

        // 5. Lock wallet
        const [wallets] = await connection.execute(
            `SELECT wallet_id, customer_id, gold_quantity,
                    average_purchase_price, status
             FROM gold_wallets
             WHERE customer_id = ?
             FOR UPDATE`,
            [normalizedCustomerId]
        );

        if (wallets.length === 0) {
            throw new Error("WALLET_NOT_FOUND");
        }

        const wallet = wallets[0];

        if (wallet.status !== "ACTIVE") {
            throw new Error("WALLET_INACTIVE");
        }

        // 6. Check customer status
        const [customers] = await connection.execute(
            `SELECT status
             FROM customers
             WHERE customer_id = ?`,
            [normalizedCustomerId]
        );

        if (
            customers.length === 0 ||
            customers[0].status !== "ACTIVE"
        ) {
            throw new Error("CUSTOMER_INACTIVE");
        }

        // 7. Check sufficient gold balance
        const availableGold = new Decimal(wallet.gold_quantity);
        const sellQuantity = new Decimal(normalizedQuantity);

        if (sellQuantity.gt(availableGold)) {
            throw new Error("INSUFFICIENT_GOLD");
        }

        // 8. Get latest gold price
        const [prices] = await connection.execute(
            `SELECT price_per_gram
             FROM gold_prices
             ORDER BY effective_from DESC, price_id DESC
             LIMIT 1`
        );

        if (prices.length === 0) {
            throw new Error("GOLD_PRICE_NOT_FOUND");
        }

        const pricePerGram = new Decimal(
            prices[0].price_per_gram
        );

        // 9. Calculate selling amount
        const amount = sellQuantity
            .mul(pricePerGram)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        if (amount.lte(0)) {
            throw new Error("INVALID_SELL_AMOUNT");
        }

        // 10. Calculate remaining gold
        const remainingGold = availableGold.minus(sellQuantity);

        const remainingAveragePrice = remainingGold.isZero()
            ? new Decimal(0)
            : new Decimal(wallet.average_purchase_price);

        // 11. Create transaction
        const referenceId = `TXN-${crypto.randomUUID()}`;

        const [result] = await connection.execute(
            `INSERT INTO gold_transactions
             (
                reference_id,
                idempotency_key,
                customer_id,
                transaction_type,
                quantity,
                price_per_gram,
                amount,
                status,
                request_hash
             )
             VALUES (?, ?, ?, 'SELL', ?, ?, ?, 'SUCCESS', ?)`,
            [
                referenceId,
                idempotencyKey,
                normalizedCustomerId,
                sellQuantity.toFixed(8),
                pricePerGram.toFixed(2),
                amount.toFixed(2),
                requestHash
            ]
        );

        // 12. Update wallet
        await connection.execute(
            `UPDATE gold_wallets
             SET gold_quantity = ?,
                 average_purchase_price = ?
             WHERE customer_id = ?`,
            [
                remainingGold.toFixed(8),
                remainingAveragePrice.toFixed(2),
                normalizedCustomerId
            ]
        );

        // 13. Commit transaction
        await connection.commit();
        transactionStarted = false;

        return res.status(201).json({
            success: true,
            message: "Gold sold successfully",
            data: {
                transactionId: result.insertId,
                referenceId,
                customerId: normalizedCustomerId,
                quantitySold: sellQuantity.toFixed(8),
                pricePerGram: pricePerGram.toFixed(2),
                amountReceived: amount.toFixed(2),
                remainingGold: remainingGold.toFixed(8),
                status: "SUCCESS"
            }
        });

    } catch (error) {
        if (transactionStarted) {
            await connection.rollback();
            transactionStarted = false;
        }

        const errors = {
            WALLET_NOT_FOUND: [404, "Gold wallet not found"],
            WALLET_INACTIVE: [403, "Gold wallet is not active"],
            CUSTOMER_INACTIVE: [403, "Customer is not active"],
            INSUFFICIENT_GOLD: [400, "Insufficient gold balance"],
            GOLD_PRICE_NOT_FOUND: [404, "Gold price is not available"],
            INVALID_SELL_AMOUNT: [400, "Selling amount is too small"]
        };

        const knownError = errors[error.message];

        if (knownError) {
            return res.status(knownError[0]).json({
                success: false,
                message: knownError[1]
            });
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "This request has already been processed"
            });
        }

        console.error("Sell Gold Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to process gold sale"
        });

    } finally {
        connection.release();
    }
};

module.exports = { sellGold };
