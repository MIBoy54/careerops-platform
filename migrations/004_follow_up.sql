ALTER TABLE recruiter_tracker
 ADD last_response_date DATE, ADD last_follow_up_date DATE,
 ADD follow_up_count INT UNSIGNED NOT NULL DEFAULT 0,
 ADD expected_decision_date DATE, ADD follow_up_override DATE,
 ADD ghosted_date DATE, ADD hold_date DATE,
 ADD workflow_version INT UNSIGNED NOT NULL DEFAULT 0;
CREATE TABLE follow_up_rules (
 stage VARCHAR(40) PRIMARY KEY, first_days SMALLINT UNSIGNED NOT NULL,
 second_days SMALLINT UNSIGNED NOT NULL, ghost_days SMALLINT UNSIGNED NOT NULL,
 CHECK(first_days>1 AND first_days<second_days AND second_days<ghost_days AND ghost_days<=365)
);
INSERT INTO follow_up_rules VALUES
 ('Applied',5,10,20),('Submitted',3,7,15),('Recruiter Interview',3,5,10),
 ('HR Interview',3,5,10),('Hiring Interview',3,5,10),('1st Interview',3,5,10),
 ('2nd Interview',2,5,10),('3rd Interview',2,4,7),('Final Interview',2,4,7),('On-hold',10,20,30);
CREATE TABLE contact_stage_history (
 event_id BIGINT AUTO_INCREMENT PRIMARY KEY, contact_id INT NOT NULL,
 changed_at DATETIME NOT NULL, old_stage VARCHAR(100), new_stage VARCHAR(100),
 old_status VARCHAR(100), new_status VARCHAR(100), editor VARCHAR(64),
 INDEX(contact_id,changed_at), FOREIGN KEY(contact_id) REFERENCES recruiter_tracker(id) ON DELETE CASCADE
);
DELIMITER //
CREATE TRIGGER tracker_change BEFORE UPDATE ON recruiter_tracker FOR EACH ROW
BEGIN
 IF OLD.position_status='Ghosted' AND NEW.position_status='Ghosted'
 AND NEW.last_response_date>COALESCE(OLD.last_response_date,'1000-01-01')
 AND NEW.last_response_date>=COALESCE(OLD.ghosted_date,'1000-01-01') THEN
 SET NEW.position_status='Awaiting Decision';
 END IF;
 IF NOT(NEW.hiring_stage <=> OLD.hiring_stage) OR
 (NEW.position_status='Awaiting Decision' AND NOT(OLD.position_status <=> NEW.position_status)) THEN
 SET NEW.stage_entered_at=UTC_TIMESTAMP();
 END IF;
 SET NEW.workflow_version=OLD.workflow_version+1;
 IF NOT(NEW.hiring_stage <=> OLD.hiring_stage) OR NOT(NEW.position_status <=> OLD.position_status)
 OR NOT(NEW.last_response_date <=> OLD.last_response_date) THEN
 IF NOT(NEW.position_status <=> 'Ghosted') THEN
 SET NEW.follow_up_count=0, NEW.last_follow_up_date=NULL;
 END IF;
 IF NEW.expected_decision_date <=> OLD.expected_decision_date THEN SET NEW.expected_decision_date=NULL; END IF;
 IF NEW.follow_up_override <=> OLD.follow_up_override THEN SET NEW.follow_up_override=NULL; END IF;
 IF NEW.position_status='On-hold' THEN SET NEW.hold_date=UTC_DATE(); END IF;
 IF NEW.position_status='Ghosted' THEN SET NEW.ghosted_date=COALESCE(NEW.ghosted_date,UTC_DATE()); ELSE SET NEW.ghosted_date=NULL; END IF;
 END IF;
END//
CREATE TRIGGER tracker_history AFTER UPDATE ON recruiter_tracker FOR EACH ROW
BEGIN
 IF NOT(NEW.hiring_stage <=> OLD.hiring_stage) OR NOT(NEW.position_status <=> OLD.position_status) THEN
 INSERT INTO contact_stage_history(contact_id,changed_at,old_stage,new_stage,old_status,new_status,editor)
 VALUES(NEW.id,UTC_TIMESTAMP(),OLD.hiring_stage,NEW.hiring_stage,OLD.position_status,NEW.position_status,NEW.updated_by);
 END IF;
END//
CREATE TRIGGER tracker_initial AFTER INSERT ON recruiter_tracker FOR EACH ROW
 INSERT INTO contact_stage_history(contact_id,changed_at,new_stage,new_status,editor)
 VALUES(NEW.id,UTC_TIMESTAMP(),NEW.hiring_stage,NEW.position_status,NEW.entered_by)//
DELIMITER ;