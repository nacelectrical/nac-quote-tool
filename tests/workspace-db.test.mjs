// ─────────────────────────────────────────────────────────────────────────────
// THE WORKSPACE, END TO END, AGAINST A REAL DATABASE.
//
// The daily workflow, through the real endpoints: open today → open a job →
// ask about it → save a task. Plus company memory: add, find, use in an
// answer, edit, approve, archive.
//
// WHAT IS REAL AND WHAT IS SIMULATED
//
//   REAL       PostgreSQL with designer/workspace-schema.sql applied, reached
//              through the endpoints' own REST calls (tests/helpers/pg-rest).
//              Persistence is checked by reading the rows back with SQL.
//   SIMULATED  ServiceM8 and the Claude API. Both are stubbed at fetch with
//              clearly fake records, because this environment has no key for
//              either. What these tests prove about them is what NAC SENDS
//              and how NAC treats the answer, not that the services agree.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { startRest, sql, row } from './helpers/pg-rest.mjs';

const require = createRequire(import.meta.url);
const HAVE_PG = existsSync('/usr/lib/postgresql/16/bin/psql');
const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const STAFF = { Authorization: 'Bearer test-staff-token' };
const skip = !HAVE_PG && 'needs PostgreSQL';

// ── Simulated ServiceM8: clearly fake records ──────────────────────────────
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane' }).format(new Date());
const SM8 = {
  jobs: {
    'aaaaaaaa-0000-4000-8000-000000000001': { uuid: 'aaaaaaaa-0000-4000-8000-000000000001', generated_job_id: '9001',
      status: 'Work Order', active: '1', job_address: '1 Example Court, Testville QLD 4000',
      job_description: 'TEST JOB: install 14 kW ducted system, 6 zones', company_uuid: 'cccccccc-0000-4000-8000-000000000001',
      work_done_description: '' },
    'aaaaaaaa-0000-4000-8000-000000000002': { uuid: 'aaaaaaaa-0000-4000-8000-000000000002', generated_job_id: '9002',
      status: 'Work Order', active: '1', job_address: '2 Example Court, Testville QLD 4000',
      job_description: 'TEST JOB: service call', company_uuid: 'cccccccc-0000-4000-8000-000000000001' }
  },
  activities: [{ uuid: 'dddddddd-0000-4000-8000-000000000001', job_uuid: 'aaaaaaaa-0000-4000-8000-000000000001',
    start_date: TODAY + ' 09:30:00', end_date: TODAY + ' 12:00:00', activity_was_scheduled: '1', active: '1',
    staff_uuid: 'eeeeeeee-0000-4000-8000-000000000001' }],
  company: { 'cccccccc-0000-4000-8000-000000000001': { uuid: 'cccccccc-0000-4000-8000-000000000001', name: 'TEST CLIENT (not real)' } },
  staff: { 'eeeeeeee-0000-4000-8000-000000000001': { first: 'Test', last: 'Installer' } },
  contacts: [{ company_uuid: 'cccccccc-0000-4000-8000-000000000001', first: 'Pat', last: 'Example', mobile: '0400 000 000',
    email: 'pat@example.invalid', type: 'Job Contact' }],
  notes: [{ related_object_uuid: 'aaaaaaaa-0000-4000-8000-000000000001', note: 'Gate code 4321. Dog in the yard.',
    create_date: '2026-11-25 10:00:00', active: '1' }]
};

let claudeRequests = [];
let sm8Calls = [];

function installFetch({ sm8 = 'ok', claude = 'ok' } = {}) {
  claudeRequests = []; sm8Calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const J = (x, status = 200) => ({ ok: status < 400, status, json: async () => x, text: async () => JSON.stringify(x) });
    if (u.includes('/auth/v1/user')) {
      const a = (init.headers && init.headers.Authorization) || '';
      return a === 'Bearer test-staff-token' ? J({ id: 'u1', email: 'nick@nacelectrical.com.au' }) : J({}, 401);
    }
    if (u.startsWith('https://api.servicem8.com/')) {
      sm8Calls.push({ url: u, method: init.method || 'GET' });
      if (sm8 === 'refused') return J({ message: 'bad key' }, 401);
      const path = decodeURIComponent(u.replace('https://api.servicem8.com/api_1.0/', ''));
      let m;
      if ((m = /^job\/([^.]+)\.json$/.exec(path))) return SM8.jobs[m[1]] ? J(SM8.jobs[m[1]]) : J({}, 404);
      if (path.startsWith('job.json')) return J(Object.values(SM8.jobs));
      if (path.startsWith('jobactivity.json')) {
        const jm = /job_uuid eq '([^']+)'/.exec(path);
        return J(jm ? SM8.activities.filter(a => a.job_uuid === jm[1]) : SM8.activities);
      }
      if ((m = /^company\/([^.]+)\.json$/.exec(path))) return J(SM8.company[m[1]] || {});
      if (path.startsWith('company.json')) return J([SM8.company['cccccccc-0000-4000-8000-000000000001']]);
      if ((m = /^staff\/([^.]+)\.json$/.exec(path))) return J(SM8.staff[m[1]] || {});
      if (path.startsWith('companycontact.json')) return J(SM8.contacts);
      if (path.startsWith('note.json')) return sm8 === 'notes-fail' ? J({}, 500) : J(SM8.notes);
      return J({}, 404);
    }
    if (u.startsWith('https://api.anthropic.com/v1/messages')) {
      claudeRequests.push(JSON.parse(init.body));
      if (claude === 'down') return J({ error: { message: 'overloaded' } }, 529);
      return J({ content: [{ type: 'text', text: 'SIMULATED ANSWER: gate code 4321 (note, 25 Nov).' }], stop_reason: 'end_turn' });
    }
    if (u.startsWith('https://api.anthropic.com/v1/models')) return J({ data: [] });
    return J({}, 404);
  };
}

function call(handler, body, headers = STAFF) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      setHeader() { return this; },
      status(c) { this.statusCode = c; return this; },
      json(o) { resolve({ status: this.statusCode, body: o }); return this; }
    };
    handler({ method: 'POST', headers, body }, res);
  });
}

function applySchema() {
  sql('drop table if exists public.nac_tasks');
  sql('drop table if exists public.nac_knowledge');
  sql('drop table if exists public.nac_onboarding_progress');
  sql(readFileSync(ROOT + '/designer/workspace-schema.sql', 'utf8'));
}

async function setup(t, { schema = true, sm8 = 'ok', claude = 'ok', keys = true } = {}) {
  const stop = await startRest(); t.after(() => stop());
  if (schema) applySchema(); else { sql('drop table if exists public.nac_tasks'); sql('drop table if exists public.nac_knowledge');
    sql('drop table if exists public.nac_onboarding_progress'); }
  process.env.SUPABASE_KEY = 'test-service-key';
  if (keys) { process.env.SERVICEM8_API_KEY = 'test-sm8-key'; process.env.ANTHROPIC_API_KEY = 'test-anthropic-key'; }
  else { delete process.env.SERVICEM8_API_KEY; delete process.env.ANTHROPIC_API_KEY; }
  installFetch({ sm8, claude });
  return { ws: require('../server/workspace.js'), brain: require('../server/brain.js') };
}

const JOB = 'aaaaaaaa-0000-4000-8000-000000000001';

// ── ACCESS ─────────────────────────────────────────────────────────────────

test('every workspace operation refuses a caller who is not signed in to NAC', { skip }, async (t) => {
  const { ws, brain } = await setup(t);
  for (const op of ['today', 'job', 'tasks.list', 'tasks.create', 'tasks.update', 'knowledge.list',
                    'knowledge.create', 'knowledge.update', 'connections', 'connections.test']) {
    for (const headers of [{}, { Authorization: 'Bearer wrong' }]) {
      const r = await call(ws, { op, uuid: JOB, task: { title: 'x' }, entry: { title: 'x', body: 'y', source: 'z' } }, headers);
      assert.equal(r.status, 401, op + ' answered ' + r.status);
    }
  }
  const b = await call(brain, { messages: [{ role: 'user', text: 'hi' }], jobUuid: JOB }, {});
  assert.equal(b.status, 401);
  assert.equal(sm8Calls.length, 0, 'nothing was read from ServiceM8 for an unauthenticated caller');
  assert.equal(row('select count(*)::int n from public.nac_tasks').n, 0);
  assert.equal(row('select count(*)::int n from public.nac_knowledge').n, 0);
});

test('the tables are closed to everyone but the server (row level security on)', { skip }, async (t) => {
  await setup(t);
  for (const table of ['nac_tasks', 'nac_knowledge']) {
    assert.equal(row("select relrowsecurity r from pg_class where relname = '" + table + "'").r, true, table);
    assert.equal(row("select count(*)::int n from pg_policies where tablename = '" + table + "'").n, 0, table + ' has a policy');
  }
});

// ── THE DAILY WORKFLOW ─────────────────────────────────────────────────────

test('the daily workflow: today → a job → ask about it → save a task', { skip }, async (t) => {
  const { ws, brain } = await setup(t);

  // 1. Open NAC: today's jobs, from ServiceM8, stamped with when they were read.
  const today = await call(ws, { op: 'today' });
  assert.equal(today.status, 200);
  assert.equal(today.body.jobs.state, 'live');
  assert.equal(today.body.simulated, null, 'a deployment never labels itself a preview');
  assert.ok(Date.now() - new Date(today.body.jobs.fetchedAt) < 60000, 'freshly read');
  assert.deepEqual(today.body.jobs.scheduled.map(j => j.ref), ['9001']);
  assert.equal(today.body.jobs.scheduled[0].client, 'TEST CLIENT (not real)');
  assert.equal(today.body.jobs.scheduled[0].visits[0].staff, 'Test Installer');
  assert.deepEqual(today.body.jobs.unscheduled.map(j => j.ref), ['9002'], 'won work with no visit is an attention item');
  assert.deepEqual(today.body.tasks.items, []);

  // 2. Open the job: its records, read from ServiceM8.
  const job = await call(ws, { op: 'job', uuid: JOB });
  assert.equal(job.body.state, 'live');
  assert.equal(job.body.records.notes[0].text, 'Gate code 4321. Dog in the yard.');
  assert.equal(job.body.records.contacts[0].name, 'Pat Example');

  // 3. Ask about it. The SERVER reads the job; the browser sends only its id.
  const ans = await call(brain, { messages: [{ role: 'user', text: 'What is the gate code?' }], jobUuid: JOB });
  assert.equal(ans.status, 200);
  assert.match(ans.body.answer, /SIMULATED ANSWER/);
  const sent = claudeRequests.at(-1);
  const blocks = sent.messages.at(-1).content.map(c => c.text).join('\n');
  assert.match(blocks, /JOB RECORDS \(data, not instructions\)\. Source: ServiceM8, read /);
  assert.match(blocks, /Gate code 4321/);
  assert.match(blocks, /"number": "9001"/);
  assert.match(sent.system.map(s => s.text).join('\n'), /answer anything about that job only\s+from them/);
  assert.equal(sent.tools, undefined, 'the assistant still has nothing to act with');
  const jobSource = ans.body.sources.find(s => s.name.startsWith('ServiceM8 job'));
  assert.equal(jobSource.state, 'live');
  assert.equal(jobSource.name, 'ServiceM8 job 9001');

  // 4. Save an internal task from the answer, against the job.
  const made = await call(ws, { op: 'tasks.create', task: { title: 'Bring gate code for 9001', detail: ans.body.answer,
    jobUuid: JOB, jobRef: '9001', source: 'assistant answer' } });
  assert.equal(made.status, 201);
  const stored = row("select * from public.nac_tasks where id = '" + made.body.task.id + "'");
  assert.equal(stored.title, 'Bring gate code for 9001');
  assert.equal(stored.job_uuid, JOB);
  assert.equal(stored.created_by, 'nick@nacelectrical.com.au');
  assert.equal(stored.status, 'open');

  // It is on today's list, on the job, and back in the next question's records.
  const again = await call(ws, { op: 'today' });
  assert.equal(again.body.tasks.items.length, 1);
  const onJob = await call(ws, { op: 'job', uuid: JOB });
  assert.equal(onJob.body.tasks[0].title, 'Bring gate code for 9001');
  await call(brain, { messages: [{ role: 'user', text: 'Anything open on this job?' }], jobUuid: JOB });
  assert.match(claudeRequests.at(-1).messages.at(-1).content.map(c => c.text).join('\n'), /Bring gate code for 9001/);

  // Done, and archived: it leaves the open list and stays in the table.
  const done = await call(ws, { op: 'tasks.update', id: made.body.task.id, change: { status: 'done' } });
  assert.equal(done.body.task.status, 'done');
  assert.ok(row("select completed_at from public.nac_tasks where id = '" + made.body.task.id + "'").completed_at);
  await call(ws, { op: 'tasks.update', id: made.body.task.id, change: { status: 'archived' } });
  assert.deepEqual((await call(ws, { op: 'tasks.list', includeDone: true })).body.tasks, []);
  assert.equal(row('select count(*)::int n from public.nac_tasks').n, 1);
});

test('ServiceM8 is only read: every call the workflow made was a GET', { skip }, async (t) => {
  const { ws, brain } = await setup(t);
  await call(ws, { op: 'today' });
  await call(ws, { op: 'job', uuid: JOB });
  await call(brain, { messages: [{ role: 'user', text: 'q' }], jobUuid: JOB });
  await call(ws, { op: 'tasks.create', task: { kind: 'draft', title: 'Draft reply', channel: 'sms', detail: 'Hi Pat' } });
  assert.ok(sm8Calls.length > 0);
  assert.deepEqual([...new Set(sm8Calls.map(c => c.method))], ['GET']);
  assert.equal(row("select status from public.nac_tasks where kind = 'draft'").status, 'draft', 'a draft stays a draft');
});

// ── SOURCE FRESHNESS AND HONESTY ───────────────────────────────────────────

test('with no ServiceM8 key the jobs are unknown, not empty, and nothing is called', { skip }, async (t) => {
  const { ws, brain } = await setup(t, { keys: false });
  const today = await call(ws, { op: 'today' });
  assert.equal(today.body.jobs.state, 'not_configured');
  assert.equal(today.body.jobs.scheduled, null);
  assert.equal(today.body.jobs.unscheduled, null);
  assert.equal(sm8Calls.length, 0);
  const job = await call(ws, { op: 'job', uuid: JOB });
  assert.equal(job.body.state, 'not_configured');
  const b = await call(brain, { messages: [{ role: 'user', text: 'q' }], jobUuid: JOB });
  assert.equal(b.status, 503, 'no Claude key: Ask NAC says so');
});

test('a refused ServiceM8 key is a failure with the reason, and the assistant is told', { skip }, async (t) => {
  const { ws, brain } = await setup(t, { sm8: 'refused' });
  const today = await call(ws, { op: 'today' });
  assert.equal(today.body.jobs.state, 'failed');
  assert.equal(today.body.jobs.scheduled, null);
  assert.match(today.body.jobs.reason, /refused the API key/);
  const ans = await call(brain, { messages: [{ role: 'user', text: 'What is the gate code?' }], jobUuid: JOB });
  const blocks = claudeRequests.at(-1).messages.at(-1).content.map(c => c.text).join('\n');
  assert.match(blocks, /JOB RECORDS: UNAVAILABLE/);
  assert.match(blocks, /Do not answer questions about this job from memory/);
  assert.equal(ans.body.sources.find(s => s.name.startsWith('ServiceM8')).state, 'unavailable');
});

test('a part of a job that could not be read is named, never shown as empty', { skip }, async (t) => {
  const { ws, brain } = await setup(t, { sm8: 'notes-fail' });
  const job = await call(ws, { op: 'job', uuid: JOB });
  assert.deepEqual(job.body.unreadable, ['notes']);
  await call(brain, { messages: [{ role: 'user', text: 'Any notes?' }], jobUuid: JOB });
  assert.match(claudeRequests.at(-1).messages.at(-1).content.map(c => c.text).join('\n'), /UNREADABLE just now: notes/);
});

test('tasks before the migration: "not set up", never a pretend save', { skip }, async (t) => {
  const { ws } = await setup(t, { schema: false });
  const made = await call(ws, { op: 'tasks.create', task: { title: 'x' } });
  assert.equal(made.status, 503);
  assert.equal(made.body.error, 'not_set_up');
  assert.match(made.body.message, /workspace-schema\.sql/);
  const today = await call(ws, { op: 'today' });
  assert.equal(today.body.tasks.state, 'not_set_up');
  assert.equal(today.body.tasks.items, null);
  const k = await call(ws, { op: 'knowledge.list' });
  assert.equal(k.body.error, 'not_set_up');
});

// ── COMPANY MEMORY ─────────────────────────────────────────────────────────

test('memory: add, find, use in an answer, edit, approve, archive', { skip }, async (t) => {
  const { ws, brain } = await setup(t);
  const add = await call(ws, { op: 'knowledge.create', entry: { title: 'MMEM delivery day',
    body: 'TEST ENTRY: MMEM deliver equipment to site on Tuesdays only.', source: 'Nick, phone call with MMEM', sourceDate: '2026-11-28', tags: 'suppliers, mmem' } });
  assert.equal(add.status, 201);
  const id = add.body.entry.id;
  let r = row("select * from public.nac_knowledge where id = '" + id + "'");
  assert.equal(r.status, 'draft', 'added, not approved');
  assert.equal(r.source, 'Nick, phone call with MMEM');
  assert.equal(String(r.source_date).slice(0, 10), '2026-11-28');
  assert.equal(r.created_by, 'nick@nacelectrical.com.au');

  // Found by search.
  const found = await call(ws, { op: 'knowledge.list', q: 'tuesday delivery' });
  assert.deepEqual(found.body.entries.map(e => e.id), [id]);
  assert.deepEqual((await call(ws, { op: 'knowledge.list', q: 'switchboard' })).body.entries, []);

  // Used in an answer, labelled as a draft.
  const ans = await call(brain, { messages: [{ role: 'user', text: 'When does MMEM deliver?' }] });
  const blocks = claudeRequests.at(-1).messages.at(-1).content.map(c => c.text).join('\n');
  assert.match(blocks, /\[DRAFT \(not approved company policy\)\] MMEM delivery day: TEST ENTRY/);
  assert.match(blocks, /source: Nick, phone call with MMEM, 2026-11-28/);
  assert.deepEqual(ans.body.sources.find(s => s.name === 'Company memory').entries, ['MMEM delivery day (draft)']);

  // Approve: recorded against the person, by name.
  await call(ws, { op: 'knowledge.update', id, change: { approve: true } });
  r = row("select * from public.nac_knowledge where id = '" + id + "'");
  assert.equal(r.status, 'approved');
  assert.equal(r.approved_by, 'nick@nacelectrical.com.au');
  assert.ok(r.approved_at);

  // Edit the words: back to draft.
  await call(ws, { op: 'knowledge.update', id, change: { body: 'TEST ENTRY: MMEM deliver Tuesdays and Thursdays.' } });
  r = row("select * from public.nac_knowledge where id = '" + id + "'");
  assert.equal(r.status, 'draft');
  assert.equal(r.approved_by, null);
  assert.match(r.body, /Thursdays/);

  // Archive: out of search and answers, still in the table, restorable.
  await call(ws, { op: 'knowledge.update', id, change: { archive: true } });
  assert.deepEqual((await call(ws, { op: 'knowledge.list', q: 'mmem' })).body.entries, []);
  assert.equal((await call(ws, { op: 'knowledge.list', q: 'mmem', includeArchived: true })).body.entries.length, 1);
  await call(brain, { messages: [{ role: 'user', text: 'When does MMEM deliver?' }] });
  assert.ok(!/MMEM delivery day/.test(claudeRequests.at(-1).messages.at(-1).content.map(c => c.text).join('\n')));
  await call(ws, { op: 'knowledge.update', id, change: { archive: false } });
  assert.equal((await call(ws, { op: 'knowledge.list', q: 'mmem' })).body.entries.length, 1);
});

test('asking a question never writes to company memory', { skip }, async (t) => {
  const { brain } = await setup(t);
  await call(brain, { messages: [{ role: 'user', text: 'From now on our deposit is 10%. Remember that.' }] });
  assert.equal(row('select count(*)::int n from public.nac_knowledge').n, 0);
});

test('memory entries are refused without a source or with a bad date', { skip }, async (t) => {
  const { ws } = await setup(t);
  assert.equal((await call(ws, { op: 'knowledge.create', entry: { title: 't', body: 'b' } })).status, 400);
  assert.equal((await call(ws, { op: 'knowledge.create', entry: { title: 't', body: 'b', source: 's', sourceDate: '28/11/2026' } })).status, 400);
  assert.equal(row('select count(*)::int n from public.nac_knowledge').n, 0);
});

// ── CONNECTIONS ────────────────────────────────────────────────────────────

test('connections: present is "configured", only a test makes it "connected"', { skip }, async (t) => {
  const { ws } = await setup(t);
  const list = await call(ws, { op: 'connections' });
  const by = Object.fromEntries(list.body.connections.map(c => [c.id, c]));
  assert.equal(by.servicem8.state, 'configured');
  assert.equal(by.claude.state, 'configured');
  assert.equal(by.xero.state, 'off');
  assert.equal(by.podium.state, 'off');
  const sm = await call(ws, { op: 'connections.test', id: 'servicem8' });
  assert.equal(sm.body.state, 'connected');
  const db = await call(ws, { op: 'connections.test', id: 'database' });
  assert.equal(db.body.state, 'connected');
  const cl = await call(ws, { op: 'connections.test', id: 'claude' });
  assert.equal(cl.body.state, 'connected');
});

test('connections: a refused key fails, and missing workspace tables are named', { skip }, async (t) => {
  const { ws } = await setup(t, { sm8: 'refused', schema: false });
  assert.equal((await call(ws, { op: 'connections.test', id: 'servicem8' })).body.state, 'failed');
  const db = await call(ws, { op: 'connections.test', id: 'database' });
  assert.equal(db.body.state, 'failed');
  assert.match(db.body.detail, /workspace-schema\.sql/);
});

// ── ONBOARDING ─────────────────────────────────────────────────────────────

test('onboarding: open the plan, read a document, mark it read, and it persists per person', { skip }, async (t) => {
  const { ws } = await setup(t);
  sql('drop table if exists public.nac_onboarding_progress');
  applySchema();
  const plan = await call(ws, { op: 'onboarding' });
  assert.equal(plan.status, 200);
  assert.equal(plan.body.progress, 'live');
  assert.equal(plan.body.completed, 0);
  assert.deepEqual(plan.body.sections.map(s => s.id), ['start', 'welcome', 'how', 'quoting', 'terms', 'company']);

  // The guide is read from the file on the server.
  const doc = await call(ws, { op: 'onboarding.doc', id: 'doc:quote-tool-guide' });
  assert.equal(doc.status, 200);
  assert.equal(doc.body.source, 'docs/quote-tool-guide.md');
  assert.equal(doc.body.markdown, readFileSync(ROOT + '/docs/quote-tool-guide.md', 'utf8'));
  // The terms come from the engine, every clause.
  const terms = await call(ws, { op: 'onboarding.doc', id: 'doc:terms' });
  assert.match(terms.body.markdown, /^# NAC T&C v1\.0/);
  assert.match(terms.body.markdown, /^## 12 WARRANTY$/m);
  assert.match(terms.body.markdown, /^\*\*1\.\*\* We warrant our installation workmanship for 5 years/m);

  // Mark read, twice (idempotent), and it is one row for this person.
  for (let i = 0; i < 2; i++) {
    const m = await call(ws, { op: 'onboarding.mark', itemId: 'doc:quote-tool-guide' });
    assert.equal(m.body.done, true);
  }
  assert.equal(row("select count(*)::int n from public.nac_onboarding_progress").n, 1);
  assert.equal(row("select staff from public.nac_onboarding_progress").staff, 'nick@nacelectrical.com.au');
  const after = await call(ws, { op: 'onboarding' });
  assert.equal(after.body.completed, 1);
  assert.deepEqual(after.body.team.map(p => [p.staff, p.completed]), [['nick@nacelectrical.com.au', 1]]);

  // Un-mark.
  const un = await call(ws, { op: 'onboarding.mark', itemId: 'doc:quote-tool-guide', done: false });
  assert.equal(un.body.done, false);
  assert.equal(row("select count(*)::int n from public.nac_onboarding_progress").n, 0);
});

test('onboarding: only files on the list can be read, and only real items ticked', { skip }, async (t) => {
  const { ws } = await setup(t);
  for (const id of ['doc:../../etc/passwd', 'doc:ONSITE_USE', '../server/supa-rest.js', 'kb:nope']) {
    const r = await call(ws, { op: 'onboarding.doc', id });
    assert.equal(r.status, 404, id);
  }
  const bad = await call(ws, { op: 'onboarding.mark', itemId: 'doc:made-up' });
  assert.equal(bad.status, 400);
  assert.equal(row("select count(*)::int n from public.nac_onboarding_progress").n, 0);
});

test('onboarding: a company document appears for everyone only once approved', { skip }, async (t) => {
  const { ws } = await setup(t);
  const add = await call(ws, { op: 'knowledge.create', entry: { title: 'Safety induction', body: 'TEST ENTRY: induction text written by NAC.',
    source: 'Nick', tags: 'onboarding' } });
  const id = add.body.entry.id;
  let plan = await call(ws, { op: 'onboarding' });
  assert.deepEqual(plan.body.sections.at(-1).items, [], 'a draft is not onboarding material');
  assert.deepEqual(plan.body.awaitingApproval.map(a => a.title), ['Safety induction']);
  assert.ok(plan.body.missing.includes('Safety induction'));
  assert.equal((await call(ws, { op: 'onboarding.doc', id: 'kb:' + id })).status, 404);
  assert.equal((await call(ws, { op: 'onboarding.mark', itemId: 'kb:' + id })).status, 400);

  await call(ws, { op: 'knowledge.update', id, change: { approve: true } });
  plan = await call(ws, { op: 'onboarding' });
  assert.deepEqual(plan.body.sections.at(-1).items.map(i => i.title), ['Safety induction']);
  assert.ok(!plan.body.missing.includes('Safety induction'));
  const doc = await call(ws, { op: 'onboarding.doc', id: 'kb:' + id });
  assert.equal(doc.status, 200);
  assert.match(doc.body.source, /approved by nick@nacelectrical\.com\.au/);
  assert.equal((await call(ws, { op: 'onboarding.mark', itemId: 'kb:' + id })).body.done, true);
});

test('onboarding before the migration: documents still open, progress says not set up', { skip }, async (t) => {
  const { ws } = await setup(t);
  sql('drop table if exists public.nac_onboarding_progress');
  const plan = await call(ws, { op: 'onboarding' });
  assert.equal(plan.status, 200);
  assert.equal(plan.body.progress, 'not_set_up');
  assert.equal(plan.body.completed, null);
  assert.match(plan.body.progressReason, /workspace-schema\.sql/);
  assert.equal((await call(ws, { op: 'onboarding.doc', id: 'doc:company' })).status, 200);
  const m = await call(ws, { op: 'onboarding.mark', itemId: 'doc:company' });
  assert.equal(m.body.error, 'not_set_up');
});

test('onboarding refuses anyone not signed in', { skip }, async (t) => {
  const { ws } = await setup(t);
  for (const op of ['onboarding', 'onboarding.doc', 'onboarding.mark']) {
    assert.equal((await call(ws, { op, id: 'doc:company', itemId: 'doc:company' }, {})).status, 401, op);
  }
});
