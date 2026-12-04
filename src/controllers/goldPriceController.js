
const pool = require("../config/db");

// Get the latest gold price
const getGoldPrice = async (req, res) => {
    try {
        const [rows] = await pool.execute(
            `SELECT price_id, price_per_gram, source, effective_from
             FROM gold_prices
             ORDER BY effective_from DESC, price_id DESC
             LIMIT 1`
        );

        if (rows.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Gold price is not available yet"
            });
        }

        return res.status(200).json({
            success: true,
            message: "Latest gold price retrieved successfully",
            data: rows[0]
        });

    } catch (error) {
        console.error("Get gold price error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve gold price"
        });
    }
};

// Update mock gold price
const updateGoldPrice = async (req, res) => {
    const { pricePerGram } = req.body;

    if (
        pricePerGram === undefined ||
        pricePerGram === null ||
        String(pricePerGram).trim() === "" ||
        !/^\d+(\.\d{1,2})?$/.test(String(pricePerGram)) ||
        !Number.isFinite(Number(pricePerGram)) ||
        Number(pricePerGram) <= 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Price per gram must be a positive number with up to 2 decimal places"
        });
    }

    try {
        const [result] = await pool.execute(
            `INSERT INTO gold_prices (price_per_gram, source)
             VALUES (?, 'ADMIN_MOCK')`,
            [String(pricePerGram)]
        );

        return res.status(201).json({
            success: true,
            message: "Gold price updated successfully",
            data: {
                priceId: result.insertId,
                pricePerGram: String(pricePerGram),
                source: "ADMIN_MOCK"
            }
        });

    } catch (error) {
        console.error("Update gold price error:", error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to update gold price"
        });
    }
};

module.exports = {
    getGoldPrice,
    updateGoldPrice
};
