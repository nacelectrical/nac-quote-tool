// ─────────────────────────────────────────────────────────────────────────────
// ONBOARDING: what a new NAC employee reads, in what order.
//
// Nick, 30 November 2026: "Can we have an onboarding section for employees,
// with relevant docs inside."
//
// The documents are the ones NAC already keeps, read from where they live, so
// onboarding never shows a second copy that drifts from the first:
//
//   · docs/brain/*.md and docs/quote-tool-guide.md, read by the server;
//   · NAC's Terms and Conditions of Trade, from nac-terms.mjs;
//   · NAC's own documents (safety, vehicles, licences, whatever Nick adds):
//     company memory entries tagged "onboarding" and APPROVED. A draft does
//     not become onboarding material for a new starter until Nick approves it.
//
// Deliberately NOT here: ONSITE_USE.md. It describes the duct designer, which
// was removed on 4 November 2026; handing it to a new starter would teach them
// a screen that no longer exists.
//
// Nothing here invents a policy. Where NAC has not written something down
// (a safety induction, say), onboarding lists it as NOT ADDED YET rather than
// filling it with a plausible-looking generic one.
// ─────────────────────────────────────────────────────────────────────────────

/** The built-in documents a server may read, by id. Nothing else is readable. */
export const ONBOARDING_FILES = Object.freeze({
  'company': 'docs/brain/company.md',
  'glossary': 'docs/brain/glossary.md',
  'ground-rules': 'docs/brain/ground-rules.md',
  'systems': 'docs/brain/systems.md',
  'quoting-workflow': 'docs/brain/quoting-workflow.md',
  'quote-tool-guide': 'docs/quote-tool-guide.md',
  'sizing-and-design': 'docs/brain/sizing-and-design.md',
  'how-nac-prices': 'docs/brain/how-nac-prices.md'
});

/** The plan, in order. `doc` items open in the reader; `step` items are things to do. */
export const ONBOARDING_PLAN = Object.freeze([
  { id: 'start', title: 'Get set up', blurb: 'Your first ten minutes.', items: [
    { id: 'step:sign-in', kind: 'step', title: 'Sign in to NAC on your phone',
      detail: 'Open the NAC workspace in Safari on an iPhone (Chrome on Android) and sign in with the login Nick gave you.' },
    { id: 'step:home-screen', kind: 'step', title: 'Add NAC to your home screen',
      detail: 'iPhone: Safari → Share → Add to Home Screen → Add. Android: Chrome menu → Install app. It opens on Today.' },
    { id: 'step:ask', kind: 'step', title: 'Ask NAC one question',
      detail: 'Try "What does our standard quote exclude?" on the Ask tab. It answers from NAC’s own rules and says where each answer comes from.' }
  ] },
  { id: 'welcome', title: 'Welcome to NAC', blurb: 'Who we are and how we talk.', items: [
    { id: 'doc:company', kind: 'doc', file: 'company', title: 'Who NAC is' },
    { id: 'doc:glossary', kind: 'doc', file: 'glossary', title: 'NAC’s words' }
  ] },
  { id: 'how', title: 'How NAC works', blurb: 'The rules that are never bent, and which system holds what.', items: [
    { id: 'doc:ground-rules', kind: 'doc', file: 'ground-rules', title: 'Ground rules' },
    { id: 'doc:systems', kind: 'doc', file: 'systems', title: 'Which system owns what' }
  ] },
  { id: 'quoting', title: 'Quoting a job', blurb: 'From enquiry to signed proposal.', items: [
    { id: 'doc:quoting-workflow', kind: 'doc', file: 'quoting-workflow', title: 'Quoting, start to signature' },
    { id: 'doc:quote-tool-guide', kind: 'doc', file: 'quote-tool-guide', title: 'The quote tool, step by step' },
    { id: 'doc:sizing-and-design', kind: 'doc', file: 'sizing-and-design', title: 'Sizing and design' },
    { id: 'doc:how-nac-prices', kind: 'doc', file: 'how-nac-prices', title: 'How NAC prices a job' }
  ] },
  { id: 'terms', title: 'What we promise customers', blurb: 'The terms every customer accepts.', items: [
    { id: 'doc:terms', kind: 'terms', title: 'NAC Terms and Conditions of Trade' }
  ] }
]);

/**
 * Documents a trade business usually gives a new starter, which only NAC can
 * write. Shown as NOT ADDED YET until an approved company memory entry tagged
 * "onboarding" carries the same title. Titles only: no content is supplied.
 */
export const EXPECTED_COMPANY_DOCS = Object.freeze([
  'Safety induction',
  'Roof space and working at heights',
  'Asbestos awareness',
  'Vehicles and tools',
  'Licences and tickets to provide',
  'Who to call'
]);

export const ONBOARDING_TAG = 'onboarding';

const tagsOf = (e) => String(e?.tags || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);

/** Approved, live company memory entries tagged onboarding, as plan items. */
export function companyDocs(entries = []) {
  return (entries || [])
    .filter(e => e && !e.archived_at && e.status === 'approved' && tagsOf(e).includes(ONBOARDING_TAG))
    .sort((a, b) => String(a.title).localeCompare(String(b.title)))
    .map(e => ({ id: 'kb:' + e.id, kind: 'company', title: e.title, entryId: e.id,
                 source: e.source, sourceDate: String(e.source_date || '').slice(0, 10), approvedBy: e.approved_by }));
}

/** Entries tagged onboarding that are not approved yet: they wait for Nick. */
export function awaitingApproval(entries = []) {
  return (entries || []).filter(e => e && !e.archived_at && e.status !== 'approved' && tagsOf(e).includes(ONBOARDING_TAG))
    .map(e => ({ id: e.id, title: e.title }));
}

/** Which expected documents NAC has not added yet. */
export function missingCompanyDocs(entries = []) {
  const have = new Set(companyDocs(entries).map(d => d.title.trim().toLowerCase()));
  return EXPECTED_COMPANY_DOCS.filter(t => !have.has(t.toLowerCase()));
}

/** The whole plan for one person, with their progress. */
export function planFor({ entries = null, progress = null } = {}) {
  const done = progress === null ? null : new Set(progress.map(p => p.item_id));
  const sections = ONBOARDING_PLAN.map(s => ({ ...s, items: s.items.map(it => ({ ...it, done: done ? done.has(it.id) : null })) }));
  if (entries !== null) {
    sections.push({ id: 'company', title: 'NAC’s own documents', blurb: 'Written and approved by NAC.',
      items: companyDocs(entries).map(it => ({ ...it, done: done ? done.has(it.id) : null })) });
  }
  const all = sections.flatMap(s => s.items);
  return {
    sections,
    companyDocs: entries === null ? 'unavailable' : 'live',
    missing: entries === null ? null : missingCompanyDocs(entries),
    awaitingApproval: entries === null ? null : awaitingApproval(entries),
    total: all.length,
    completed: done === null ? null : all.filter(i => i.done).length
  };
}

/** Is this an item id somebody may tick? Plan items and live company docs only. */
export function isKnownItem(itemId, entries = []) {
  if (ONBOARDING_PLAN.some(s => s.items.some(i => i.id === itemId))) return true;
  return companyDocs(entries).some(d => d.id === itemId);
}

/** Progress across the team: who has done how much. */
export function teamProgress(rows = [], total = 0) {
  const by = new Map();
  for (const r of rows || []) {
    const p = by.get(r.staff) || { staff: r.staff, completed: 0, last: null };
    p.completed += 1;
    if (!p.last || String(r.completed_at) > p.last) p.last = String(r.completed_at);
    by.set(r.staff, p);
  }
  return [...by.values()].map(p => ({ ...p, total, completed: Math.min(p.completed, total) }))
    .sort((a, b) => a.staff.localeCompare(b.staff));
}
