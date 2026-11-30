# Which system owns what

The rule: **one system writes, everybody else reads.** Full detail in
`docs/two-projects.md` and `docs/ops-integration.md`.

| Record | Owner |
|---|---|
| Customer, property | **ServiceM8**. The quote tool keeps a local index matched on ServiceM8 ids |
| Enquiry, assessment, sizing | **Quote tool** |
| Quote draft, revisions, options | **Quote tool** |
| Issued revision, acceptance | **Quote tool**. Frozen, fingerprinted, server-written |
| Handover | Prepared in the **quote tool**, pushed to **ServiceM8** |
| Job, scheduling, crew | **ServiceM8** |
| Invoice, payment, deposit | **Xero** |
| Customer conversations | **Podium** |
| Tasks, approvals, daily briefing | **nac-ops-assistant** (separate project) |

## The two projects

- **nac-quote-tool** (this repository): static site plus Vercel serverless
  functions, Supabase (Postgres). Owns quoting, from enquiry to signature.
- **nac-ops-assistant**: a Node service on Railway with SQLite. Owns the daily
  operating picture across ServiceM8, Xero, Podium and Gmail.

They meet through **`/api/ops`** in this repository: the assistant calls in
with a key and scopes, and this application never calls out. The ops assistant
**cannot** set a price, approve a quote or change an answered offer. There is
no approve operation at all. Every money field is refused by name.

## What is live

- The quote tool is deployed.
- **ServiceM8 job creation, Podium and the ops assistant link are not live.**
  `/api/ops` answers "not configured" until an integration key is issued.
- **Ask NAC** needs `ANTHROPIC_API_KEY` (already used by the plan reader) and a
  staff sign-in.
- **The workspace** (`/workspace.html`) reads ServiceM8 jobs with the same
  `SERVICEM8_API_KEY` as the handover, **read only**. Its internal tasks and
  company memory live in `nac_tasks` and `nac_knowledge`
  (`designer/workspace-schema.sql`). A draft message is never sent from it.
