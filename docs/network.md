# Managing your professional network

Use **Featured Recruiters** for recruiting relationships and **Talent Network** for people you may want to work with in the future. Neither list creates an application or changes weekly reporting totals.

## Add or edit a profile in PROD

1. Sign in as an administrator and open the directory from the sidebar.
2. Choose **+ Add recruiter**, **+ Add person** or **View / edit**.
3. Enter a full name. Add the organization and position when known. For LinkedIn, use a direct profile URL such as `https://www.linkedin.com/in/example` without tracking parameters.
4. Leave the DEMO checkbox clear to keep the person private. Select it to share their name, organization, position and LinkedIn link.
5. Choose **Save**. Reopen the directory in [DEMO](https://democareerops-platform.com/) to verify the public view.

Email, phone, skills or recruiting specialties, relationship, how you connected, next engagement and notes are private. The engagement date is a reminder only. Saving a profile sends no messages.

## Unpublish, archive or restore

- **Unpublish** by clearing the DEMO checkbox and saving. The person stays on the active PROD list.
- **Archive** through **View / edit** to remove someone from both active lists.
- **Restore** through **Archived contacts → View / edit → Restore privately**. Publish separately if needed.

Each directory requires unique names, including archived entries. If a save reports a conflict, reopen the directory and review the latest record before editing again.

## How DEMO stays current

DEMO requests published profiles each time someone opens a directory. A visitor who already has the page open will see changes when they reopen it. The dashboard's snapshot refresh is separate. An empty list means no profiles are currently published when the request succeeds.

## Deployment and verification

Apply [the table migration](../migrations/network_people.sql) once in PROD. The directory uses the existing protected snapshot connection for server authentication. DEMO needs no directory table or database credentials for PROD.

Run `npx vitest run tests/unit/network.test.js` to check access restrictions, field filtering, profile links and private defaults. See the [API reference](api.md#professional-network) for route details.
