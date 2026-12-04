
const pool = require("../config/db");

const getTransactionHistory = async (req, res) => {
    try {
        const { customerId } = req.params;

        // 1. Validate customer ID
        if (!/^[1-9]\d*$/.test(customerId)) {
            return res.status(400).json({
                success: false,
                message: "A valid customer ID is required"
            });
        }

        // 2. Check whether customer exists
        const [customers] = await pool.execute(
            `SELECT customer_id, name
             FROM customers
             WHERE customer_id = ?`,
            [customerId]
        );

        if (customers.length === 0) {
            return res.status(404).json({
                success: false,
                message: "Customer not found"
            });
        }

        // 3. Fetch all transactions for this customer
        const [transactions] = await pool.execute(
            `SELECT
                transaction_id,
                reference_id,
                customer_id,
                transaction_type,
                quantity,
                price_per_gram,
                amount,
                status,
                created_at
             FROM gold_transactions
             WHERE customer_id = ?
             ORDER BY created_at DESC, transaction_id DESC`,
            [customerId]
        );

        // 4. Return transaction history
        return res.status(200).json({
            success: true,
            message: "Transaction history retrieved successfully",
            data: {
                customer: {
                    customerId: customers[0].customer_id,
                    name: customers[0].name
                },
                totalTransactions: transactions.length,
                transactions
            }
        });

    } catch (error) {
        console.error("Transaction History Error:", error);

        return res.status(500).json({
            success: false,
            message: "Failed to retrieve transaction history"
        });
    }
};

module.exports = { getTransactionHistory };
