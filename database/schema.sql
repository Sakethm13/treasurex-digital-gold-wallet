
CREATE DATABASE IF NOT EXISTS treasurex_gold_wallet;
USE treasurex_gold_wallet;

-- 1. Customers
CREATE TABLE customers (
    customer_id BIGINT NOT NULL AUTO_INCREMENT,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) NOT NULL,
    status ENUM('ACTIVE', 'INACTIVE') DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (customer_id),
    UNIQUE KEY email (email)
) ENGINE=InnoDB;

-- 2. Gold prices
CREATE TABLE gold_prices (
    price_id BIGINT NOT NULL AUTO_INCREMENT,
    price_per_gram DECIMAL(18,2) NOT NULL,
    source VARCHAR(100) DEFAULT 'MOCK',
    effective_from TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (price_id),
    CONSTRAINT gold_prices_chk_1 CHECK (price_per_gram > 0)
) ENGINE=InnoDB;

-- 3. Gold wallets
CREATE TABLE gold_wallets (
    wallet_id BIGINT NOT NULL AUTO_INCREMENT,
    customer_id BIGINT NOT NULL,
    gold_quantity DECIMAL(18,8) NOT NULL DEFAULT 0.00000000,
    average_purchase_price DECIMAL(18,2) NOT NULL DEFAULT 0.00,
    status ENUM('ACTIVE', 'BLOCKED') DEFAULT 'ACTIVE',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (wallet_id),
    UNIQUE KEY customer_id (customer_id),
    CONSTRAINT gold_wallets_ibfk_1
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
    CONSTRAINT gold_wallets_chk_1 CHECK (gold_quantity >= 0)
) ENGINE=InnoDB;

-- 4. Gold transactions
CREATE TABLE gold_transactions (
    transaction_id BIGINT NOT NULL AUTO_INCREMENT,
    reference_id VARCHAR(100) NOT NULL,
    idempotency_key VARCHAR(150) NOT NULL,
    customer_id BIGINT NOT NULL,
    transaction_type ENUM('BUY', 'SELL') NOT NULL,
    quantity DECIMAL(18,8) NOT NULL,
    price_per_gram DECIMAL(18,2) NOT NULL,
    amount DECIMAL(18,2) NOT NULL,
    status ENUM('PENDING', 'SUCCESS', 'FAILED') DEFAULT 'PENDING',
    provider_event_id VARCHAR(150) DEFAULT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,
    last_provider_event_at DATETIME(3) DEFAULT NULL,
    request_hash CHAR(64) DEFAULT NULL,
    PRIMARY KEY (transaction_id),
    UNIQUE KEY reference_id (reference_id),
    UNIQUE KEY idempotency_key (idempotency_key),
    UNIQUE KEY provider_event_id (provider_event_id),
    KEY idx_customer_transactions (customer_id, created_at),
    CONSTRAINT gold_transactions_ibfk_1
        FOREIGN KEY (customer_id) REFERENCES customers(customer_id),
    CONSTRAINT gold_transactions_chk_1 CHECK (quantity > 0),
    CONSTRAINT gold_transactions_chk_2 CHECK (price_per_gram > 0),
    CONSTRAINT gold_transactions_chk_3 CHECK (amount > 0)
) ENGINE=InnoDB;

-- 5. Payment events
CREATE TABLE payment_events (
    event_id BIGINT NOT NULL AUTO_INCREMENT,
    provider_name VARCHAR(50) NOT NULL DEFAULT 'MOCK_GATEWAY',
    provider_event_id VARCHAR(150) NOT NULL,
    transaction_id BIGINT NOT NULL,
    event_status ENUM('SUCCESS', 'FAILED') NOT NULL,
    provider_event_at DATETIME(3) NOT NULL,
    received_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (event_id),
    UNIQUE KEY unique_provider_event
        (provider_name, provider_event_id),
    KEY transaction_id (transaction_id),
    CONSTRAINT payment_events_ibfk_1
        FOREIGN KEY (transaction_id)
        REFERENCES gold_transactions(transaction_id)
) ENGINE=InnoDB;
