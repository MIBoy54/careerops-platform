ALTER TABLE recruiter_tracker
  ADD COLUMN updated_by VARCHAR(64) NULL COMMENT 'Last editor, supplied by the writer',
  ADD COLUMN application_source VARCHAR(255) NULL,
  ADD COLUMN strategic_fit_score TINYINT UNSIGNED NULL COMMENT '0 to 100, NULL if not assessed',
  ADD COLUMN last_verified_date DATE NULL,
  ADD COLUMN industry_source TEXT NULL COMMENT 'Supporting URL or citation',
  ADD COLUMN next_action TEXT NULL,
  ADD CONSTRAINT chk_recruiter_tracker_fit_score CHECK (strategic_fit_score BETWEEN 0 AND 100);