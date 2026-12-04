
const express = require("express");
const router = express.Router();

const { buyGold } = require("../controllers/buyGoldController");

router.post("/buy", buyGold);

module.exports = router;
