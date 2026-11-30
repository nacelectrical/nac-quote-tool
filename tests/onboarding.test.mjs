// ─────────────────────────────────────────────────────────────────────────────
// ONBOARDING: the plan, the reader, and what it refuses to show.
//
// What would make onboarding quietly wrong: a document in the plan that is
// not there, a stale guide to a screen that was removed, a draft company
// document handed to a new starter as policy, or a document whose text turns
// into markup in the reader.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { ONBOARDING_PLAN, ONBOARDING_FILES, EXPECTED_COMPANY_DOCS, planFor, companyDocs, missingCompanyDocs,
         awaitingApproval, isKnownItem, teamProgress } from '../designer/engines/onboarding.mjs';
import { parse, inline, readingMinutes } from '../designer/engines/markdown.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');

test('every document in the plan exists, and is shipped with the server function', () => {
  const vercel = JSON.parse(readFileSync(ROOT + '/vercel.json', 'utf8'));
  const include = vercel.functions['api/quote.js'].includeFiles;
  for (const [id, rel] of Object.entries(ONBOARDING_FILES)) {
    assert.ok(existsSync(ROOT + '/' + rel), id + ': ' + rel + ' is missing');
    assert.ok(include.includes(rel) || include.includes(rel.split('/').slice(0, -1).join('/') + '/**'),
      rel + ' is not in includeFiles, so the deployed function could not read it');
  }
  for (const s of ONBOARDING_PLAN) for (const it of s.items) {
    if (it.kind === 'doc') assert.ok(ONBOARDING_FILES[it.file], it.id + ' names no file');
  }
});

test('the removed duct designer’s on-site guide is not onboarding material', () => {
  assert.ok(!Object.values(ONBOARDING_FILES).some(f => /ONSITE_USE/i.test(f)));
});

test('item ids are unique', () => {
  const ids = ONBOARDING_PLAN.flatMap(s => s.items.map(i => i.id));
  assert.equal(new Set(ids).size, ids.length);
});

const E = (o) => ({ id: o.id, title: o.title, body: 'b', source: 'Nick', source_date: '2026-11-30', tags: 'onboarding',
                    status: 'approved', approved_by: 'nick@x', archived_at: null, ...o });

test('only APPROVED, live entries tagged onboarding are company documents', () => {
  const entries = [E({ id: '1', title: 'Safety induction' }),
    E({ id: '2', title: 'Vehicles and tools', status: 'draft', approved_by: null }),
    E({ id: '3', title: 'Old induction', archived_at: '2026-11-01' }),
    E({ id: '4', title: 'Pricing note', tags: 'pricing' })];
  assert.deepEqual(companyDocs(entries).map(d => d.title), ['Safety induction']);
  assert.deepEqual(awaitingApproval(entries).map(d => d.title), ['Vehicles and tools']);
  assert.ok(!missingCompanyDocs(entries).includes('Safety induction'));
  assert.ok(missingCompanyDocs(entries).includes('Vehicles and tools'), 'a draft does not count as added');
  assert.ok(isKnownItem('kb:1', entries));
  assert.ok(!isKnownItem('kb:2', entries), 'a draft cannot be ticked as read');
  assert.ok(isKnownItem('doc:ground-rules', []));
  assert.ok(!isKnownItem('doc:../../etc/passwd', []));
});

test('nothing NAC has not written is supplied: expected documents are titles only', () => {
  assert.deepEqual(missingCompanyDocs([]), [...EXPECTED_COMPANY_DOCS]);
  const plan = planFor({ entries: [], progress: [] });
  assert.deepEqual(plan.sections.at(-1).items, []);
});

test('progress: done is counted, unknown progress is null, not zero', () => {
  const p = planFor({ entries: [], progress: [{ item_id: 'doc:company' }, { item_id: 'step:sign-in' }] });
  assert.equal(p.completed, 2);
  assert.equal(p.sections[0].items[0].done, true);
  const unknown = planFor({ entries: null, progress: null });
  assert.equal(unknown.completed, null);
  assert.equal(unknown.companyDocs, 'unavailable');
  assert.equal(unknown.sections[0].items[0].done, null);
  const t = teamProgress([{ staff: 'b@x', completed_at: '2026-11-30T01:00:00Z' }, { staff: 'a@x', completed_at: '2026-11-29T01:00:00Z' },
                          { staff: 'b@x', completed_at: '2026-11-30T02:00:00Z' }], 10);
  assert.deepEqual(t.map(x => [x.staff, x.completed]), [['a@x', 1], ['b@x', 2]]);
});

test('the reader never produces markup: text stays text', () => {
  const blocks = parse('# Hi <script>alert(1)</script>\n\nA <img src=x onerror=alert(1)> and [click](javascript:alert(1)) and [ok](https://nacelectrical.com.au).');
  const json = JSON.stringify(blocks);
  assert.ok(!('html' in blocks[0]));
  assert.equal(blocks[0].runs[0].text, 'Hi <script>alert(1)</script>', 'kept as literal text');
  const p = blocks[1].runs;
  assert.ok(!p.some(r => r.href && /javascript/i.test(r.href)), 'a javascript: link is dropped to plain text');
  assert.ok(p.some(r => r.href === 'https://nacelectrical.com.au'));
  assert.ok(!/"href":"javascript/.test(json));
});

test('the reader handles what NAC’s documents actually use', () => {
  const b = parse(readFileSync(ROOT + '/docs/brain/sizing-and-design.md', 'utf8'));
  assert.ok(b.some(x => x.type === 'heading' && x.level === 1));
  assert.ok(b.some(x => x.type === 'table' && x.head.length === 3 && x.rows.length >= 7));
  assert.ok(b.some(x => x.type === 'ul'));
  const g = parse(readFileSync(ROOT + '/docs/quote-tool-guide.md', 'utf8'));
  assert.ok(g.some(x => x.type === 'ol'));
  const c = parse('```\nnode --test\n```\n\n    indented\n    block\n\n> quoted\n\n---\n\n1. one\n2. two');
  assert.deepEqual(c.map(x => x.type), ['code', 'code', 'quote', 'hr', 'ol']);
  assert.deepEqual(inline('**bold** and `code`').map(r => [r.text, !!r.bold, !!r.code]), [['bold', true, false], [' and ', false, false], ['code', false, true]]);
  assert.equal(readingMinutes('word '.repeat(1000)), 5);
  assert.equal(readingMinutes(''), 1);
});

test('the workspace links onboarding, and renders documents without innerHTML', () => {
  const page = readFileSync(ROOT + '/workspace.html', 'utf8');
  assert.match(page, /href="#onboarding"/);
  assert.ok(!/innerHTML/.test(page), 'the workspace builds every node with textContent');
});
