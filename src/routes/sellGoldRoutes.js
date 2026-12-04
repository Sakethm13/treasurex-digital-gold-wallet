
const express = require("express");
const router = express.Router();

const { sellGold } = require("../controllers/sellGoldController");

router.post("/sell", sellGold);

module.exports = router;
