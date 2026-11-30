# The NAC brain

What NAC knows, written down once, in plain words, so that three things can read
it:

1. **Onboarding** in the workspace (`/workspace.html#onboarding`), where a new
   employee reads most of these files in order. The plan is in
   `designer/engines/onboarding.mjs`; a file moved or renamed here must be
   moved there too (`tests/onboarding.test.mjs` checks).
2. **Ask NAC** (`/brain.html`), the staff assistant. Every file in this folder
   is loaded into its instructions on every question.
3. **Claude Code sessions** working on this repository. `CLAUDE.md` at the root
   points here.

If a fact about how NAC works is not in this folder or in the engine files
named below, neither of them knows it.

## The files

| File | What it holds |
|---|---|
| `company.md` | Who NAC is, where it works, who to contact, what it holds and what it does not yet |
| `how-nac-prices.md` | The pricing method, the job fee, supplier costs, markup and margin, allowances |
| `sizing-and-design.md` | The 145 W/m² rule, which rooms NAC conditions, outlets, zoning, zone control |
| `quoting-workflow.md` | The six steps, approval, issuing, Podium, chasing, the board |
| `systems.md` | Which system owns which record: quote tool, ServiceM8, Xero, Podium, the ops assistant |
| `ground-rules.md` | What NAC never does, and what the assistant must never do |
| `glossary.md` | NAC's words and abbreviations |

## Facts that live in code, not here

Some facts are already written down exactly in the engines, and those files are
the only place they live. The assistant reads them from those files directly,
so a change there reaches it with no second copy to update:

| Fact | Source of truth |
|---|---|
| Standard inclusions, exclusions and quote qualifications | `designer/engines/presentation-content.mjs` (`SHIPPED_STANDARD_SCOPE`, `SHIPPED_QUALIFICATIONS`) |
| ABN, ARC number, phone, email, service area, warranties, insurance | `designer/engines/presentation-content.mjs` (`NAC_TRUST`) |
| The Terms and Conditions of Trade, word for word | `designer/engines/nac-terms.mjs` (`NAC_TERMS_BODY`) |
| Rooms NAC does not air condition | `designer/engines/nac-standard.mjs` (`EXCLUDED_ROOMS`) |
| Outlet counts per room type | `designer/engines/nac-standard.mjs` (`OUTLET_RULES`) |

Those are the **shipped** versions. Once Nick edits the content library or the
Settings screen, the stored version is what customers see. The assistant says
so whenever it quotes one of these.

## How to change the brain

- **A fact about NAC changed** (a new licence number, a new supplier, a
  different fee): change it where it lives. That is the engine file if it is in
  the table above, and the right file in this folder if it is not. Do not write
  it in both places.
- **A new kind of knowledge**: add a `.md` file to this folder. The assistant
  picks up every `.md` file here, in name order, with nothing else to change.
- **Keep it true.** Write what NAC does, not what would sound good. A blank is
  better than a guess. That is the rule the rest of the application follows,
  and the brain is no exception.

`tests/brain.test.mjs` fails if this folder grows past the size the assistant
can carry, or if a file here starts claiming a figure the engines contradict.
