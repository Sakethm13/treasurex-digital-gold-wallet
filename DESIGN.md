# TreasureX – System Design and Technical Decisions

## 1. Architecture Overview

TreasureX follows a layered backend architecture using Node.js, Express.js and MySQL.

The application is divided into:

- **Routes:** Define API endpoints and map requests to controllers.
- **Controllers:** Handle validation, business logic and database operations.
- **Database configuration:** Manages MySQL connections through a connection pool.
- **Database:** Stores customers, wallets, gold prices, transactions and payment events.

### Request Flow

Client (Postman) → Express Routes → Controllers → MySQL Database → API Response

## 2. Database Design

The application uses five main tables:

| Table | Responsibility |
|---|---|
| customers | Stores customer information |
| gold_wallets | Maintains gold balance and average purchase price |
| gold_prices | Stores mock gold prices |
| gold_transactions | Records BUY and SELL transactions |
| payment_events | Tracks payment gateway callback events |

Foreign keys maintain relationships between customers, wallets, transactions and payment events.

## 3. BUY Transaction Workflow

1. The customer submits a BUY request using either INR amount or gold quantity.
2. The application validates the customer, request data and idempotency key.
3. The current gold price is retrieved.
4. The gold quantity and transaction amount are calculated using Decimal.js.
5. A PENDING transaction is created.
6. The wallet is not credited at this stage.
7. The mock payment gateway sends a callback.
8. On successful payment confirmation, the wallet is credited and the transaction becomes SUCCESS.
9. On failed payment confirmation, the transaction becomes FAILED without crediting the wallet.

## 4. SELL Transaction Workflow

1. The customer submits a SELL request.
2. The application validates the customer and requested quantity.
3. A database transaction is started.
4. The wallet record is locked using SELECT ... FOR UPDATE.
5. The application checks whether sufficient gold is available.
6. The gold balance and transaction record are updated.
7. The database transaction is committed on success.
8. If an error occurs, the operation is rolled back.

This prevents partial updates and helps protect against concurrent SELL operations.

## 5. Idempotency

Idempotency prevents duplicate transactions when a client retries the same request.

The application uses an Idempotency-Key request header.

- The first valid request creates a transaction.
- Repeating the same request with the same key returns the existing transaction.
- Reusing the same key with different request details returns a conflict response.

A request hash is stored to identify whether the request details have changed.

The database also enforces a unique constraint on the idempotency key.

## 6. Payment Callback Handling

The payment callback endpoint simulates payment gateway notifications.

The system handles:

### Duplicate callbacks

Each payment event has a unique provider event identifier. Duplicate events are detected using a database unique constraint and do not credit the wallet again.

### Out-of-order callbacks

The system compares provider event timestamps with the latest processed event timestamp.

Older events are recorded but ignored when they should not change the transaction's current state.

### Transaction safety

Payment event recording, transaction status updates and wallet crediting are handled within a database transaction.

## 7. Financial Precision

JavaScript floating-point arithmetic can introduce precision errors in financial calculations.

To reduce this risk, the project uses:

- decimal.js for monetary and gold quantity calculations.
- DECIMAL(18,2) for monetary values in MySQL.
- DECIMAL(18,8) for gold quantities in MySQL.
- Explicit rounding rules for calculated values.

Gold quantities are rounded down to eight decimal places when converting an INR purchase amount into gold quantity. Monetary amounts are rounded to two decimal places.

## 8. Database Transaction Management

Database transactions are used to ensure related updates succeed or fail together.

For SELL operations:
- Lock the wallet record.
- Validate available balance.
- Update wallet holdings.
- Record the successful transaction.
- Commit or roll back.

For successful BUY payment callbacks:
- Record the payment event.
- Update the wallet holdings.
- Update the transaction status.
- Commit or roll back.

## 9. Testing Strategy

Jest and Supertest are used for automated testing.

The current test suite contains 13 passing tests across three test files.

Coverage includes:
- Application health checks.
- BUY request validation.
- SELL request validation.
- Successful BUY and SELL processing.
- Insufficient balance handling.
- Successful payment callbacks.
- Duplicate callback protection.
- Failed payment handling.
- Out-of-order payment event handling.

The current controller tests use mocked database connections. Full MySQL integration and concurrent-load testing remain future improvements.

## 10. Assumptions and Limitations

- Gold prices are simulated using a mock price API.
- Payment processing is simulated using a mock callback endpoint.
- No actual payment gateway is integrated.
- Authentication and role-based access control are not implemented.
- Payment reversal and refund workflows are not implemented.
- The current test suite does not replace full integration testing against MySQL.

## 11. Future Improvements

- Integrate a real payment gateway.
- Implement authentication and authorization.
- Add audit logging.
- Add payment reversal and refund workflows.
- Integrate a live gold price provider.
- Add MySQL integration and concurrency tests.
- Develop a customer-facing frontend.

## 12. Conclusion

TreasureX demonstrates backend API development, relational database design, financial calculations, transaction management, idempotent request processing and reliable payment callback handling.
