// ─────────────────────────────────────────────────────────────────────────────
// THE NAC WORKSPACE — server side.
//
// POST /api/workspace { op, ...fields }    NAC staff only, every operation.
//
//   today              today's ServiceM8 jobs, open tasks, storage state
//   job                one ServiceM8 job with its notes, visits, contacts, tasks
//   tasks.list         open tasks and drafts (optionally for one job)
//   tasks.create       an internal task, or a draft for Nick to send himself
//   tasks.update       status / title / detail / due date
//   knowledge.list     company memory, searched
//   knowledge.create   a new entry: draft unless approved by the person adding it
//   knowledge.update   edit, approve, un-approve, archive, restore
//   connections        what is configured, without calling anything
//   connections.test   call one connection now and report what it said
//
// WHAT IT NEVER DOES
//
// Send a message, buy anything, change a booking or write to accounts. A draft
// is text in NAC's own table. ServiceM8 is read, not written. The integrations
// that do write (job creation on acceptance, Podium) keep the authorisation
// they already had: nothing here switches them on.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { requireStaff } = require('./staff-auth.js');
const { supa, missingTable } = require('./supa-rest.js');
const sm8 = require('./servicem8-read.js');

const SETUP_HINT = 'Run designer/workspace-schema.sql in the Supabase SQL editor.';

/** A storage failure, said plainly: not set up, or not reachable. */
function storageError(r, what) {
  if (missingTable(r)) return { status: 503, body: { error: 'not_set_up', message: what + ' are not set up yet. ' + SETUP_HINT } };
  if (r.status === 0) return { status: 503, body: { error: 'storage_unavailable', message: r.error || 'The database could not be reached.' } };
  return { status: 502, body: { error: 'storage_failed', message: 'The database refused the request (HTTP ' + r.status + ').' } };
}

const enc = encodeURIComponent;

async function listTasks({ jobUuid = null, includeDone = false } = {}) {
  let path = '/rest/v1/nac_tasks?select=*&order=created_at.desc&limit=300&status=neq.archived';
  if (jobUuid) path += '&job_uuid=eq.' + enc(jobUuid);
  const r = await supa(path);
  if (r.status !== 200 || !Array.isArray(r.body)) return { ok: false, r };
  const tasks = includeDone ? r.body : r.body.filter(t => t.status !== 'done');
  return { ok: true, tasks };
}

async function readTask(id) {
  const r = await supa('/rest/v1/nac_tasks?select=*&id=eq.' + enc(id));
  return r.status === 200 && Array.isArray(r.body) ? { ok: true, task: r.body[0] || null } : { ok: false, r };
}

async function listKnowledge() {
  const r = await supa('/rest/v1/nac_knowledge?select=*&order=updated_at.desc&limit=2000');
  return r.status === 200 && Array.isArray(r.body) ? { ok: true, entries: r.body } : { ok: false, r };
}

async function readKnowledge(id) {
  const r = await supa('/rest/v1/nac_knowledge?select=*&id=eq.' + enc(id));
  return r.status === 200 && Array.isArray(r.body) ? { ok: true, entry: r.body[0] || null } : { ok: false, r };
}

// ── ONBOARDING ─────────────────────────────────────────────────────────────

const ROOT = path.join(__dirname, '..');

async function myProgress(who) {
  const r = await supa('/rest/v1/nac_onboarding_progress?select=item_id,completed_at&staff=eq.' + enc(who));
  return r.status === 200 && Array.isArray(r.body) ? { ok: true, rows: r.body } : { ok: false, r };
}

/** NAC's T&C as the reader shows it: clause headings as headings, sub-clauses as paragraphs. */
function termsMarkdown(label, body) {
  return '# ' + label + '\n\n' + String(body).split(/\n{2,}/).map(p => {
    const t = p.trim();
    if (/^\d+(\.\d+)? [A-Z][A-Z ,&'()-]+$/.test(t)) return '## ' + t;
    const n = /^(\d+)\. ([\s\S]*)$/.exec(t);
    return n ? '**' + n[1] + '.** ' + n[2] : t;
  }).join('\n\n');
}

async function onboardingDoc(id, ws) {
  const ob = await import('../designer/engines/onboarding.mjs');
  const md = await import('../designer/engines/markdown.mjs');
  const item = ob.ONBOARDING_PLAN.flatMap(s => s.items).find(i => i.id === id);
  if (item && item.kind === 'doc') {
    const rel = ob.ONBOARDING_FILES[item.file];
    let text;
    try { text = fs.readFileSync(path.join(ROOT, rel), 'utf8'); }
    catch (e) { return { status: 503, body: { error: 'doc_unavailable', message: 'That document could not be read on the server.' } }; }
    return { status: 200, body: { id, title: item.title, source: rel, markdown: text, minutes: md.readingMinutes(text) } };
  }
  if (item && item.kind === 'terms') {
    const t = await import('../designer/engines/nac-terms.mjs');
    const text = termsMarkdown(t.NAC_TERMS_LABEL, t.NAC_TERMS_BODY);
    return { status: 200, body: { id, title: item.title, source: 'designer/engines/nac-terms.mjs', markdown: text, minutes: md.readingMinutes(text) } };
  }
  if (/^kb:/.test(id)) {
    const k = await listKnowledge();
    if (!k.ok) return storageError(k.r, 'Company memory');
    const doc = ob.companyDocs(k.entries).find(d => d.id === id);
    // Only an approved, live entry tagged onboarding is onboarding material.
    if (!doc) return { status: 404, body: { error: 'Not an onboarding document.' } };
    const e = k.entries.find(x => x.id === doc.entryId);
    return { status: 200, body: { id, title: e.title, markdown: e.body, minutes: md.readingMinutes(e.body),
      source: e.source + ', ' + doc.sourceDate + ' (approved by ' + e.approved_by + ')' } };
  }
  return { status: 404, body: { error: 'No such onboarding document.' } };
}

// ── CONNECTIONS ────────────────────────────────────────────────────────────
//
// Four states, as the board already uses them: connected (answered just now),
// configured (a credential is present, not yet tested), off (not configured)
// and failed. A credential being present is never shown as connected.

function connectionList() {
  const has = (k) => !!process.env[k];
  return [
    { id: 'database', name: 'NAC database (quotes, tasks, memory)', testable: true,
      state: has('SUPABASE_KEY') ? 'configured' : 'off',
      detail: has('SUPABASE_KEY') ? 'Service key present. Press Test to check it answers.' : 'SUPABASE_KEY is not set on the server.' },
    { id: 'servicem8', name: 'ServiceM8 (jobs, read only here)', testable: true,
      state: has('SERVICEM8_API_KEY') ? 'configured' : 'off',
      detail: has('SERVICEM8_API_KEY') ? 'API key present. Press Test to check it is accepted.' : 'SERVICEM8_API_KEY is not set on the server.' },
    { id: 'claude', name: 'Ask NAC (Claude)', testable: true,
      state: has('ANTHROPIC_API_KEY') ? 'configured' : 'off',
      detail: has('ANTHROPIC_API_KEY') ? 'API key present. Press Test to check it is accepted.' : 'ANTHROPIC_API_KEY is not set on the server.' },
    { id: 'ops', name: 'Ops assistant link (/api/ops)', testable: false,
      state: has('NAC_OPS_KEYS') ? 'configured' : 'off',
      detail: has('NAC_OPS_KEYS') ? 'An integration key is issued. The assistant calls in; there is nothing to call out to.'
        : 'No integration key issued, so the surface refuses every call.' },
    { id: 'xero', name: 'Xero (bookkeeping)', testable: false, state: 'off',
      detail: 'Not connected to this application. Deposits are confirmed by hand; nothing here writes to accounts.' },
    { id: 'podium', name: 'Podium (customer messages)', testable: false, state: 'off',
      detail: 'Not connected. Messages are copied into Podium and sent there by hand.' }
  ];
}

/** Set only by tools/workspace-preview.mjs. Never set on a deployment. */
const SIMULATED = () => process.env.NAC_PREVIEW_SIMULATED === '1';

async function testConnection(id) {
  const out = await testConnectionInner(id);
  if (SIMULATED() && (id === 'servicem8' || id === 'claude') && out.body && out.body.detail) {
    out.body.detail = 'SIMULATED (local preview, not the real service). ' + out.body.detail;
  }
  return out;
}

async function testConnectionInner(id) {
  const base = connectionList().find(c => c.id === id);
  if (!base) return { status: 400, body: { error: 'Unknown connection.' } };
  if (!base.testable) return { status: 200, body: { ...base, testedAt: null } };
  if (base.state === 'off') return { status: 200, body: { ...base, testedAt: new Date().toISOString() } };
  const testedAt = new Date().toISOString();
  const started = Date.now();
  if (id === 'database') {
    const r = await supa('/rest/v1/nac_quote_issues?select=token&limit=1');
    if (r.status !== 200) return { status: 200, body: { ...base, testedAt, state: 'failed',
      detail: r.status === 0 ? (r.error || 'No answer.') : 'HTTP ' + r.status } };
    // The workspace's own tables, which are a separate migration.
    const t = await supa('/rest/v1/nac_tasks?select=id&limit=1');
    const k = await supa('/rest/v1/nac_knowledge?select=id&limit=1');
    if (missingTable(t) || missingTable(k)) {
      return { status: 200, body: { ...base, testedAt, state: 'failed',
        detail: 'Quotes answer, but tasks and memory are not set up. ' + SETUP_HINT } };
    }
    return { status: 200, body: { ...base, testedAt, state: 'connected',
      detail: 'Quotes, tasks and memory answered in ' + (Date.now() - started) + ' ms.' } };
  }
  if (id === 'servicem8') {
    const c = await sm8.check();
    return { status: 200, body: { ...base, testedAt, state: c.state === 'live' ? 'connected' : 'failed',
      detail: c.detail || c.reason } };
  }
  if (id === 'claude') {
    // Listing models costs nothing and proves the key is accepted.
    try {
      const r = await fetch('https://api.anthropic.com/v1/models?limit=1', {
        headers: { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' } });
      return { status: 200, body: { ...base, testedAt, state: r.ok ? 'connected' : 'failed',
        detail: r.ok ? 'Key accepted. Answered in ' + (Date.now() - started) + ' ms.'
          : (r.status === 401 ? 'The key was refused (HTTP 401).' : 'HTTP ' + r.status) } };
    } catch (e) {
      return { status: 200, body: { ...base, testedAt, state: 'failed', detail: 'No answer: ' + e.message } };
    }
  }
  return { status: 400, body: { error: 'Unknown connection.' } };
}

// ── OPERATIONS ─────────────────────────────────────────────────────────────

async function run(op, body, who, ws) {
  switch (op) {
    case 'today': {
      const day = ws.nacDay();
      const [raw, tasks] = await Promise.all([sm8.today(day), listTasks()]);
      const jobs = ws.todaysJobs({ ...raw, day });
      return { status: 200, body: {
        day, generatedAt: new Date().toISOString(),
        simulated: SIMULATED() ? 'Local preview: ServiceM8 jobs and Claude answers are SIMULATED test data.' : null,
        jobs: { ...jobs, partial: raw.partial || null },
        tasks: tasks.ok ? { state: 'live', items: tasks.tasks }
          : { state: missingTable(tasks.r) ? 'not_set_up' : 'failed', items: null,
              reason: storageError(tasks.r, 'Tasks').body.message }
      } };
    }

    case 'job': {
      const rec = await sm8.jobRecords(String(body.uuid || ''));
      if (rec.state !== 'live') return { status: 200, body: { state: rec.state, reason: rec.reason, fetchedAt: rec.fetchedAt } };
      const card = ws.jobCard(rec.job, { company: rec.company, activities: rec.activities, staff: rec.staff });
      const tasks = await listTasks({ jobUuid: rec.job.uuid, includeDone: true });
      const records = ws.jobRecordsForAssistant({ ...rec, card, tasks: tasks.ok ? tasks.tasks : [] });
      return { status: 200, body: {
        state: 'live', fetchedAt: rec.fetchedAt, card, records,
        unreadable: rec.unreadable,
        tasks: tasks.ok ? tasks.tasks : null
      } };
    }

    case 'tasks.list': {
      const t = await listTasks({ jobUuid: body.jobUuid || null, includeDone: !!body.includeDone });
      return t.ok ? { status: 200, body: { tasks: t.tasks } } : storageError(t.r, 'Tasks');
    }

    case 'tasks.create': {
      const made = ws.newTask(body.task || {}, { id: crypto.randomUUID(), by: who });
      if (!made.ok) return { status: 400, body: { error: made.error } };
      const r = await supa('/rest/v1/nac_tasks', { method: 'POST', body: made.task, prefer: 'return=representation' });
      if (r.status !== 201 && r.status !== 200) return storageError(r, 'Tasks');
      // Read it back: a task is only "saved" when the database has it.
      const back = await readTask(made.task.id);
      if (!back.ok || !back.task) return { status: 502, body: { error: 'storage_failed', message: 'The task did not read back after saving.' } };
      return { status: 201, body: { task: back.task } };
    }

    case 'tasks.update': {
      const cur = await readTask(String(body.id || ''));
      if (!cur.ok) return storageError(cur.r, 'Tasks');
      const change = ws.taskChange(cur.task, body.change || {});
      if (!change.ok) return { status: cur.task ? 400 : 404, body: { error: change.error } };
      const r = await supa('/rest/v1/nac_tasks?id=eq.' + enc(cur.task.id),
        { method: 'PATCH', body: change.patch, prefer: 'return=representation' });
      if (r.status !== 200 || !Array.isArray(r.body) || !r.body[0]) return storageError(r, 'Tasks');
      return { status: 200, body: { task: r.body[0] } };
    }

    case 'knowledge.list': {
      const k = await listKnowledge();
      if (!k.ok) return storageError(k.r, 'Company memory');
      const entries = ws.searchKnowledge(k.entries, String(body.q || ''),
        { includeArchived: !!body.includeArchived, limit: 100 });
      return { status: 200, body: { entries, total: k.entries.filter(e => !e.archived_at).length } };
    }

    case 'knowledge.create': {
      const made = ws.newKnowledge(body.entry || {}, { id: crypto.randomUUID(), by: who });
      if (!made.ok) return { status: 400, body: { error: made.error } };
      const r = await supa('/rest/v1/nac_knowledge', { method: 'POST', body: made.entry, prefer: 'return=representation' });
      if (r.status !== 201 && r.status !== 200) return storageError(r, 'Company memory');
      const back = await readKnowledge(made.entry.id);
      if (!back.ok || !back.entry) return { status: 502, body: { error: 'storage_failed', message: 'The entry did not read back after saving.' } };
      return { status: 201, body: { entry: back.entry } };
    }

    case 'knowledge.update': {
      const cur = await readKnowledge(String(body.id || ''));
      if (!cur.ok) return storageError(cur.r, 'Company memory');
      const change = ws.knowledgeChange(cur.entry, body.change || {}, { by: who });
      if (!change.ok) return { status: cur.entry ? 400 : 404, body: { error: change.error } };
      const r = await supa('/rest/v1/nac_knowledge?id=eq.' + enc(cur.entry.id),
        { method: 'PATCH', body: change.patch, prefer: 'return=representation' });
      if (r.status !== 200 || !Array.isArray(r.body) || !r.body[0]) return storageError(r, 'Company memory');
      return { status: 200, body: { entry: r.body[0] } };
    }

    case 'onboarding': {
      const ob = await import('../designer/engines/onboarding.mjs');
      const [k, mine, all] = await Promise.all([listKnowledge(), myProgress(who),
        supa('/rest/v1/nac_onboarding_progress?select=staff,item_id,completed_at&order=completed_at.desc&limit=5000')]);
      const entries = k.ok ? k.entries : null;
      const plan = ob.planFor({ entries, progress: mine.ok ? mine.rows : null });
      // Team progress counts only items that are still in the plan.
      const live = new Set(plan.sections.flatMap(s => s.items.map(i => i.id)));
      const team = all.status === 200 && Array.isArray(all.body)
        ? ob.teamProgress(all.body.filter(r => live.has(r.item_id)), plan.total) : null;
      return { status: 200, body: { ...plan, me: who, team,
        progress: mine.ok ? 'live' : (missingTable(mine.r) ? 'not_set_up' : 'failed'),
        progressReason: mine.ok ? null : storageError(mine.r, 'Onboarding progress').body.message } };
    }

    case 'onboarding.doc':
      return onboardingDoc(String(body.id || ''), ws);

    case 'onboarding.mark': {
      const ob = await import('../designer/engines/onboarding.mjs');
      const itemId = String(body.itemId || '');
      const k = /^kb:/.test(itemId) ? await listKnowledge() : { ok: true, entries: [] };
      if (!k.ok) return storageError(k.r, 'Company memory');
      if (!ob.isKnownItem(itemId, k.entries)) return { status: 400, body: { error: 'Not an onboarding item.' } };
      const id = who + '|' + itemId;
      const r = body.done === false
        ? await supa('/rest/v1/nac_onboarding_progress?id=eq.' + enc(id), { method: 'DELETE' })
        : await supa('/rest/v1/nac_onboarding_progress', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal',
            body: { id, staff: who, item_id: itemId, completed_at: new Date().toISOString() } });
      if (![200, 201, 204].includes(r.status)) return storageError(r, 'Onboarding progress');
      const mine = await myProgress(who);
      if (!mine.ok) return storageError(mine.r, 'Onboarding progress');
      return { status: 200, body: { itemId, done: mine.rows.some(p => p.item_id === itemId) } };
    }

    case 'connections':
      return { status: 200, body: { connections: connectionList(), checkedAt: null } };

    case 'connections.test':
      return testConnection(String(body.id || ''));

    default:
      return { status: 400, body: { error: 'Unknown operation.' } };
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const who = await requireStaff(req, res, 'the NAC workspace');
  if (!who) return;
  const ws = await import('../designer/engines/workspace.mjs');
  const body = req.body || {};
  try {
    const out = await run(String(body.op || ''), body, who, ws);
    return res.status(out.status).json(out.body);
  } catch (e) {
    return res.status(500).json({ error: 'workspace_failed', message: e.message });
  }
};

module.exports.listKnowledge = listKnowledge;
module.exports.listTasks = listTasks;
module.exports.connectionList = connectionList;
