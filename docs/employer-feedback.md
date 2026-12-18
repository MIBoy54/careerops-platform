# Employer feedback

The first dashboard tab shows messages received today in Central time and pending work across dates. Expand a count for the outcome, reason, source and reviewer. Categories overlap. Verified means the existing record already reflected the event. Pending includes unverified filing and unresolved matches. A zero count describes processed messages only. Check mailbox coverage separately.

Production administrators alone may read the private feed. DEMO uses fictional examples and never fetches the feed. Never expose mail, links or identifying information in shared logs or snapshots.

## Operations

Apply migrations/006_employer_feedback.sql in production before deploying. The authorized coordinator reviews Outlook and Gmail evidence and passes one JSON object on private stdin to node scripts/process-feedback.mjs in the production service. Include the verified Railway project ID as project. No public write endpoint exists.

1. Use mode lookup and employer. Confirm the employer, requisition or unique title, location, latest thread and record version. A staffing platform alone cannot identify the employer.
2. Use mode process with key (original Internet Message-ID), employer, role, optional req and location, numeric id and version, source, mailbox, reviewer, received (ISO timestamp with offset), url (mailbox permalink), kind and optional reason, next or ambiguous. Use ambiguous for uncertain evidence. A repeated key returns the existing event. Transactions verify changes and preserve attribution, application date and reporting. Review conflicts manually.
3. Verify the original message in its destination before mode file with key, event_id and current url. Retry filing alone after a confirmed update. Review unresolved events against the original evidence. After manual reconciliation an authorized administrator can mark the event Verified in the database after checking the linked record and preserving the original audit trail.

Application confirmation only verifies Applied. Use Submitted for confirmed recruiter submission. Distinguish AI / Automated Screening, Technical Assessment and actual interview invitations. Record pending work and deadlines without claiming completion. Decisions include Rejected, Position Filled, Position Canceled, On-hold and Offer Received. Use only stated reasons. Alert the owner about offers and deadlines. Never send, enroll, schedule or start a screening from a feedback event.
