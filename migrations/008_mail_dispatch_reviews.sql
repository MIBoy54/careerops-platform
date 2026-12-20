CREATE TABLE IF NOT EXISTS mail_dispatch_reviews (
 review_id CHAR(36) PRIMARY KEY,
 user_id INT NOT NULL,
 payload_hash CHAR(64) NOT NULL,
 review_day DATE NOT NULL,
 payload MEDIUMTEXT NOT NULL,
 state VARCHAR(16) NOT NULL,
 expires_at DATETIME NOT NULL,
 attempted_at DATETIME NULL,
 submitted_at DATETIME NULL,
 provider_id VARCHAR(255) NULL,
 created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE KEY one_reviewed_message_per_day (user_id,payload_hash,review_day)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
