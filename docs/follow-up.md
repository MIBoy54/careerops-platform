# CareerOps follow-up guide

## Daily review

Open Dashboard → Activity. Work from Escalated through Overdue, Due today and Due soon. Within each group higher strategic fit comes first. Select a company to open its record. Expand all shows opportunity, contact, notes and attribution details. Entered by records the creator (Bruce, Gabe or Dot). Updated by identifies the authenticated editor or the aging service.

1. Set the hiring stage and position status independently. Use Closed for an unspecified closure, Position Filled or Position Canceled when known. Use Rejected only when the employer rejects the application. Record Withdrawn for a candidate withdrawal.
2. Record an interview date when known. On the interview day and following calendar day, review the thank-you draft. Aim to send within 24 hours. The database stores a date, so this reminder is approximate.
3. Set Expected decision for an employer commitment or Manual follow-up date for a deliberate override. Manual takes precedence. Review the draft and confirm recipients, facts and timing before sending separately. No messages are sent by CareerOps.
4. After sending a routine follow-up, check Log a follow-up already sent today and save once. This consumes the override. A thank-you is separate. Reload to see the current schedule.
5. Record Last meaningful response only for substantive replies. A new response resets outreach counts. A reply dated on or after ghosting reopens a Ghosted record to Awaiting Decision. Automated acknowledgments do not count. No inbox is monitored.
6. For Dot-assisted reviews, check upcoming commitments, record confirmed replies, prepare drafts, and reconcile completed actions. Use the signed-in account and keep original attribution. External outreach requires Bruce’s approval.

## Business-day policy

Offsets start at day zero and exclude Saturday and Sunday. Holidays are counted. Dates use America/Chicago for scheduling. Database trigger fallback timestamps use UTC. The later of stage entry, meaningful reply or applicable interview/hold date anchors the schedule. Missing anchors require review.

| Stage or status | First | Second | Ghosted |
|---|---:|---:|---:|
| Applied | 5 | 10 | 20 |
| Submitted | 3 | 7 | 15 |
| AI / Automated Screening | 3 | 7 | 15 |
| Technical Assessment | 3 | 7 | 15 |
| Recruiter, HR or first interview | 3 | 5 | 10 |
| Second interview | 2 | 5 | 10 |
| Third or Hiring Interview | 2 | 4 | 7 |
| On-hold | 10 | 20 | 30 |
| Offer received | Same day | Set deadline manually | Never |

Fit of 90 or more brings outreach forward one weekday. A score below 70 requires review for repeat outreach. Blank scores use standard timing. Explicit dates replace the first due date and shift the silence window by the same interval. After two logged attempts monitor until the Ghosted threshold. Due soon means within one working day. Three working days past due escalates. Ghosted suspends routine reminders and preserves the stage. Closed outcomes suppress them too. The Ghosted rate is the current Ghosted count divided by all records in each employer, recruiter, stage or application-source group. It is separate from rejections.

## Operations

Apply migrations 003 and 004 once, in order, after the existing workflow and date migrations. Inspect existing columns first. Both migrations are already applied on production. MySQL DDL commits independently. Two independent migrations share the 005 prefix. Check each by full filename after 004.

- [005_legacy_contact_anchor.sql](../migrations/005_legacy_contact_anchor.sql) adds the legacy date column. Inspect the schema first and skip this step if the column already exists.
- [005_screening_stages.sql](../migrations/005_screening_stages.sql) inserts the two stage rules and preserves existing thresholds. It does not reclassify contacts.

Verify the twelve baseline rules and three triggers before enabling `FOLLOW_UP_ENABLED=true`. Check the two new rows against the defaults above or any approved overrides.

```sql
SELECT stage, first_days, second_days, ghost_days
FROM follow_up_rules
WHERE stage IN ('AI / Automated Screening', 'Technical Assessment');
```

Keep demo sync off unless the destination schema matches. Unset the flag and set CONTACT_GHOSTING_ENABLED=false to stop both aging jobs. Retain the tables and history when reverting code.

The contact API calculates follow_up_status on read and exposes the computed next_follow_up_date. The production worker checks on startup and hourly. A version comparison skips concurrent edits. History starts at migration and tracks stage and status changes, not every field edit. Deleting a contact cascades to its history. Existing undated Ghosted rows retain an unknown date. No historical timestamps are invented.

Review follow_up_rules after 30 days. Compare reply rates and interview conversion before changing first_days, second_days or ghost_days. Changes apply to existing contacts at the next read or worker run. Preview the affected population first.

Run npm test and npx playwright test --config tests/workflow.playwright.config.js --workers=1. Use LF line endings for the baseline SQL fixture.

## Legacy review and form availability

Only an explicitly reviewed Applied record may use legacy_contact_anchor when its stage date is absent. This is a copy of Date Contacted, not a verified stage timestamp. A later reply or confirmed stage takes precedence. No global date fallback applies. Conflicting outcomes, warm relationships, undated holds and signs of later contact need manual review.

The signed-in session enables the enhanced form before contacts load. Follow-up date is calculated on save. Manual follow-up date changes that schedule. Refresh an already open tab after deployment.
