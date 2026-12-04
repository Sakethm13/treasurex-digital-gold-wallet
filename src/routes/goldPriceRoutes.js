
const express = require("express");
const router = express.Router();

const {
    getGoldPrice,
    updateGoldPrice
} = require("../controllers/goldPriceController");

router.get("/price", getGoldPrice);
router.post("/price", updateGoldPrice);

module.exports = router;
