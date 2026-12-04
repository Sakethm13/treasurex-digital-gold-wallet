# TreasureX – Digital Gold Wallet & Transaction Processing System

## 1. Project Overview

TreasureX is a backend-based Digital Gold Wallet application developed using Node.js, Express.js and MySQL.

The application allows customers to purchase and sell digital gold, maintain gold holdings, view transaction history and track the current value of their gold investments.

The system also implements payment callback processing, idempotency and database transaction handling to ensure reliable financial operations.

## 2. Technology Stack

- **Backend:** Node.js, Express.js
- **Database:** MySQL
- **Database Driver:** mysql2
- **Financial Calculations:** decimal.js
- **Testing:** Jest, Supertest
- **API Testing:** Postman
- **Development:** Nodemon

## 3. Project Structure

```text
assignment-1-gold-wallet/
│
├── database/
│   └── schema.sql
│
├── src/
│   ├── config/
│   │   └── db.js
│   ├── controllers/
│   │   ├── buyGoldController.js
│   │   ├── customerController.js
│   │   ├── goldPriceController.js
│   │   ├── paymentController.js
│   │   ├── sellGoldController.js
│   │   ├── transactionController.js
│   │   └── walletController.js
│   ├── routes/
│   │   ├── buyGoldRoutes.js
│   │   ├── customerRoutes.js
│   │   ├── goldPriceRoutes.js
│   │   ├── paymentRoutes.js
│   │   ├── sellGoldRoutes.js
│   │   ├── transactionRoutes.js
│   │   └── walletRoutes.js
│   └── app.js
│
├── tests/
│   ├── app.test.js
│   ├── goldWallet.test.js
│   └── payment.test.js
│
├── server.js
├── package.json
├── package-lock.json
├── .env.example
├── .gitignore
└── README.md
```

## 4. Prerequisites

Install the following before running the application:

- Node.js
- npm
- MySQL Server
- Postman (optional, for API testing)

## 5. Installation and Setup

### Step 1: Clone the repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd assignment-1-gold-wallet
```

### Step 2: Install dependencies

```bash
npm install
```

### Step 3: Configure environment variables

Create a `.env` file in the project root.

```env
PORT=5000

DB_HOST=localhost
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=treasurex_gold_wallet
DB_PORT=3306
```

Replace the database credentials with your local MySQL configuration.

### Step 4: Create the database

Execute the SQL script in MySQL Workbench:

```sql
SOURCE path/to/database/schema.sql;
```

Alternatively, open `database/schema.sql` in MySQL Workbench and execute it.

### Step 5: Start the application

Development mode:

```bash
npm run dev
```

Production mode:

```bash
npm start
```

The API will run at:

`http://localhost:5000`

## 6. API Endpoints

Base URL: `http://localhost:5000`

| Method | Endpoint | Description |
|---|---|---|
| GET | `/` | API status |
| GET | `/api/health` | Application health check |
| GET | `/api/health/db` | Database health check |
| POST | `/api/customers/register` | Register customer and create wallet |
| GET | `/api/gold/price` | Retrieve current gold price |
| POST | `/api/gold/price` | Update mock gold price |
| POST | `/api/gold/buy` | Initiate gold purchase |
| POST | `/api/gold/sell` | Sell gold |
| GET | `/api/wallets/:customerId` | View wallet and holdings |
| GET | `/api/transactions/:customerId` | View transaction history |
| POST | `/api/payments/callback` | Process payment gateway callback |

## 7. Sample API Requests

### A. Register Customer

**POST** `/api/customers/register`

```json
{
  "name": "Rahul Sharma",
  "email": "rahul@example.com"
}
```

The application creates a customer and an associated gold wallet.

### B. Get Gold Price

**GET** `/api/gold/price`

Example response:

```json
{
  "success": true,
  "pricePerGram": "7500.00"
}
```

### C. Buy Gold Using INR Amount

**POST** `/api/gold/buy`

Header:

```text
Idempotency-Key: buy-001
```

Request:

```json
{
  "customerId": 1,
  "amountInr": 150
}
```

The application calculates the gold quantity using the current gold price and creates a PENDING transaction.

The wallet is credited only after a successful payment callback.

### D. Buy Gold Using Gold Quantity

**POST** `/api/gold/buy`

Header:

```text
Idempotency-Key: buy-002
```

Request:

```json
{
  "customerId": 1,
  "quantityGrams": 0.02
}
```

Only one of `amountInr` or `quantityGrams` should be provided.

### E. Process Successful Payment Callback

**POST** `/api/payments/callback`

Example request:

```json
{
  "providerEventId": "event-001",
  "referenceId": "YOUR_BUY_TRANSACTION_REFERENCE",
  "eventStatus": "SUCCESS",
  "eventTimestamp": "2026-12-04T10:30:00.000Z"
}
```

Use the actual `referenceId` returned by the BUY API.

A successful callback credits the purchased gold to the customer's wallet.

### F. Sell Gold

**POST** `/api/gold/sell`

Header:

```text
Idempotency-Key: sell-001
```

Request:

```json
{
  "customerId": 1,
  "quantityGrams": 0.001
}
```

The application checks the available gold balance and processes the sale atomically.

### G. View Wallet

**GET** `/api/wallets/1`

Returns gold quantity, average purchase price, current valuation and unrealized profit or loss.

### H. View Transaction History

**GET** `/api/transactions/1`

Returns the customer's transaction records, including type, quantity, amount, price and status.

## 8. Important Business Rules

1. Customers must exist and be active before transactions are processed.
2. Gold quantity and price must be positive.
3. A customer cannot sell more gold than their available balance.
4. A BUY transaction remains PENDING until payment confirmation.
5. Wallet balances are updated only after successful payment processing.
6. SELL operations use database transactions to prevent partial updates.
7. Duplicate requests with the same idempotency key must not create duplicate transactions.
8. Reusing an idempotency key with different request details returns a conflict response.
9. Duplicate payment callbacks must not credit gold more than once.
10. Older payment events must not overwrite newer transaction states.
11. Decimal.js is used for financial calculations to avoid common floating-point precision errors.

## 9. Testing

The project uses Jest and Supertest.

Run the automated test suite:

```bash
npm test
```

The current test suite contains 13 passing tests covering:

- Application health checks
- Invalid customer and transaction inputs
- BUY transaction processing
- SELL transaction processing
- Insufficient gold balance
- Successful payment callbacks
- Duplicate payment callbacks
- Failed payment callbacks
- Out-of-order payment events

The controller tests use mocked database connections; they are not a full integration test suite against MySQL.

## 10. Database Design

The application uses five main tables:

| Table | Purpose |
|---|---|
| `customers` | Stores customer information |
| `gold_wallets` | Stores customer gold holdings |
| `gold_prices` | Stores mock gold prices |
| `gold_transactions` | Stores BUY and SELL transactions |
| `payment_events` | Stores payment gateway callback events |

Foreign-key relationships maintain data integrity between customers, wallets, transactions and payment events.

Gold quantities use `DECIMAL(18,8)` and monetary values use `DECIMAL(18,2)`.

## 11. Assumptions and Limitations

- Gold prices are mock prices maintained through the API.
- Payment processing is simulated using a mock payment callback endpoint.
- No actual payment gateway or bank integration is configured.
- Authentication and role-based access control are not implemented.
- The application is designed as a backend API and does not include a frontend.
- Currency is represented in Indian Rupees (INR).

## 12. Future Enhancements

- Integrate a real payment gateway.
- Add authentication and role-based access control.
- Add audit logging.
- Implement payment reversal and refund workflows.
- Add real-time gold price integration.
- Build a customer-facing frontend.
- Add integration and concurrency testing.

## 13. Author

Developed as a hackathon assignment to demonstrate backend development, database management, financial transaction processing, API design and reliable payment callback handling.
