
const express = require("express");
const cors = require("cors");

const pool = require("./config/db");
const customerRoutes = require("./routes/customerRoutes");
const goldPriceRoutes = require("./routes/goldPriceRoutes");
const buyGoldRoutes = require("./routes/buyGoldRoutes");
const sellGoldRoutes = require("./routes/sellGoldRoutes");
const walletRoutes = require("./routes/walletRoutes");
const transactionRoutes = require("./routes/transactionRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const app = express();

app.use(cors());
app.use(express.json());

// Home route
app.get("/", (req, res) => {
    res.status(200).json({
        success: true,
        message: "TreasureX Gold Wallet API is running!"
    });
});

// API health check
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        status: "UP"
    });
});

// Database health check
app.get("/api/health/db", async (req, res) => {
    let connection;

    try {
        connection = await pool.getConnection();
        await connection.ping();

        res.status(200).json({
            success: true,
            message: "MySQL connected successfully!"
        });

    } catch (error) {
        console.error("Database connection error:", error.message);

        res.status(500).json({
            success: false,
            message: "Database connection failed"
        });

    } finally {
        if (connection) {
            connection.release();
        }
    }
});

// Customer routes
app.use("/api/customers", customerRoutes);
app.use("/api/gold", goldPriceRoutes);
app.use("/api/gold", buyGoldRoutes);
app.use("/api/gold", sellGoldRoutes);
app.use("/api/wallets", walletRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/payments", paymentRoutes);

module.exports = app;
