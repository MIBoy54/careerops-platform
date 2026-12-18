# CareerOps release notes

## 2026-12-18 - Employer feedback

Added daily feedback drilldowns, private production tracking and fictional DEMO examples. See [operating guide](docs/employer-feedback.md).

## 2026-12-18

### Screening and assessment

- Added **AI / Automated Screening** after Submitted and **Technical Assessment** after HR Interview. The form, dashboard and filters now use the same 11-stage order.
- Both stages remain separate from human interviews. Changing a stage preserves existing reporting status.
- PROD uses the Submitted defaults for both stages. Follow-ups fall on business days 3 and 7, with a Ghosted threshold on day 15. DEMO remains read-only.

[Workflow guide](docs/contact-workflow.md) · [PROD #128](https://github.com/MIBoy54/careerops-platform/pull/128) · [DEMO #129](https://github.com/MIBoy54/careerops-platform/pull/129)

## 2026-12-17

### Professional network

- Added **Featured Recruiters** and **Talent Network** to the sidebar.
- Administrators can maintain both lists in PROD and decide which profiles appear in DEMO. Archiving removes a profile from both active lists. Restoring it keeps it private.
- DEMO retrieves four fields for published profiles each time a directory opens. Personal contact details, reminders and notes stay in PROD.
- Directory records are separate from job applications and weekly reporting.

See the [directory guide](docs/network.md) and the merged changes for [PROD](https://github.com/MIBoy54/careerops-platform/pull/124) and [DEMO](https://github.com/MIBoy54/careerops-platform/pull/125).

### Dashboard and follow-up

- The dashboard shows the last recorded hiring stage in workflow order, including closed opportunities. Select a stage to review the matching records.
- Follow-up priorities and date checks help identify records to review before outreach. Personal follow-up details stay private in DEMO.

See the [follow-up guide](https://github.com/MIBoy54/careerops-platform/blob/main/docs/follow-up.md) and [dashboard changes](https://github.com/MIBoy54/careerops-platform/pull/122).
