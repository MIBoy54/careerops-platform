# Session activity trend

Reviewed 2026-10-31 against `7fc0fa9`; implemented in the shared application.

This report counts unique session IDs at their earliest recorded `first_seen` across
`visitor_analytics`. Repeated rows do not create new session starts. Recording,
other telemetry metrics, and database schemas are unchanged.

`GET /api/analytics/session-trend` retains `requireAuth` and returns a UTC reporting
window and twelve chronological two-hour buckets. One MySQL `UTC_TIMESTAMP(6)`
anchors the whole query. Intervals are start-inclusive and end-exclusive. Missing
activity produces zero counts. The browser localizes complete timestamps in its
own IANA timezone and displays dates, zone names, counts, and the endpoint instant.
“Now” means the reporting instant of the latest successful response, not a browser
clock reading. The existing sixty-second refresh is retained.

## Required runtime configuration

Set `SESSION_TREND_SOURCE_TIME_ZONE` to the **verified timezone used to record
historical `first_seen` DATETIME values** in `.env.dev`. It has no default:
missing/blank configuration now fails DEV startup. The report handler still fails
explicitly with HTTP 500 if configuration is missing at request time or MySQL
timezone conversion is unavailable, rather than showing misleading zero activity.
See the [recording-zone validation procedure](dev-configuration.md#session-trend-recording-zone).

For genuinely UTC historical values, use `+00:00`. For a fixed-offset historical
convention, use that verified offset. For regional wall-clock values, use the
verified IANA name; MySQL must already have the corresponding timezone tables.
Do not rewrite timestamps or change global pool/session timezone settings for this
report. No configuration was applied to a CareerOps runtime during implementation.

Mixed historical timezone conventions cannot be recovered automatically. Regional
DATETIME values during a repeated DST hour are inherently ambiguous without a
stored offset. This implementation does not invent that missing information.

The query groups historical rows by session ID before filtering the starts. This
prevents repeat page-load rows from becoming new starts, but may require a full
historical scan; evaluate performance on DEV before promotion. No index or schema
changes are included.

## Regression checks

- `npm test`: existing unit tests plus API handler contract/error tests.
- `npm run test:session-trend`: API and Chromium rendering tests. Requires Chromium
  at `/usr/bin/chromium`, or set `CHROMIUM_PATH` to an installed executable.
- SQL checks are opt-in via `SESSION_TREND_TEST_MYSQL=1 npm run test:session-trend`.
  They require the isolated MySQL fixture, pinned image, and final-server readiness
  check in [testing instructions](testing.md#sql-fixture-readiness). A ping-only
  probe is insufficient because the initialization server can answer it. The SQL
  tests use synthetic CTEs, create no tables, and never connect to a CareerOps DB.

ON/OFF runtime validation and two-clean-clone checks are recorded in
[run history](run-history.md). The separate chart regression is available locally
but is not selected by the primary CI workflow. Timestamp conventions and query
performance still require environment-specific verification.

The API response changed from sparse `{hour, sessions}` rows to an object containing
`metric`, `time_zone`, `source_time_zone`, `window_start`, `window_end`,
`interval_hours`, and `buckets: [{start, end, sessions}]`. The chart consumer was
updated together with the endpoint. Any external consumers need the new contract.
