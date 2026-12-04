
const express = require("express");
const router = express.Router();

const {
    getTransactionHistory
} = require("../controllers/transactionController");

router.get("/:customerId", getTransactionHistory);

module.exports = router;
