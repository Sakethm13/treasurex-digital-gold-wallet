const db = require("../config/db");
const Decimal = require("decimal.js");

// Convert an ISO timestamp into UTC MySQL DATETIME(3) format.
function toMySQLDateTime(date) {
  return date.toISOString().slice(0, 23).replace("T", " ");
}

// MySQL DATETIME values are stored as UTC by this API.
function parseMySQLDateTime(value) {
  if (!value) return null;

  if (value instanceof Date) {
    return value;
  }

  return new Date(`${String(value).replace(" ", "T")}Z`);
}

const paymentCallback = async (req, res) => {
  let connection;
  let transactionStarted = false;

  try {
    const {
      providerEventId,
      referenceId,
      eventStatus,
      eventTimestamp,
    } = req.body;

    // 1. Validate callback data
    if (
      !providerEventId ||
      !referenceId ||
      !eventStatus ||
      !eventTimestamp
    ) {
      return res.status(400).json({
        success: false,
        message:
          "providerEventId, referenceId, eventStatus and eventTimestamp are required.",
      });
    }

    if (!["SUCCESS", "FAILED"].includes(eventStatus)) {
      return res.status(400).json({
        success: false,
        message: "eventStatus must be SUCCESS or FAILED.",
      });
    }

    const parsedTimestamp = new Date(eventTimestamp);

    if (Number.isNaN(parsedTimestamp.getTime())) {
      return res.status(400).json({
        success: false,
        message: "Invalid eventTimestamp. Provide a valid ISO timestamp.",
      });
    }

    const mysqlTimestamp = toMySQLDateTime(parsedTimestamp);

    connection = await db.getConnection();
    await connection.beginTransaction();
    transactionStarted = true;

    // 2. Lock the transaction and its wallet.
    // This prevents two callbacks from crediting the same purchase together.
    const [transactions] = await connection.execute(
      `SELECT
          gt.transaction_id,
          gt.reference_id,
          gt.customer_id,
          gt.transaction_type,
          gt.quantity,
          gt.price_per_gram,
          gt.status AS transaction_status,
          gt.last_provider_event_at,
          gw.wallet_id,
          gw.gold_quantity,
          gw.average_purchase_price,
          gw.status AS wallet_status,
          c.status AS customer_status
       FROM gold_transactions gt
       JOIN gold_wallets gw
         ON gw.customer_id = gt.customer_id
       JOIN customers c
         ON c.customer_id = gt.customer_id
       WHERE gt.reference_id = ?
       FOR UPDATE`,
      [referenceId]
    );

    if (transactions.length === 0) {
      await connection.rollback();
      transactionStarted = false;

      return res.status(404).json({
        success: false,
        message: "Transaction not found.",
      });
    }

    const transaction = transactions[0];

    if (transaction.transaction_type !== "BUY") {
      await connection.rollback();
      transactionStarted = false;

      return res.status(400).json({
        success: false,
        message: "Payment callbacks are only supported for BUY transactions.",
      });
    }

    // 3. Record the provider event.
    // The unique provider event ID prevents processing the same event twice.
    await connection.execute(
      `INSERT INTO payment_events
        (provider_name, provider_event_id, transaction_id,
         event_status, provider_event_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        "MOCK_GATEWAY",
        providerEventId,
        transaction.transaction_id,
        eventStatus,
        mysqlTimestamp,
      ]
    );

    // 4. Ignore events that are older than or equal to the latest event.
    const previousTimestamp = parseMySQLDateTime(
      transaction.last_provider_event_at
    );

    if (
      previousTimestamp &&
      parsedTimestamp.getTime() <= previousTimestamp.getTime()
    ) {
      await connection.commit();
      transactionStarted = false;

      return res.status(200).json({
        success: true,
        message: "Older or duplicate-timestamp event ignored.",
        transactionStatus: transaction.transaction_status,
      });
    }

    // 5. Once a payment is SUCCESS, a later FAILED callback
    // must not silently reverse the purchase.
    // A reversal should be a separate compensating transaction.
    if (
      transaction.transaction_status === "SUCCESS" &&
      eventStatus === "FAILED"
    ) {
      await connection.execute(
        `UPDATE gold_transactions
         SET last_provider_event_at = ?
         WHERE transaction_id = ?`,
        [mysqlTimestamp, transaction.transaction_id]
      );

      await connection.commit();
      transactionStarted = false;

      return res.status(200).json({
        success: true,
        message:
          "Payment is already successful. FAILED event ignored; reversal requires a separate workflow.",
        transactionStatus: "SUCCESS",
      });
    }

    // 6. Handle a failed payment.
    if (eventStatus === "FAILED") {
      await connection.execute(
        `UPDATE gold_transactions
         SET status = 'FAILED',
             last_provider_event_at = ?
         WHERE transaction_id = ?`,
        [mysqlTimestamp, transaction.transaction_id]
      );

      await connection.commit();
      transactionStarted = false;

      return res.status(200).json({
        success: true,
        message: "Payment failed. Wallet was not credited.",
        transactionStatus: "FAILED",
      });
    }

    // 7. Handle a successful payment.
    // This also allows a newer SUCCESS event to recover a previously
    // FAILED transaction, if the provider sends an authoritative update.
    if (
      transaction.wallet_status !== "ACTIVE" ||
      transaction.customer_status !== "ACTIVE"
    ) {
      throw new Error("Customer or wallet is not active.");
    }

    const oldQuantity = new Decimal(transaction.gold_quantity);
    const oldAveragePrice = new Decimal(
      transaction.average_purchase_price
    );

    const boughtQuantity = new Decimal(transaction.quantity);
    const purchasePrice = new Decimal(transaction.price_per_gram);

    const newQuantity = oldQuantity.plus(boughtQuantity);

    let newAveragePrice;

    if (oldQuantity.isZero()) {
      newAveragePrice = purchasePrice;
    } else {
      const oldInvestment = oldQuantity.mul(oldAveragePrice);
      const newInvestment = boughtQuantity.mul(purchasePrice);

      newAveragePrice = oldInvestment
        .plus(newInvestment)
        .div(newQuantity);
    }

    newAveragePrice = newAveragePrice.toDecimalPlaces(
      2,
      Decimal.ROUND_HALF_UP
    );

    // Credit gold exactly once, in the same DB transaction as the
    // transaction status update and callback event record.
    await connection.execute(
      `UPDATE gold_wallets
       SET gold_quantity = ?,
           average_purchase_price = ?
       WHERE wallet_id = ?`,
      [
        newQuantity.toFixed(8),
        newAveragePrice.toFixed(2),
        transaction.wallet_id,
      ]
    );

    await connection.execute(
      `UPDATE gold_transactions
       SET status = 'SUCCESS',
           last_provider_event_at = ?
       WHERE transaction_id = ?`,
      [mysqlTimestamp, transaction.transaction_id]
    );

    await connection.commit();
    transactionStarted = false;

    return res.status(200).json({
      success: true,
      message: "Payment successful. Gold credited to wallet.",
      transactionStatus: "SUCCESS",
      goldCredited: boughtQuantity.toFixed(8),
      newWalletBalance: newQuantity.toFixed(8),
      averagePurchasePrice: newAveragePrice.toFixed(2),
    });
  } catch (error) {
    if (connection && transactionStarted) {
      await connection.rollback();
      transactionStarted = false;
    }

    // Repeated provider event ID: it has already been recorded.
    if (error.code === "ER_DUP_ENTRY") {
      return res.status(200).json({
        success: true,
        message: "Duplicate provider event. Already processed.",
        duplicate: true,
      });
    }

    console.error("Payment callback error:", error);

    return res.status(500).json({
      success: false,
      message: error.message || "Payment callback processing failed.",
    });
  } finally {
    if (connection) {
      connection.release();
    }
  }
};

module.exports = { paymentCallback };