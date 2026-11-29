// ─────────────────────────────────────────────────────────────────────────────
// THE WORKSPACE, RUNNING LOCALLY, ON THE REAL SERVER CODE.
//
//   node tools/workspace-preview.mjs          then open http://127.0.0.1:8778/workspace.html
//
// What is REAL here: every page, every /api/* handler exactly as deployed
// (routed through api/quote.js with the rewrites in vercel.json), and a real
// PostgreSQL with NAC's schema plus designer/workspace-schema.sql. Tasks and
// memory you save are rows in that database.
//
// What is SIMULATED, and labelled so on screen: ServiceM8 (three fake jobs
// for TEST CLIENTs) and Claude (a canned answer built from the records the
// server actually sent). Set PREVIEW_LIVE=1 with real SERVICEM8_API_KEY and
// ANTHROPIC_API_KEY in the environment to send those calls to the real
// services instead; sign-in is still simulated, so use this only on your own
// machine.
//
// Sign-in: the browser needs a session in localStorage. The browser suite
// sets one; by hand, run in the console on the page:
//   localStorage.setItem('nac_session_v1', JSON.stringify({access_token:'preview-staff-token',
//     refresh_token:'r', user:{email:'preview@nac.local'}, expires_at: Date.now()/1000 + 86400}))
// ─────────────────────────────────────────────────────────────────────────────

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { startRest, sql } from '../tests/helpers/pg-rest.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const PORT = Number(process.env.PORT || 8778);
const LIVE = process.env.PREVIEW_LIVE === '1';

await startRest();
sql('drop table if exists public.nac_tasks');
sql('drop table if exists public.nac_knowledge');
sql(fs.readFileSync(ROOT + '/designer/workspace-schema.sql', 'utf8'));

process.env.SUPABASE_KEY = 'preview-service-key';
if (!LIVE) {
  process.env.SERVICEM8_API_KEY = 'preview-simulated';
  process.env.ANTHROPIC_API_KEY = 'preview-simulated';
  process.env.NAC_PREVIEW_SIMULATED = '1';
}

// ── Simulated services ─────────────────────────────────────────────────────
const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Brisbane' }).format(new Date());
const U = (n) => 'aaaaaaaa-0000-4000-8000-00000000000' + n;
const C = (n) => 'cccccccc-0000-4000-8000-00000000000' + n;
const SM8 = {
  jobs: {
    [U(1)]: { uuid: U(1), generated_job_id: '9001', status: 'Work Order', active: '1', company_uuid: C(1),
      job_address: '1 Example Court, Testville QLD 4000', job_description: 'TEST JOB: install 14 kW ducted system, 6 zones, Siemens zone kit',
      quote_date: '2026-11-10 00:00:00', work_order_date: '2026-11-18 00:00:00' },
    [U(2)]: { uuid: U(2), generated_job_id: '9002', status: 'Work Order', active: '1', company_uuid: C(2),
      job_address: '22 Sample Street, Demotown QLD 4000', job_description: 'TEST JOB: annual service, 2 split systems' },
    [U(3)]: { uuid: U(3), generated_job_id: '9003', status: 'Work Order', active: '1', company_uuid: C(1),
      job_address: '3 Placeholder Rd, Testville QLD 4000', job_description: 'TEST JOB: switchboard upgrade before ducted install' }
  },
  activities: [
    { uuid: 'd1', job_uuid: U(1), start_date: day + ' 09:30:00', end_date: day + ' 15:00:00', activity_was_scheduled: '1', active: '1', staff_uuid: 'e1' },
    { uuid: 'd2', job_uuid: U(2), start_date: day + ' 07:30:00', end_date: day + ' 09:00:00', activity_was_scheduled: '1', active: '1', staff_uuid: 'e2' }
  ],
  company: { [C(1)]: { uuid: C(1), name: 'TEST CLIENT: Example Family' }, [C(2)]: { uuid: C(2), name: 'TEST CLIENT: Sample Pty Ltd' } },
  staff: { e1: { first: 'Test', last: 'Installer' }, e2: { first: 'Demo', last: 'Tech' } },
  contacts: { [C(1)]: [{ first: 'Pat', last: 'Example', mobile: '0400 000 000', email: 'pat@example.invalid', type: 'Job Contact' }],
              [C(2)]: [{ first: 'Sam', last: 'Sample', phone: '07 0000 0000', type: 'Billing' }] },
  notes: { [U(1)]: [
    { note: 'Gate code 4321. Dog in the back yard: keep the side gate shut.', create_date: '2026-11-25 10:00:00', active: '1' },
    { note: 'Customer wants the outdoor unit on the north wall, away from the bedroom window.', create_date: '2026-11-26 14:10:00', active: '1' }] }
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
  const u = String(url);
  const J = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'Content-Type': 'application/json' } });
  if (u.includes('/auth/v1/user')) {
    const a = (init.headers && (init.headers.Authorization || init.headers.authorization)) || '';
    return a === 'Bearer preview-staff-token' ? J({ id: 'preview', email: 'preview@nac.local' }) : J({}, 401);
  }
  if (LIVE) return realFetch(url, init);
  if (u.startsWith('https://api.servicem8.com/')) {
    const p = decodeURIComponent(u.replace('https://api.servicem8.com/api_1.0/', ''));
    let m;
    if ((m = /^job\/([^.]+)\.json$/.exec(p))) return SM8.jobs[m[1]] ? J(SM8.jobs[m[1]]) : J({}, 404);
    if (p.startsWith('job.json')) return J(Object.values(SM8.jobs));
    if (p.startsWith('jobactivity.json')) {
      const jm = /job_uuid eq '([^']+)'/.exec(p);
      return J(jm ? SM8.activities.filter(a => a.job_uuid === jm[1]) : SM8.activities);
    }
    if ((m = /^company\/([^.]+)\.json$/.exec(p))) return J(SM8.company[m[1]] || {});
    if (p.startsWith('company.json')) return J([SM8.company[C(1)]]);
    if ((m = /^staff\/([^.]+)\.json$/.exec(p))) return J(SM8.staff[m[1]] || {});
    if (p.startsWith('companycontact.json')) return J(SM8.contacts[/'([^']+)'/.exec(p)?.[1]] || []);
    if (p.startsWith('note.json')) return J(SM8.notes[/'([^']+)'/.exec(p)?.[1]] || []);
    return J({}, 404);
  }
  if (u.startsWith('https://api.anthropic.com/v1/models')) return J({ data: [] });
  if (u.startsWith('https://api.anthropic.com/v1/messages')) {
    const req = JSON.parse(init.body);
    const ctx = req.messages.at(-1).content.map(c => c.text).join('\n');
    const q = req.messages.at(-1).content.at(-1).text;
    const lines = ['SIMULATED ANSWER (preview: no Claude key). Built only from what the server sent:'];
    const notes = [...ctx.matchAll(/"date": "([^"]+)",\s*"text": "([^"]+)"/g)];
    const job = /"number": "(\d+)"/.exec(ctx);
    if (job) lines.push('• Job #' + job[1] + ' (ServiceM8 job card).');
    for (const n of notes) lines.push('• ' + n[2] + ' (ServiceM8 note, ' + n[1] + ').');
    if (/JOB RECORDS: UNAVAILABLE/.test(ctx)) lines.push('• The job records were unavailable, so nothing is said about the job.');
    const mem = [...ctx.matchAll(/^- \[([^\]]+)\] ([^:]+): (.+?) \(source: ([^)]+)\)$/gm)]
      .filter(m => q.toLowerCase().split(/\W+/).some(w => w.length > 3 && (m[2] + ' ' + m[3]).toLowerCase().includes(w)));
    for (const m of mem) lines.push('• ' + m[3] + ' (company memory: "' + m[2] + '", ' + (/^APPROVED/.test(m[1]) ? 'approved' : 'unapproved note') + ', ' + m[4] + ').');
    if (lines.length === 1) lines.push('• Nothing in the records answers that.');
    return J({ content: [{ type: 'text', text: lines.join('\n') }], stop_reason: 'end_turn' });
  }
  return J({}, 404);
};

// ── The platform: static files, and /api routed exactly as vercel.json does ─
const vercel = JSON.parse(fs.readFileSync(ROOT + '/vercel.json', 'utf8'));
const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css', '.json': 'application/json', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.webmanifest': 'application/manifest+json' };

async function api(req, res, url, raw) {
  let target = url.pathname;
  const query = Object.fromEntries(url.searchParams);
  const rw = (vercel.rewrites || []).find(r => r.source === url.pathname);
  if (rw) { const d = new URL(rw.destination, 'http://x'); target = d.pathname; Object.assign(query, Object.fromEntries(d.searchParams)); }
  const file = ROOT + target + '.js';
  if (!/^\/api\/[a-z0-9-]+$/.test(target) || !fs.existsSync(file)) { res.writeHead(404); return res.end('{}'); }
  const mod = await import(file);
  const handler = mod.default || mod;
  let body = null;
  try { body = raw ? JSON.parse(raw) : null; } catch (e) { body = raw; }
  const shim = {
    statusCode: 200, headers: { 'Content-Type': 'application/json' },
    setHeader(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(o) { res.writeHead(this.statusCode, this.headers); res.end(JSON.stringify(o)); return this; },
    send(o) { return typeof o === 'string' ? (res.writeHead(this.statusCode, this.headers), res.end(o), this) : this.json(o); },
    end(o) { res.writeHead(this.statusCode, this.headers); res.end(o ?? ''); return this; }
  };
  await handler({ method: req.method, headers: req.headers, query, body, url: req.url }, shim);
}

http.createServer((req, res) => {
  let raw = '';
  req.on('data', c => { raw += c; });
  req.on('end', async () => {
    const url = new URL(req.url, 'http://x');
    try {
      if (url.pathname.startsWith('/api/')) return await api(req, res, url, raw);
      const file = path.join(ROOT, url.pathname === '/' ? 'workspace.html' : decodeURIComponent(url.pathname));
      if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: e.message }));
    }
  });
}).listen(PORT, '127.0.0.1', () => console.log('NAC workspace preview on http://127.0.0.1:' + PORT
  + '/workspace.html  (' + (LIVE ? 'LIVE ServiceM8 and Claude' : 'SIMULATED ServiceM8 and Claude') + ', real local PostgreSQL)'));
