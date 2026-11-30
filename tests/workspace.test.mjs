// ─────────────────────────────────────────────────────────────────────────────
// THE WORKSPACE ENGINE: no network, no database.
//
// What would make the workspace quietly wrong: a ServiceM8 failure shown as a
// quiet day, a job card carrying something ServiceM8 did not say, a company
// rule approved by nobody, an approved rule edited into something else and
// still wearing the approval, archived knowledge still turning up.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nacDay, freshness, todaysJobs, jobCard, jobRecordsForAssistant, newTask, taskChange,
         newKnowledge, knowledgeChange, searchKnowledge, knowledgeForAssistant, SOURCE_STATE }
  from '../designer/engines/workspace.mjs';

test('NAC’s day is Brisbane’s, whatever the server’s clock says', () => {
  // 15:30 UTC on the 29th is 01:30 on the 30th in Brisbane.
  assert.equal(nacDay(new Date('2026-11-29T15:30:00Z')), '2026-11-30');
  assert.equal(nacDay(new Date('2026-11-29T13:59:00Z')), '2026-11-29');
});

test('freshness is said in words', () => {
  const now = new Date('2026-11-29T10:00:00Z');
  assert.equal(freshness('2026-11-29T09:59:40Z', now), 'just now');
  assert.equal(freshness('2026-11-29T09:48:00Z', now), '12 min ago');
  assert.equal(freshness(null, now), 'never read');
});

test('a ServiceM8 source that was not read is unknown, never an empty day', () => {
  for (const state of [SOURCE_STATE.NOT_CONFIGURED, SOURCE_STATE.FAILED]) {
    const t = todaysJobs({ state, reason: 'x', day: '2026-11-29' });
    assert.equal(t.scheduled, null);
    assert.equal(t.unscheduled, null);
  }
  // Live but a list missing is also unknown.
  assert.equal(todaysJobs({ state: 'live', day: '2026-11-29', activities: [], workOrders: null }).scheduled, null);
});

const DAY = '2026-11-29';
const JOBS = [
  { uuid: 'job-1', generated_job_id: '1041', status: 'Work Order', active: '1', job_address: '1 Test St, Testville',
    job_description: 'Install ducted system', company_uuid: 'co-1' },
  { uuid: 'job-2', generated_job_id: '1042', status: 'Work Order', active: '1', job_address: '2 Test St',
    job_description: 'Service', company_uuid: 'co-2' },
  { uuid: 'job-3', generated_job_id: '1043', status: 'Work Order', active: '1', job_address: '3 Test St', company_uuid: 'co-1' }
];
const ACTS = [
  { uuid: 'a1', job_uuid: 'job-1', start_date: DAY + ' 13:00:00', end_date: DAY + ' 15:00:00', activity_was_scheduled: '1', active: '1', staff_uuid: 's1' },
  { uuid: 'a2', job_uuid: 'job-2', start_date: DAY + ' 08:00:00', end_date: DAY + ' 09:00:00', activity_was_scheduled: '1', active: '1' },
  { uuid: 'a3', job_uuid: 'job-1', start_date: '2026-12-03 08:00:00', activity_was_scheduled: '1', active: '1' },
  { uuid: 'a4', job_uuid: 'job-3', start_date: DAY + ' 10:00:00', activity_was_scheduled: '1', active: '0' }
];

test('today: booked visits in time order, and won work with nothing in the diary', () => {
  const t = todaysJobs({ state: 'live', fetchedAt: 'T', day: DAY, activities: ACTS, workOrders: JOBS,
    companies: { 'co-1': { name: 'Test Client One' }, 'co-2': { name: 'Test Client Two' } },
    staff: { s1: { first: 'Sam', last: 'Tester' } } });
  assert.deepEqual(t.scheduled.map(j => j.ref), ['1042', '1041']);
  assert.equal(t.scheduled[1].client, 'Test Client One');
  assert.equal(t.scheduled[1].visits[0].staff, 'Sam Tester');
  // job-3's only visit is deleted (active 0), so it is not in the diary.
  assert.deepEqual(t.unscheduled.map(j => j.ref), ['1043']);
});

test('a job card carries only what ServiceM8 returned', () => {
  const c = jobCard({ uuid: 'u', status: 'Quote' });
  assert.equal(c.address, null);
  assert.equal(c.client, null);
  assert.equal(c.description, null);
  assert.deepEqual(c.visits, []);
});

test('the assistant gets an allowlist of the job, never the raw record', () => {
  const rec = jobRecordsForAssistant({ state: 'live', fetchedAt: 'T',
    job: { ...JOBS[0], secret_internal_field: 'do not send', total_invoice_amount: '0.00' },
    company: { name: 'Test Client One' }, contacts: [{ first: 'Pat', last: 'Example', mobile: '0400 000 000', email: 'p@example.invalid' }],
    notes: [{ note: 'Customer prefers mornings', create_date: '2026-11-20 09:00:00', active: '1' },
            { note: 'deleted note', create_date: '2026-11-21 09:00:00', active: '0' }],
    activities: ACTS, staff: {} });
  assert.ok(!JSON.stringify(rec).includes('do not send'));
  assert.equal(rec.source, 'ServiceM8');
  assert.equal(rec.job.number, '1041');
  assert.deepEqual(rec.notes, [{ date: '2026-11-20', text: 'Customer prefers mornings' }]);
  assert.equal(rec.contacts[0].phone, '0400 000 000');
  assert.equal(jobRecordsForAssistant({ state: 'failed' }), null);
});

test('a task needs a title; a draft is a draft and is never "sent"', () => {
  assert.equal(newTask({}, { id: 'x', by: 'a' }).ok, false);
  const t = newTask({ title: ' Ring the client ', jobUuid: 'job-1', jobRef: '1041' }, { id: 'x', by: 'nick@x' });
  assert.equal(t.task.title, 'Ring the client');
  assert.equal(t.task.status, 'open');
  const d = newTask({ kind: 'draft', title: 'Reply', channel: 'sms' }, { id: 'y', by: 'nick@x' });
  assert.equal(d.task.status, 'draft');
  assert.equal(taskChange(d.task, { status: 'sent' }).ok, false, 'there is no "sent" state to put a draft in');
  assert.equal(taskChange(t.task, { status: 'done' }).patch.status, 'done');
  assert.equal(newTask({ title: 'x', dueDate: 'tomorrow' }, { id: 'z', by: 'a' }).ok, false);
});

test('knowledge needs a source; it is a draft unless approved by name', () => {
  assert.equal(newKnowledge({ title: 't', body: 'b' }, { id: '1', by: 'a' }).ok, false, 'no source');
  const d = newKnowledge({ title: 'MMEM delivery day', body: 'MMEM deliver Tuesdays', source: 'Nick, call' },
    { id: '1', by: 'nick@x', now: new Date('2026-11-29T01:00:00Z') });
  assert.equal(d.entry.status, 'draft');
  assert.equal(d.entry.approved_by, null);
  assert.equal(d.entry.source_date, '2026-11-29');
  const a = newKnowledge({ title: 't', body: 'b', source: 's', approve: true }, { id: '2', by: 'nick@x' });
  assert.equal(a.entry.status, 'approved');
  assert.equal(a.entry.approved_by, 'nick@x');
  // A truthy value that is not `true` does not approve anything.
  assert.equal(newKnowledge({ title: 't', body: 'b', source: 's', approve: 'yes' }, { id: '3', by: 'a' }).entry.status, 'draft');
});

test('changing the words of an approved entry withdraws the approval', () => {
  const e = { ...newKnowledge({ title: 'T', body: 'B', source: 'S', approve: true }, { id: '1', by: 'nick@x' }).entry };
  const edit = knowledgeChange(e, { body: 'B changed' }, { by: 'staff@x' });
  assert.equal(edit.patch.status, 'draft');
  assert.equal(edit.patch.approved_by, null);
  const tagOnly = knowledgeChange(e, { tags: 'pricing' }, { by: 'staff@x' });
  assert.equal(tagOnly.patch.status, undefined, 'a tag is not a change of words');
  const reapprove = knowledgeChange(e, { body: 'B2', approve: true }, { by: 'nick@x' });
  assert.equal(reapprove.patch.status, 'approved');
  assert.equal(knowledgeChange(e, { archive: true }, { by: 'x' }).patch.archived_at !== null, true);
  assert.equal(knowledgeChange(e, { title: '' }, { by: 'x' }).ok, false);
});

const ENTRIES = [
  { id: '1', title: 'MMEM delivery day', body: 'MMEM deliver to site on Tuesdays.', source: 'Nick', tags: 'suppliers', status: 'draft', updated_at: '2026-11-29' },
  { id: '2', title: 'Switchboard upgrades', body: 'Always price as a variation.', source: 'T&C 9', tags: 'pricing', status: 'approved', updated_at: '2026-11-20' },
  { id: '3', title: 'Old MMEM rep', body: 'Old contact.', source: 'Nick', status: 'approved', archived_at: '2026-11-01', updated_at: '2026-10-01' }
];

test('search finds entries by any field, title first, archived only when asked', () => {
  assert.deepEqual(searchKnowledge(ENTRIES, 'mmem').map(e => e.id), ['1']);
  assert.deepEqual(searchKnowledge(ENTRIES, 'mmem', { includeArchived: true }).map(e => e.id), ['1', '3']);
  assert.deepEqual(searchKnowledge(ENTRIES, 'variation').map(e => e.id), ['2']);
  assert.deepEqual(searchKnowledge(ENTRIES, 'tues deliver').map(e => e.id), ['1'], 'prefixes and every word');
  assert.deepEqual(searchKnowledge(ENTRIES, 'mmem pricing'), []);
  assert.deepEqual(searchKnowledge(ENTRIES, '').map(e => e.id), ['1', '2']);
});

test('the assistant gets relevant memory, labelled, and never archived entries', () => {
  const k = knowledgeForAssistant(ENTRIES, { question: 'When does MMEM deliver?' });
  assert.equal(k[0].title, 'MMEM delivery day');
  assert.match(k[0].status, /^DRAFT/);
  assert.ok(k.some(e => e.title === 'Switchboard upgrades' && e.status === 'APPROVED'), 'approved knowledge always comes along');
  assert.ok(!k.some(e => e.title === 'Old MMEM rep'));
});
