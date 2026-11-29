// ─────────────────────────────────────────────────────────────────────────────
// SERVICEM8, READ ONLY, FOR THE WORKSPACE.
//
// The same key the job handover already uses (SERVICEM8_API_KEY), and nothing
// here writes: no job, note, booking or contact is created or changed. Every
// answer carries its state — live, not configured, or failed with the reason —
// and a source that was not read comes back as null, never as an empty list.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const API = 'https://api.servicem8.com/api_1.0/';
const TIMEOUT_MS = 12000;

const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
const UUID = /^[0-9a-f-]{8,64}$/i;

async function get(path) {
  const KEY = process.env.SERVICEM8_API_KEY;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(API + path, {
      headers: { 'X-Api-Key': KEY, Accept: 'application/json' }, signal: ctrl.signal
    });
    if (!r.ok) {
      const why = r.status === 401 || r.status === 403
        ? 'ServiceM8 refused the API key (HTTP ' + r.status + ').'
        : 'ServiceM8 answered HTTP ' + r.status + '.';
      return { ok: false, reason: why };
    }
    const body = await r.json().catch(() => null);
    if (!Array.isArray(body) && (body === null || typeof body !== 'object')) {
      return { ok: false, reason: 'ServiceM8 did not answer with JSON.' };
    }
    return { ok: true, body };
  } catch (e) {
    return { ok: false, reason: e.name === 'AbortError'
      ? 'ServiceM8 did not answer within ' + (TIMEOUT_MS / 1000) + ' seconds.'
      : 'ServiceM8 could not be reached: ' + e.message };
  } finally { clearTimeout(timer); }
}

const configured = () => !!process.env.SERVICEM8_API_KEY;
const NOT_CONFIGURED = Object.freeze({ state: 'not_configured',
  reason: 'SERVICEM8_API_KEY is not set on the server.' });

/** Look up several records by uuid, one call each, in parallel. */
async function byUuid(kind, uuids) {
  const out = {};
  const list = [...new Set(uuids.filter(u => u && UUID.test(u)))].slice(0, 60);
  const results = await Promise.all(list.map(u => get(kind + '/' + u + '.json')));
  list.forEach((u, i) => { if (results[i].ok && results[i].body) out[u] = results[i].body; });
  return out;
}

/**
 * Today's scheduled visits, and active Work Orders with no visit yet.
 * @param {string} day  YYYY-MM-DD, NAC's date
 */
async function today(day) {
  if (!configured()) return { ...NOT_CONFIGURED, fetchedAt: null };
  const fetchedAt = new Date().toISOString();
  const from = day + ' 00:00:00', to = day + ' 23:59:59';
  const [acts, orders] = await Promise.all([
    get('jobactivity.json?$filter=' + encodeURIComponent('start_date ge ' + q(from)
      + ' and start_date le ' + q(to) + ' and active eq 1')),
    get('job.json?$filter=' + encodeURIComponent("status eq 'Work Order' and active eq 1"))
  ]);
  if (!acts.ok || !orders.ok) {
    return { state: 'failed', fetchedAt, reason: (!acts.ok ? acts : orders).reason };
  }
  const activities = Array.isArray(acts.body) ? acts.body : [];
  const workOrders = Array.isArray(orders.body) ? orders.body : [];
  // Activities on Work Orders are already in hand. Any other job with a visit
  // today (a quote visit, say) is fetched by uuid.
  const known = new Set(workOrders.map(j => j.uuid));
  const extra = await byUuid('job', activities.map(a => a.job_uuid).filter(u => !known.has(u)));
  // Which Work Orders have ANY visit, not just today's: an unscheduled job is
  // one with nothing in the diary at all.
  const visits = await get('jobactivity.json?$filter=' + encodeURIComponent(
    'activity_was_scheduled eq 1 and active eq 1 and start_date ge ' + q(day + ' 00:00:00')));
  const allActivities = visits.ok && Array.isArray(visits.body)
    ? [...activities, ...visits.body.filter(v => !activities.some(a => a.uuid === v.uuid))]
    : activities;
  const jobs = Object.values(extra);
  const companies = await byUuid('company', [...workOrders, ...jobs].map(j => j.company_uuid));
  const staff = await byUuid('staff', allActivities.map(a => a.staff_uuid));
  return { state: 'live', fetchedAt, activities: allActivities, workOrders, jobs, companies, staff,
           partial: visits.ok ? null : 'Future visits could not be read, so "not yet scheduled" may include booked jobs.' };
}

/** One job and everything ServiceM8 holds against it that NAC reads. */
async function jobRecords(uuid) {
  if (!configured()) return { ...NOT_CONFIGURED, fetchedAt: null };
  if (!UUID.test(String(uuid || ''))) return { state: 'failed', fetchedAt: null, reason: 'Not a ServiceM8 job id.' };
  const fetchedAt = new Date().toISOString();
  const job = await get('job/' + uuid + '.json');
  if (!job.ok) return { state: 'failed', fetchedAt, reason: job.reason };
  if (!job.body || !job.body.uuid) return { state: 'failed', fetchedAt, reason: 'ServiceM8 has no such job.' };
  const f = (s) => encodeURIComponent(s);
  const [company, contacts, notes, acts] = await Promise.all([
    job.body.company_uuid ? get('company/' + job.body.company_uuid + '.json') : Promise.resolve({ ok: true, body: null }),
    job.body.company_uuid ? get('companycontact.json?$filter=' + f('company_uuid eq ' + q(job.body.company_uuid)))
      : Promise.resolve({ ok: true, body: [] }),
    get('note.json?$filter=' + f('related_object_uuid eq ' + q(uuid))),
    get('jobactivity.json?$filter=' + f('job_uuid eq ' + q(uuid)))
  ]);
  const activities = acts.ok && Array.isArray(acts.body) ? acts.body : [];
  const staff = await byUuid('staff', activities.map(a => a.staff_uuid));
  const gaps = [];
  if (!company.ok) gaps.push('client');
  if (!contacts.ok) gaps.push('contacts');
  if (!notes.ok) gaps.push('notes');
  if (!acts.ok) gaps.push('visits');
  return {
    state: 'live', fetchedAt, job: job.body,
    company: company.ok ? company.body : null,
    contacts: contacts.ok && Array.isArray(contacts.body) ? contacts.body : [],
    notes: notes.ok && Array.isArray(notes.body) ? notes.body : [],
    activities, staff,
    // A part that failed is named, so "no notes" is never what a failed read looks like.
    unreadable: gaps
  };
}

/** A live check: is the key accepted? Reads one company, writes nothing. */
async function check() {
  if (!configured()) return { ...NOT_CONFIGURED };
  const started = Date.now();
  const r = await get('company.json?$top=1');
  return r.ok ? { state: 'live', detail: 'Key accepted. Answered in ' + (Date.now() - started) + ' ms.' }
              : { state: 'failed', reason: r.reason };
}

module.exports = { today, jobRecords, check, configured };
