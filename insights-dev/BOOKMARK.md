# Resume CareerOps Customer Insights
Saved 19 December 2026 on codex/dev-customer-insights in C:/Users/BRLew/careerops-insights-dev. Based on origin/dev 5a53441. DEV only. No deployments, production credentials, external mail or real customer data.

## Run locally
From the worktree root with Node 24, run npm run insights:dev or double-click Start DEV.cmd in insights-dev. Open http://127.0.0.1:4187/ and use Sign in for the private report. Enter the random code displayed in your local terminal. Restarting rotates it. Ctrl+C stops the server. The existing DEV application also links local administrators to this panel when the service is running. Use /?internal=1 for an untracked walkthrough. Normal visits require analytics opt-in. Use fictional contact details only.

## Verification
Run npm run insights:check with Playwright and Chromium installed. PLAYWRIGHT_PATH can reference an existing installation. Tests use a separate port, in-memory database and synthetic submissions. Check the host DEV admin navigation against a configured DEV database separately. The local preview uses its own sample routes. No live DEMO visitor traffic flows here.

## Measurement
Unique browsers approximate people. A session is per tab and expires after 30 idle minutes. The last view becomes an estimated exit after 30 minutes. Active time pauses when hidden, unfocused or idle for 60 seconds. Cumulative updates every 15 seconds reduce losses. Timing is approximate on abrupt close. Repeat navigation and click patterns are investigation signals. Load times refer to the initial document. Individual inputs, raw URLs, IPs and contact details are excluded from analytics. Optional contacts are separate from visits. Local SQLite data persists outside Git.

## Next checkpoint
Before any release, reconcile newer DEMO routes with the older DEV branch. Integrate tracking into real route transitions, switch the local report code to authenticated admin access and separated server-side ingestion, add retention and abuse controls and validate permissions, accessibility and timing under QA. No outreach or automatic status notifications enabled. No live deployment authorized.

## Dual preview checkpoint
Open http://127.0.0.1:4187/dev to switch. /demo and / open directly without authentication. /prod uses a one-hour local session and includes a sample contact editor, summary, uptime and access to /admin. Never enter live credentials. The current hidden launch writes its temporary code to the private local file under .codex named careerops-dev-login.txt. On manual restart use the new terminal code instead. Tests cover direct DEMO access, unauthorized workspace requests, login, sample record creation and logout. Both previews are still local stand-ins. No live profile, database or environment switch.
Validation checkpoint saved in VALIDATION.md. Hold QA pending feature integration and database regression.
