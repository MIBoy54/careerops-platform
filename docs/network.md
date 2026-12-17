# Professional network

Use Featured Recruiters or Talent Network in the sidebar. PROD administrators can add a profile, edit it and schedule a next engagement date. The date is a reminder field only. No outreach is sent.

Use a clean HTTPS LinkedIn /in/ URL without tracking parameters. New contacts are private. Check Show in DEMO and save to list a profile. DEMO reads only name, position, organization and profile link each time the page opens. Archive hides a person from both active lists. Restore returns them privately. Re-enable sharing separately.

Run migrations/network_people.sql once in production before rollout. DEMO uses the existing authenticated snapshot service connection to request a fresh directory. No DEMO table or client-side secret is required. Network records do not affect applications or reports.