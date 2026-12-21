-- PROD only. Run with the session time zone set to +00:00.
-- Clear private content daily after 30 days; preserve submission metadata.
CREATE EVENT IF NOT EXISTS careerops_mail_review_retention
ON SCHEDULE EVERY 1 DAY
STARTS CURRENT_TIMESTAMP + INTERVAL 1 DAY
ON COMPLETION PRESERVE
ENABLE
DO UPDATE mail_dispatch_reviews
SET payload = '{}'
WHERE created_at < UTC_TIMESTAMP() - INTERVAL 30 DAY
  AND payload <> '{}';
