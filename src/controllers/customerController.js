
const pool = require("../config/db");

// Register a new customer and automatically create their wallet
const registerCustomer = async (req, res) => {
    const { name, email } = req.body;

    // Validate input
    if (!name || !email) {
        return res.status(400).json({
            success: false,
            message: "Name and email are required"
        });
    }

    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        return res.status(400).json({
            success: false,
            message: "Please provide a valid name and email"
        });
    }

    let connection;

    try {
        connection = await pool.getConnection();

        // Start database transaction
        await connection.beginTransaction();

        // Insert customer
        const [customerResult] = await connection.execute(
            `INSERT INTO customers (name, email)
             VALUES (?, ?)`,
            [cleanName, cleanEmail]
        );

        const customerId = customerResult.insertId;

        // Automatically create gold wallet
        const [walletResult] = await connection.execute(
            `INSERT INTO gold_wallets (customer_id)
             VALUES (?)`,
            [customerId]
        );

        // Commit both operations
        await connection.commit();

        return res.status(201).json({
            success: true,
            message: "Customer registered successfully",
            data: {
                customer: {
                    customerId,
                    name: cleanName,
                    email: cleanEmail,
                    status: "ACTIVE"
                },
                wallet: {
                    walletId: walletResult.insertId,
                    goldQuantity: "0.00000000",
                    status: "ACTIVE"
                }
            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback();
        }

        console.error("Customer registration error:", error.message);

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "A customer with this email already exists"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to register customer"
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
};

module.exports = { registerCustomer };
