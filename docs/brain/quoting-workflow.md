# Quoting a job, start to signature

The full guide is `docs/quote-tool-guide.md`. This is the short version.

## The screens

| Screen | For |
|---|---|
| `/workspace.html` | **Start the day here.** Today's ServiceM8 jobs, what needs Nick, tasks, company memory, connections. The home-screen app opens here |
| `/dashboard.html` | The quote board: every quote stage at a glance |
| `/quote-builder.html` | Building and issuing one quote |
| `/quotes.html` | Everything that has gone out, and sending it through Podium |
| `/quote-presentation.html` | The content library: wording, photos, prices, allowances. The **What is missing** tab first |
| `/brain.html` | Ask NAC, the staff assistant |

All of them need an NAC sign-in.

## The six steps (quote builder)

1. **Customer and property.** Name, phone, email, site address. New install or
   replacement. The **TEST quote** box: never tick it for a real customer, and
   always tick it when testing.
2. **Floor plan and rooms.** Drop a PDF or photo. Correct the room list. No
   plan? Type the rooms on step 4.
3. **Sizing and equipment.** One option or several. The estimator-only panel
   shows customer price, supplier cost, markup and margin.
4. **Scope and pricing.** Outlet, return and zone counts from site, zones and
   their rooms, inclusions, exclusions, allowances, fixed or estimate.
5. **Proposal and approval.** Preview the real customer page, then **tick the
   approval**. Nothing issues without it.
6. **Issued and responses.** What went out, and what came back.

## Approval is Nick's, and it is frozen

- The server **refuses to issue a quote with no approver recorded**.
- The approval is frozen into the offer with a fingerprint of exactly what was
  approved. It does not carry over to a changed quote.
- **An issued quote never changes.** A change is a new revision.
- **An accepted or declined offer is finished.**

## Sending and chasing

- **Nothing is sent by the application.** There is no Podium connection yet.
- On `/quotes.html`, each quote has a **Send through Podium** panel: edit the
  message, copy it, paste and send it in Podium, then press **I have sent it**.
- Copying the link is recorded as copying, not sending. A quote nobody recorded
  sending is never chased.
- **Customer replied** or **I am handling it** pauses follow-up. **Asked not to
  be chased** is permanent.

## After acceptance

The handover carries **deposit**, **equipment** and **scheduling** as three
separate facts, each `unknown` until it has a source. A job is **ready to book**
only when all three are confirmed and every site check is closed. Then it goes
to ServiceM8.

## The board's two rules

- **Unavailable is not zero.** A panel that could not be read says so. An empty
  list means "nothing there", which is a different fact.
- **A figure needs a source.** Money on the board comes only from issued
  revisions and acceptance records. Draft totals are not counted.
