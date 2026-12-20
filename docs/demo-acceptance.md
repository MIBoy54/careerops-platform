# DEMO acceptance corrections

Contact Status has a keyboard-focusable horizontal scrolling region and a read-only View action for each row. Weekly Report History keeps Export Selected Report visible and disabled for DEMO/guests, including after selecting a report, and provides Back to Contact Status.

## Employer feedback snapshot

DEMO requests aggregate totals from its session snapshot. The protected PROD source computes counts directly in SQL through the existing application connection; its separate contact-snapshot identity retains its original three-table SELECT allowlist. No employer feedback message, identity, notes, reviewer, mailbox, URL or correspondence is included. Counts cover processed messages for the captured Central date, with pending work across all dates. Categories overlap. This is not a claim of complete mailbox coverage.

The PROD source must also receive this implementation before DEMO can show totals. If its migration/feed is unavailable or the source still runs the older version, DEMO reports unavailable rather than displaying sample data or invented zeroes. No database grants or migrations are changed by this patch.

## Analytics and feedback storage

The preference is local to the visitor's browser and origin: localStorage.careeropsMetrics is yes/no. Opt-in uses localStorage.careeropsBrowser and sessionStorage.sid for random identifiers. Declining removes those identifiers and stops the optional insights tracker; it does not delete previously submitted records or feedback.

DEMO sends opted-in visits and separately submitted feedback through /insights/visit and /insights/feedback to the authenticated PROD relay. On the current main branch, customerInsights.js stores these in the production MySQL customer_visits and customer_feedback tables. The preference itself is not a server-side account setting. Browser storage may be inspected in developer tools under Application / Local Storage.

Administrators can review the private Customer Insights area at the authenticated PROD origin followed by /customer-insights. The report endpoint requires an administrator session. Share feedback opens /insights/feedback.html; optional name/email and beta invitations require contact consent. Feedback is separate from employer recruiting feedback.

There is also older operational telemetry writing visitor_analytics and analytics_heartbeat_events. The current DEMO branch skips its startAnalyticsSession function, so the presence of those server routes does not establish that DEMO collects that legacy telemetry. DEV and PROD behavior should be checked separately; the insights choice is not a universal account preference. This patch does not change the already accepted statistics behavior.

These storage/access findings are verified from source. Live administrator access, retention settings and actual stored rows have not been inspected as part of this patch.
