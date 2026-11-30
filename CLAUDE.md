# NAC quote tool

The quoting application for **NAC Electrical Air & Refrigeration** (Sunshine
Coast, Queensland). Owner: Nick.

## Read the brain first

**`docs/brain/`** is how NAC works: pricing, sizing, scope, workflow, record
ownership, ground rules and vocabulary. Read `docs/brain/README.md` before
changing anything that touches a price, a quote, a customer document or a
business rule. The same folder is loaded into **Ask NAC** (`/brain.html`), so a
fact written there reaches the staff assistant too.

Where a fact already lives in an engine (standard scope, terms, credentials,
excluded rooms, outlet rules, zone control costs), the engine is the source of
truth. Change it there, never in two places.

## The rules that are never bent

From `docs/brain/ground-rules.md`. These are Nick's, and the tests enforce them:

- Never invent a price, cost, rate, margin, licence number, review or
  credential. A blank stays blank, and **blank is not zero**.
- Nothing issues without Nick's approval recorded against the exact revision.
  An issued revision never changes.
- The application sends no customer anything. Copying a link is not sending it.
- "Unavailable" is never shown as an empty list.
- No service-role key in anything a browser can download.

## Shape of the code

- Static HTML screens at the root, ES modules under `designer/engines/`
  (logic, pure, testable) and `designer/ui/`.
- Vercel serverless functions in `api/`. **The plan allows 12 and `api/`
  already holds 11.** New endpoints go in `server/`, behind the dispatcher in
  `api/quote.js` with a rewrite in `vercel.json`
  (`tests/api-function-budget.test.mjs` enforces this).
- Supabase (Postgres) for storage. Staff sign-in via `designer/auth.mjs` in the
  browser and `server/staff-auth.js` on the server.
- Claude is called with raw `fetch` to the Messages API (`api/plan-read.js`,
  `api/design-assistant.js`, `server/brain.js`); there is no `package.json`.

## The workspace

`/workspace.html` is the home screen: today's ServiceM8 jobs (read only), the
board's attention items, Ask NAC with a job's records, internal tasks and
drafts, company memory and connections. Server side it is `server/workspace.js`
(`/api/workspace`). It sends, buys, books and writes to accounts nothing.
`node tools/workspace-preview.mjs` runs it locally on the real server code and a
real PostgreSQL, with ServiceM8 and Claude simulated and labelled as such.

## Tests

```
node --test tests/*.test.mjs
```

Browser suites are under `tools/browser-tests/`. Commit messages in this repo
state what was wrong and how many tests pass.
