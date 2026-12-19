SET SESSION lock_wait_timeout = 5;
SET @contact_entered_by_ddl = IF(
  EXISTS (SELECT 1 FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'recruiter_tracker' AND column_name = 'entered_by'),
  'SELECT 1',
  'ALTER TABLE recruiter_tracker ADD COLUMN entered_by VARCHAR(16) NULL, ALGORITHM=INSTANT'
);
PREPARE contact_entered_by_stmt FROM @contact_entered_by_ddl;
EXECUTE contact_entered_by_stmt;
DEALLOCATE PREPARE contact_entered_by_stmt;
