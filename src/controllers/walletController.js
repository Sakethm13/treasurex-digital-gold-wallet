
const pool = require("../config/db");
const Decimal = require("decimal.js");

const getWalletDetails = async (req, res) => {
    try {
        const { customerId } = req.params;

        // 1. Validate customer ID
        if (!/^[1-9]\d*$/.test(customerId)) {
            return res.status(400).json({
                success: false,
                message: "A valid customer ID is required"
            });
        }

        // 2. Fetch customer and wallet details
        const [wallets] = await pool.execute(
            `SELECT
                c.customer_id,
                c.name,
                c.email,
                c.status AS customer_status,
                w.wallet_id,
                w.gold_quantity,
                w.average_purchase_price,
                w.status AS wallet_status
             FROM customers c
             INNER JOIN gold_wallets w
                ON c.customer_id = w.customer_id
             WHERE c.customer_id = ?`,
            [customerId]
        );

        if (wallets.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Customer or wallet not found"
            });
        }

        const wallet = wallets[0];

        // 3. Fetch latest gold price
        const [prices] = await pool.execute(
            `SELECT price_per_gram, effective_from
             FROM gold_prices
             ORDER BY effective_from DESC, price_id DESC
             LIMIT 1`
        );

        if (prices.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Gold price is not available"
            });
        }

        // 4. Calculate portfolio values using Decimal
        const quantity = new Decimal(wallet.gold_quantity);
        const averagePrice = new Decimal(wallet.average_purchase_price);
        const currentPrice = new Decimal(prices[0].price_per_gram);

        const investedValue = quantity
            .mul(averagePrice)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        const currentValuation = quantity
            .mul(currentPrice)
            .toDecimalPlaces(2, Decimal.ROUND_HALF_UP);

        const unrealizedProfitLoss = currentValuation.minus(investedValue);

        let returnPercentage = 0;

        if (investedValue.gt(0)) {
            returnPercentage = unrealizedProfitLoss
                .div(investedValue)
                .mul(100)
                .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
                .toNumber();
        }

        // 5. Send response
        return res.status(200).json({
            success: true,
            message: "Wallet details retrieved successfully",
            data: {
                customer: {
                    customerId: wallet.customer_id,
                    name: wallet.name,
                    email: wallet.email,
                    status: wallet.customer_status
                },
                wallet: {
                    walletId: wallet.wallet_id,
                    status: wallet.wallet_status,
                    goldQuantityGrams: quantity.toFixed(8),
                    averagePurchasePricePerGram: averagePrice.toFixed(2),
                    currentGoldPricePerGram: currentPrice.toFixed(2),
                    investedValue: investedValue.toFixed(2),
                    currentValuation: currentValuation.toFixed(2),
                    unrealizedProfitLoss: unrealizedProfitLoss.toFixed(2),
                    returnPercentage,
                    goldPriceLastUpdated: prices[0].effective_from
                }
            }
        });

    } catch (error) {
        console.error("Wallet Details Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve wallet details"
        });
    }
};

module.exports = { getWalletDetails };
