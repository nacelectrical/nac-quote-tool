// ─────────────────────────────────────────────────────────────────────────────
// THE NAC WORKSPACE: the logic, with no network and no database.
//
// Nick, 29 November 2026: "Nick opens NAC → sees today's available jobs and
// attention items → opens a job → asks a question about it → gets an answer
// supported by its records → saves an internal task."
//
// Everything here is pure so it can be tested on its own. server/workspace.js
// does the fetching and the storing; this decides what the records mean.
//
// THE RULES IT KEEPS, AND WHY
//
//   · A source that could not be read is NULL, never []. "No jobs today" and
//     "ServiceM8 could not be reached" are different facts, and a briefing that
//     confuses them is one Nick stops trusting the first time it is wrong.
//   · Every record says where it came from and when it was read.
//   · A job's details are what ServiceM8 holds. Nothing is filled in.
//   · Company memory is a DRAFT until somebody approves it, by name.
// ─────────────────────────────────────────────────────────────────────────────

const str = (v) => (v === null || v === undefined) ? '' : String(v);
const trimmed = (v) => str(v).trim();

/** NAC is in Queensland: no daylight saving, always UTC+10. */
export const NAC_TZ = 'Australia/Brisbane';

/** Today's date at NAC, as YYYY-MM-DD. */
export function nacDay(now = new Date()) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: NAC_TZ, year: 'numeric',
    month: '2-digit', day: '2-digit' }).formatToParts(now);
  const get = (t) => p.find(x => x.type === t).value;
  return get('year') + '-' + get('month') + '-' + get('day');
}

/** How long ago something was read, in words. */
export function freshness(fetchedAt, now = new Date()) {
  if (!fetchedAt) return 'never read';
  const s = Math.max(0, Math.round((now - new Date(fetchedAt)) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 24) return h + ' h ago';
  return Math.round(h / 24) + ' days ago';
}

/** A source's state, said plainly. */
export const SOURCE_STATE = Object.freeze({
  LIVE: 'live',                    // read just now and answered
  NOT_CONFIGURED: 'not_configured',// no credential: nothing was asked
  FAILED: 'failed'                 // asked, and it did not answer properly
});

// ── SERVICEM8 RECORDS → WHAT THE WORKSPACE SHOWS ──────────────────────────

/** ServiceM8 dates are "YYYY-MM-DD HH:MM:SS" in the account's local time. */
const sm8Time = (v) => {
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}):(\d{2})/.exec(str(v));
  if (!m || m[1] === '0000-00-00') return null;
  return { date: m[1], time: m[2] + ':' + m[3] };
};

const personName = (p) => p ? trimmed([p.first, p.last].filter(Boolean).join(' ')) || null : null;

/** One job as a card. Only fields ServiceM8 actually returned. */
export function jobCard(job, { company = null, activities = [], staff = {} } = {}) {
  const j = job || {};
  const visits = (activities || [])
    .filter(a => a && a.job_uuid === j.uuid && str(a.active) !== '0')
    .map(a => ({
      start: sm8Time(a.start_date), end: sm8Time(a.end_date),
      scheduled: str(a.activity_was_scheduled) === '1',
      staff: personName(staff[a.staff_uuid]) || null
    }))
    .filter(v => v.start)
    .sort((a, b) => (a.start.date + a.start.time).localeCompare(b.start.date + b.start.time));
  return {
    uuid: j.uuid || null,
    ref: trimmed(j.generated_job_id) || null,
    status: trimmed(j.status) || null,
    address: trimmed(j.job_address) || null,
    description: trimmed(j.job_description) || null,
    client: company ? trimmed(company.name) || null : null,
    visits
  };
}

/**
 * The briefing's jobs.
 *
 * `scheduled` is every job with a visit booked today. `unscheduled` is every
 * active Work Order with no visit at all: work NAC has won and not yet put in
 * the diary, which is an attention item, not a quiet list.
 *
 * Any of the inputs being null means that source was not read, and the result
 * says so rather than reporting an empty day.
 */
export function todaysJobs({ state, fetchedAt = null, reason = null, day,
                             activities = null, workOrders = null, jobs = [],
                             companies = {}, staff = {} } = {}) {
  if (state !== SOURCE_STATE.LIVE || activities === null || workOrders === null) {
    return { state: state || SOURCE_STATE.FAILED, fetchedAt, reason,
             scheduled: null, unscheduled: null };
  }
  const byUuid = new Map();
  for (const j of [...(jobs || []), ...(workOrders || [])]) if (j && j.uuid) byUuid.set(j.uuid, j);
  const todays = (activities || []).filter(a => a && str(a.active) !== '0'
    && str(a.activity_was_scheduled) === '1' && sm8Time(a.start_date)?.date === day);
  const scheduledUuids = [...new Set(todays.map(a => a.job_uuid))];
  const card = (uuid) => {
    const j = byUuid.get(uuid);
    if (!j) return null;
    return jobCard(j, { company: companies[j.company_uuid], activities, staff });
  };
  const scheduled = scheduledUuids.map(card).filter(Boolean)
    .sort((a, b) => (a.visits.find(v => v.start.date === day)?.start.time || '')
      .localeCompare(b.visits.find(v => v.start.date === day)?.start.time || ''));
  const hasAnyVisit = new Set((activities || []).filter(a => str(a.active) !== '0'
    && str(a.activity_was_scheduled) === '1').map(a => a.job_uuid));
  const unscheduled = (workOrders || [])
    .filter(j => j && str(j.active) !== '0' && !hasAnyVisit.has(j.uuid))
    .map(j => jobCard(j, { company: companies[j.company_uuid], activities, staff }));
  return { state, fetchedAt, reason: null, scheduled, unscheduled };
}

/**
 * The records of one job, as the assistant is given them: each one labelled
 * with its source and when it was read. This is an allowlist: nothing not
 * named here reaches the model.
 */
export function jobRecordsForAssistant(rec) {
  if (!rec || rec.state !== SOURCE_STATE.LIVE || !rec.job) return null;
  const c = rec.card || jobCard(rec.job, rec);
  return {
    source: 'ServiceM8',
    fetchedAt: rec.fetchedAt,
    job: {
      number: c.ref, status: c.status, address: c.address, description: c.description,
      client: c.client,
      workDone: trimmed(rec.job.work_done_description) || null,
      quoteDate: sm8Time(rec.job.quote_date)?.date || null,
      workOrderDate: sm8Time(rec.job.work_order_date)?.date || null,
      completionDate: sm8Time(rec.job.completion_date)?.date || null,
      totalInvoiceAmount: rec.job.total_invoice_amount ?? null
    },
    visits: c.visits,
    contacts: (rec.contacts || []).map(p => ({
      name: personName(p), type: trimmed(p.type) || null,
      phone: trimmed(p.mobile) || trimmed(p.phone) || null, email: trimmed(p.email) || null
    })),
    notes: (rec.notes || []).filter(n => str(n.active) !== '0').map(n => ({
      date: sm8Time(n.create_date)?.date || null, text: trimmed(n.note).slice(0, 2000)
    })).filter(n => n.text),
    tasks: (rec.tasks || []).map(t => ({ title: t.title, status: t.status, kind: t.kind }))
  };
}

// ── TASKS AND DRAFTS ───────────────────────────────────────────────────────

export const TASK_KINDS = Object.freeze(['task', 'draft']);
export const DRAFT_CHANNELS = Object.freeze(['email', 'sms', 'call', 'note']);
const TASK_STATUS = { task: ['open', 'done', 'archived'], draft: ['draft', 'done', 'archived'] };

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(str(v));

/**
 * A new task or draft, checked. Refused with a reason rather than repaired.
 * @returns {{ok:true, task}|{ok:false, error}}
 */
export function newTask(input = {}, { id, by, now = new Date() } = {}) {
  const kind = TASK_KINDS.includes(input.kind) ? input.kind : 'task';
  const title = trimmed(input.title).slice(0, 200);
  if (!title) return { ok: false, error: 'A task needs a title.' };
  if (input.dueDate && !isDate(input.dueDate)) return { ok: false, error: 'The due date must be YYYY-MM-DD.' };
  if (kind === 'draft' && input.channel && !DRAFT_CHANNELS.includes(input.channel)) {
    return { ok: false, error: 'Unknown draft channel.' };
  }
  const stamp = now.toISOString();
  return { ok: true, task: {
    id, kind, title,
    detail: trimmed(input.detail).slice(0, 8000) || null,
    channel: kind === 'draft' ? (input.channel || 'note') : null,
    status: kind === 'draft' ? 'draft' : 'open',
    due_date: input.dueDate || null,
    job_uuid: trimmed(input.jobUuid) || null,
    job_ref: trimmed(input.jobRef) || null,
    source: trimmed(input.source).slice(0, 80) || 'manual',
    created_by: by, created_at: stamp, updated_at: stamp, completed_at: null
  } };
}

/** A change to a task: status, title, detail or due date. Nothing else. */
export function taskChange(existing, input = {}, { now = new Date() } = {}) {
  if (!existing) return { ok: false, error: 'No such task.' };
  const patch = {};
  if (input.status !== undefined) {
    if (!TASK_STATUS[existing.kind]?.includes(input.status)) return { ok: false, error: 'Unknown status.' };
    patch.status = input.status;
    patch.completed_at = input.status === 'done' ? now.toISOString() : null;
  }
  if (input.title !== undefined) {
    const t = trimmed(input.title).slice(0, 200);
    if (!t) return { ok: false, error: 'A task needs a title.' };
    patch.title = t;
  }
  if (input.detail !== undefined) patch.detail = trimmed(input.detail).slice(0, 8000) || null;
  if (input.dueDate !== undefined) {
    if (input.dueDate && !isDate(input.dueDate)) return { ok: false, error: 'The due date must be YYYY-MM-DD.' };
    patch.due_date = input.dueDate || null;
  }
  if (!Object.keys(patch).length) return { ok: false, error: 'Nothing to change.' };
  patch.updated_at = now.toISOString();
  return { ok: true, patch };
}

// ── COMPANY MEMORY ─────────────────────────────────────────────────────────

/**
 * A new knowledge entry. It is a DRAFT unless the person adding it asks for
 * it to be approved, and then the approval is recorded against them, by name.
 */
export function newKnowledge(input = {}, { id, by, now = new Date() } = {}) {
  const title = trimmed(input.title).slice(0, 200);
  const body = trimmed(input.body).slice(0, 8000);
  const source = trimmed(input.source).slice(0, 300);
  if (!title) return { ok: false, error: 'An entry needs a title.' };
  if (!body) return { ok: false, error: 'An entry needs some content.' };
  if (!source) return { ok: false, error: 'Say where this came from.' };
  const sourceDate = input.sourceDate || nacDay(now);
  if (!isDate(sourceDate)) return { ok: false, error: 'The source date must be YYYY-MM-DD.' };
  const stamp = now.toISOString();
  const approve = input.approve === true;
  return { ok: true, entry: {
    id, title, body, source, source_date: sourceDate,
    tags: tagList(input.tags).join(', ') || null,
    status: approve ? 'approved' : 'draft',
    created_by: by,
    approved_by: approve ? by : null,
    approved_at: approve ? stamp : null,
    archived_at: null, created_at: stamp, updated_at: stamp
  } };
}

/**
 * An edit. Changing the words of an APPROVED entry puts it back to draft: an
 * approval was given to particular words, not to whatever they later become.
 */
export function knowledgeChange(existing, input = {}, { by, now = new Date() } = {}) {
  if (!existing) return { ok: false, error: 'No such entry.' };
  const stamp = now.toISOString();
  const patch = {};
  for (const [key, col, max] of [['title', 'title', 200], ['body', 'body', 8000], ['source', 'source', 300]]) {
    if (input[key] === undefined) continue;
    const v = trimmed(input[key]).slice(0, max);
    if (!v) return { ok: false, error: 'The ' + key + ' cannot be empty.' };
    if (v !== existing[col]) patch[col] = v;
  }
  if (input.sourceDate !== undefined) {
    if (!isDate(input.sourceDate)) return { ok: false, error: 'The source date must be YYYY-MM-DD.' };
    if (input.sourceDate !== str(existing.source_date).slice(0, 10)) patch.source_date = input.sourceDate;
  }
  if (input.tags !== undefined) patch.tags = tagList(input.tags).join(', ') || null;
  const wordsChanged = ['title', 'body', 'source', 'source_date'].some(k => k in patch);
  if (wordsChanged && existing.status === 'approved' && input.approve !== true) {
    patch.status = 'draft'; patch.approved_by = null; patch.approved_at = null;
  }
  if (input.approve === true) {
    patch.status = 'approved'; patch.approved_by = by; patch.approved_at = stamp;
  } else if (input.approve === false && existing.status === 'approved') {
    patch.status = 'draft'; patch.approved_by = null; patch.approved_at = null;
  }
  if (input.archive === true) patch.archived_at = stamp;
  if (input.archive === false) patch.archived_at = null;
  if (!Object.keys(patch).length) return { ok: false, error: 'Nothing to change.' };
  patch.updated_at = stamp;
  return { ok: true, patch };
}

function tagList(v) {
  const list = Array.isArray(v) ? v : str(v).split(',');
  return [...new Set(list.map(t => trimmed(t).toLowerCase()).filter(Boolean))].slice(0, 12);
}

/** Words that say nothing about which entry a question is about. */
const STOP = new Set(['the', 'and', 'for', 'are', 'was', 'what', 'when', 'where', 'which', 'who', 'why', 'how',
  'does', 'did', 'our', 'you', 'can', 'with', 'this', 'that', 'there', 'have', 'has', 'from', 'about', 'any',
  'tell', 'into', 'should', 'would', 'could', 'they', 'them', 'their', 'job', 'nac']);

const words = (s) => str(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ')
  .split(' ').filter(w => w.length > 1);

/**
 * Search company memory. Every word must appear somewhere in the entry; the
 * title counts most. Archived entries are left out unless asked for.
 */
export function searchKnowledge(entries = [], query = '', { includeArchived = false, limit = 50 } = {}) {
  const terms = [...new Set(words(query))];
  const live = (entries || []).filter(e => e && (includeArchived || !e.archived_at));
  if (!terms.length) {
    return live.slice().sort((a, b) => str(b.updated_at).localeCompare(str(a.updated_at))).slice(0, limit);
  }
  const scored = [];
  for (const e of live) {
    const fields = { title: words(e.title), tags: words(e.tags), body: words(e.body), source: words(e.source) };
    let score = 0, all = true;
    for (const t of terms) {
      const hit = (list) => list.some(w => w === t || w.startsWith(t));
      const s = (hit(fields.title) ? 5 : 0) + (hit(fields.tags) ? 3 : 0)
        + (hit(fields.body) ? 1 : 0) + (hit(fields.source) ? 1 : 0);
      if (!s) { all = false; break; }
      score += s;
    }
    if (all) scored.push({ e, score: score + (e.status === 'approved' ? 0.5 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score || str(b.e.updated_at).localeCompare(str(a.e.updated_at)))
    .slice(0, limit).map(x => x.e);
}

/** Company memory as the assistant is given it: approved first, labelled. */
export function knowledgeForAssistant(entries = [], { question = '', max = 30 } = {}) {
  const live = (entries || []).filter(e => e && !e.archived_at);
  // A question is a sentence, not a search: "when does MMEM deliver?" should
  // find the MMEM entry without "when" and "does" having to match too. So the
  // entries are ranked by how many of the question's meaningful words they
  // contain, and any entry with at least one comes along.
  const terms = [...new Set(words(question))].filter(t => t.length > 2 && !STOP.has(t));
  const relevant = terms.length ? live.map(e => {
    const title = words(e.title + ' ' + e.tags);
    const all = words(e.title + ' ' + e.tags + ' ' + e.body + ' ' + e.source);
    const hit = (list, t) => list.some(w => w === t || (t.length > 3 && w.startsWith(t)) || (w.length > 3 && t.startsWith(w)));
    const score = terms.reduce((n, t) => n + (hit(title, t) ? 3 : hit(all, t) ? 1 : 0), 0);
    return { e, score };
  }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).map(x => x.e) : [];
  // Then every other approved entry, up to the cap: approved company
  // knowledge is small and always worth having in front of it.
  const seen = new Set(relevant.map(e => e.id));
  const rest = live.filter(e => e.status === 'approved' && !seen.has(e.id))
    .sort((a, b) => str(b.updated_at).localeCompare(str(a.updated_at)));
  return [...relevant, ...rest].slice(0, max).map(e => ({
    title: e.title, body: e.body, source: e.source,
    sourceDate: str(e.source_date).slice(0, 10),
    status: e.status === 'approved' ? 'APPROVED' : 'DRAFT (not approved company policy)',
    approvedBy: e.approved_by || null
  }));
}
