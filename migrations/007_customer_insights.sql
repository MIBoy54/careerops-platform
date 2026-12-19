CREATE TABLE IF NOT EXISTS customer_visits (
 id CHAR(36) PRIMARY KEY, visitor CHAR(36), sid CHAR(36), page VARCHAR(40), device VARCHAR(12), source VARCHAR(16),
 started BIGINT, seen BIGINT, ms INT, menus INT, clicks INT, rapid INT, errors INT, `load` INT, startedForm INT, submitted INT
);
CREATE TABLE IF NOT EXISTS customer_feedback (
 id INT AUTO_INCREMENT PRIMARY KEY, created BIGINT, kind VARCHAR(20), persona VARCHAR(40), rating INT, ease INT,
 feature VARCHAR(40), useIt VARCHAR(10), pay VARCHAR(10), message TEXT, beta INT, name VARCHAR(80), email VARCHAR(254), state VARCHAR(32) DEFAULT 'Received'
);
