# Reviewed email sending — activation checklist

This implementation supports Outlook and Gmail with explicit per-message approval. It is disabled until MAIL_SEND_ENABLED=true and the selected provider has a registered public client ID. DEMO, QA and test instances cannot dispatch mail. There is no background sender and no automatic retry. Existing ChatGPT mailbox connectors do not authorize the CareerOps website.

## Required registration

1. Microsoft Entra: register CareerOps for personal Microsoft and organizational accounts; add a Single-page application redirect URI exactly https://careerops-platform-production-0cc7.up.railway.app/mail-auth.html. Add delegated Mail.Send and User.Read permissions. Save the application/client ID as MAIL_MS_CLIENT_ID in the PROD Railway service. No application permission or client secret is needed for this browser flow.
2. Google Cloud: enable Gmail API, configure Google Auth consent and create a Web application OAuth client. Add https://careerops-platform-production-0cc7.up.railway.app as an authorized JavaScript origin. During testing add the owner Gmail account as an authorized test user. The browser requests gmail.send plus openid/email to identify the connected sender. Save the public client ID as MAIL_GOOGLE_CLIENT_ID. Never put a client secret in browser code. Complete any Google verification required for intended external use before general availability.
3. Apply migrations/008_mail_dispatch_reviews.sql to PROD. The table contains private reviewed messages and attachments and must not be copied into DEMO, public logs or exports. Apply migrations/009_mail_review_retention.sql with the session time zone +00:00 after confirming event_scheduler=ON. Its daily event clears review bodies, addresses and attachments older than 30 days by replacing payload with an empty object. Review IDs, state, payload hashes and submission timestamps remain to prevent duplicate attempts. Cleanup can occur up to one daily cycle after the 30-day threshold. No contact or mailbox record is deleted.
4. Set MAIL_SEND_ENABLED=true only after registration, database setup, approval UI review and owner-driven consent. The owner must click Connect selected mailbox and authorize each provider personally. No consent has been granted by this code change.
5. Verify each provider with a separately approved self-addressed message and attachment. No real test message is authorized merely by implementing the feature.

## Review behavior

Missing company, position title, recipient, explicit recipient verification, subject, message or required attachment blocks review and highlights the field in red, with an accessible inline error and focus on the first problem. The contact form itself is still saveable when optional mail fields are empty. Editing, closing/reopening the draft and validation errors preserve draft content. Selecting another contact clears recipient verification and attachments.

The review receipt freezes provider, sender, recipient, subject, body and attachments for ten minutes. The approval click submits only that stored receipt, with a fresh verification of the connected sender. Database state claims prevent the same receipt being dispatched twice, including across process restarts. Identical messages for the same sender/user cannot be re-created on the same UTC day after a dispatch attempt. New deliberate reviews on another UTC day are distinct; always inspect Sent Items after an unknown result.

A timeout, ambiguous response or receipt-write failure after dispatch becomes Unknown. Never automatically retry. Microsoft Graph 202 means accepted for processing, not confirmed recipient delivery. The UI says Submitted and leaves the follow-up schedule unchanged; existing Log a follow-up already sent remains a separate human-confirmed action. Tokens are held in browser memory and used transiently on the server, never stored in review records or logs. They are not reused from ChatGPT.

## Official integration references

- https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0
- https://learn.microsoft.com/en-us/entra/msal/javascript/browser/redirect-bridge
- https://developers.google.com/identity/oauth2/web/guides/use-token-model
- https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send

Actual provider consent, sending and interoperability are not verified until registration and the separately approved self-test are complete. Dependency audit currently reports pre-existing advisories in Vitest/Vite and other baseline dependencies; the newly added MSAL packages were not flagged by npm audit. This feature is not a resolution of those baseline advisories.

## Verification

Local verification: 605 unit tests passed (6 skipped), including 9 outbound-mail checks and 6 Gmail authorization cases. Three browser checks passed: required-field blocking and draft preservation, plus Outlook and Gmail exact-message approval using simulated providers. Real OAuth sign-in and real submission remain unverified until app registration, owner consent, private database migration, and a separately approved test message.

## Gmail permission names

The browser requests the full `https://www.googleapis.com/auth/userinfo.email` scope. Google may represent that same identity permission using its full name or the `email` alias. Both are accepted, but Gmail send permission, OpenID identity and an access token are all still required. A declined send permission is reported separately from missing account identity. Regression coverage exercises the real browser connection module with a canonical synthetic Google response; no real email is sent.
