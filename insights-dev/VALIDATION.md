# CareerOps DEV validation

19 December 2026 · Local Windows build · Synthetic data only

| Check | Result |
| --- | --- |
| Unit and regression suite | 588 passed, 0 failed, 6 skipped |
| Browser suites | 1 contact status, 4 employer workflow and 26 end-to-end checks passed |
| Database checks | 6 workflow migration, 6 session trend and 3 protected snapshot checks passed |
| Integrated browser run | Guest navigation, mobile layout, private workspace, contacts, autocomplete, weekly report and CSV passed |
| Directory and feedback | Publication, archive, private restore, repeated rejection handling, reporting preservation and Ghosted passed |
| Customer Insights | Page transitions, feedback and active time checks passed, including hidden tabs, idle limits and session expiry |
| Running preview | Guest dashboard, local sign-in, session trend HTTP 200, Customer Insights and sign-out passed |

The six skipped tests cover terminal input protection and child process cleanup. Run them on a supported host before release. Browser regression logs included session trend warnings. The separate database checks and active preview succeeded. Recheck those logs in QA. The isolated navigation mock needed the current directory response format and passed after correction.

The integrated check writes fictional records to the isolated DEV database on each run. Counts include test records. The local entry code, MySQL fixtures and SQLite feedback store are for development only. Hosted authentication, persistence, real environment boundaries and deployment remain unverified. No live data or live messages were used for validation.
