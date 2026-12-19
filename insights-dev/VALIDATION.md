# CareerOps DEV functionality review
19 December 2026 · QA recommendation **Hold**

Compared the local preview at 4c4c064 and the underlying DEV application (5a53441) with current repository references main 295706c and demo 6f3bad8. References are source snapshots. No deployed systems were changed or exercised.

## Results
- DEV unit suite passed 210 tests across 13 files. These tests cover the older DEV baseline.
- Chromium opened all 13 Explore destinations. The DEMO preview loads directly. Home and sign-in layouts, branding, viewport overflow, consent, active time, feedback, beta submission, status review and admin navigation passed the preview smoke suite. The login-free preview remains separate from the deployed DEMO.
- A sample contact was created, edited to Technical Assessment and reloaded with one record. The preview refused unauthenticated workspace and report reads. After sign-out the same browser received HTTP 401 on workspace, report and status requests.
- The original DEV UI opened telemetry, dashboard, form, status, detail and weekly history for simulated admin and guest accounts. Only the admin saw Customer Insights. Guest contact saving was disabled. All requests in that test used intercepted fixtures. This validates navigation and controls only.

## Release blockers
| Capability | Evidence in redesigned preview | Required before promotion |
|---|---|---|
| Employer contacts | Three fields in the workspace. Static opportunity example in DEMO. | Reuse full form, company lookup, dates, recruiter details, industry, stages and statuses. Test create, edit and duplicate prevention. |
| Dashboard and follow-ups | Sample totals and one results dialog | Restore Today, Pipeline and Reporting, clickable counts, employer feedback, due dates, overrides, Ghosted and interview reminders. |
| Status, details and reports | Sample text on guest pages | Test search, filtering, detail selection, weekly generation, history and export with isolated fixtures. |
| Professional network | Fictional cards | Restore authenticated directory management and public field restrictions. Verify publish, unpublish and archive. |
| Privacy and data | Preview uses local SQLite and a temporary code | Verify actual DEV session roles, protected snapshots, cross-environment isolation and guest write restrictions. |
| Telemetry | Workspace shows uptime and SQLite availability. Original DEV guest can open telemetry. | Keep telemetry private on the visitor experience. Confirm existing validation metrics and route permissions. |
| Customer Insights | Isolated preview analytics and submission flow | Instrument real page transitions and verify background pause, session expiry, date filters, attribution and retention before public use. |

## Reproduce
From the worktree root with Node 24 and Playwright Chromium installed run the following commands.

    npx vitest run tests/unit
    node insights-dev/workspace-check.mjs
    npm run insights:check

Docker Desktop's Linux engine was unavailable. Full MySQL migration and database-backed workflow regression remain unverified. Do not promote the preview as a replacement application. First reconcile the newer shared workflow modules into an isolated DEV integration branch and run the release checks with synthetic records.
