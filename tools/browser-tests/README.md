# Browser tests

These drive the real pages in Chromium with the database stubbed by Playwright
route interception, so persistence is exercised end to end — UI → handler →
storage → reload → read back — without needing the live Supabase project.

Run a static server first, then any of the scripts:

```bash
node tools/serve.mjs &
node tools/browser-tests/persistence-settings.mjs   # settings CRUD + reloads
node tools/browser-tests/persistence-designs.mjs    # design save/load from the DB only
node tools/browser-tests/persistence-failure.mjs    # save when the DB rejects / is down
node tools/browser-tests/storage-sync-warning.mjs   # storage.set reports sync truthfully
node tools/browser-tests/financials-chain.mjs       # typed costs recompute the quote
node tools/browser-tests/ai-failure-handling.mjs    # AI down / rubbish -> no invented rooms
node tools/browser-tests/end-to-end.mjs             # the whole workflow, plan to signed quote
node tools/browser-tests/static-pressure-gate.mjs   # a missing ESP is never read as a pass
node tools/browser-tests/dialogs.mjs                # the modals that replaced prompt()/confirm()
node tools/browser-tests/dialogs-in-app.mjs         # those modals driven from the real buttons
node tools/browser-tests/report-pdf.mjs             # real PDFs, read back with pdf.js
node tools/browser-tests/quote-builder.mjs         # quoting with NO duct design
node tools/browser-tests/quote-page-customer.mjs   # the customer's page: phone|ipad|laptop
node tools/browser-tests/customers-jobs.mjs         # customer -> job -> design -> quote
node tools/browser-tests/setup-page.mjs             # /setup.html, all branches
node tools/browser-tests/home-screen.mjs            # installed on a home screen: no browser around it
node tools/browser-tests/plan-step.mjs              # floor plan + rooms: labels, reading, sizing
node tools/browser-tests/dashboard.mjs              # the board: unavailable is not zero
node tools/browser-tests/pricing-setup.mjs          # the allowances: units, GST, validation, owner only
node tools/browser-tests/roles-ui.mjs               # the quote screen as a technician vs an owner
node tools/browser-tests/quick-sizer.mjs            # the public six-question sizer: range, no price, no plan needed
node tools/browser-tests/material-rates.mjs         # every rate is enterable and persists
node tools/page-health.mjs                          # every page: console + network errors
node tools/pdf-render.mjs <file.pdf> 1,2             # look at a generated PDF
node tools/pdf-check.mjs  <file.pdf>                 # read one back: text, margins, metadata
```

Each exits non-zero on failure.

None of them names a Chromium build number any more. `_chromium.mjs` asks
Playwright where its own browser is, and reaches Playwright through
`createRequire` because it is installed globally and ESM does not read
NODE_PATH. The sandbox was rebuilt on 29 November with a different Chromium
in a differently-named directory and all twenty suites stopped launching at
once — not with a test failure, which would have been useful, but with
"executable doesn't exist".

`persistence-designs.mjs` clears localStorage between loads on purpose: it is
the only way to prove a design came back from the DATABASE rather than the
device it was created on.

Playwright is installed globally in this container; `node_modules` is a symlink
to `/opt/node22/lib/node_modules` so the imports resolve. It is git-ignored.
