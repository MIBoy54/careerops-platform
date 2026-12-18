INSERT INTO follow_up_rules (stage,first_days,second_days,ghost_days)
VALUES ('AI / Automated Screening',3,7,15),('Technical Assessment',3,7,15)
ON DUPLICATE KEY UPDATE stage=stage;
