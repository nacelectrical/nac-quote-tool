// ─────────────────────────────────────────────────────────────────────────────
// SUPABASE REST, SERVER SIDE, AS THE SERVICE ROLE.
//
// The same shape as the helper inside server/ops.js: node's https.request, so
// tests/helpers/pg-rest.mjs answers it from a real PostgreSQL. The key is read
// from SUPABASE_KEY and never leaves this process.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const https = require('https');

const SUPA_HOST = 'icnznjhwybryizbdqrgx.supabase.co';

function supa(path, { method = 'GET', body = null, prefer = null } = {}) {
  const key = process.env.SUPABASE_KEY;
  if (!key) return Promise.resolve({ status: 0, body: null, error: 'SUPABASE_KEY is not set on the server.' });
  const payload = body ? JSON.stringify(body) : null;
  const options = {
    hostname: SUPA_HOST, path, method,
    headers: {
      apikey: key,
      Authorization: 'Bearer ' + key,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(prefer ? { Prefer: prefer } : {}),
      ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {})
    }
  };
  return new Promise((resolve) => {
    const r = https.request(options, (resp) => {
      let data = '';
      resp.on('data', c => { data += c; });
      resp.on('end', () => {
        let parsed = null;
        try { parsed = data ? JSON.parse(data) : null; } catch (e) { parsed = null; }
        resolve({ status: resp.statusCode, body: parsed });
      });
    });
    r.on('error', (e) => resolve({ status: 0, body: null, error: e.message }));
    r.setTimeout(15000, () => { r.destroy(new Error('no answer within 15 seconds')); });
    if (payload) r.write(payload);
    r.end();
  });
}

/** True when PostgREST says the table is not there: the migration is not applied. */
function missingTable(r) {
  if (!r || !r.body) return false;
  const msg = String(r.body.message || '');
  // Current PostgREST: 404 PGRST205 "not in the schema cache". Older ones, and
  // Postgres itself: 42P01 / 'relation "public.x" does not exist'.
  return (r.status === 404 && (r.body.code === 'PGRST205' || /schema cache/.test(msg)))
    || r.body.code === '42P01' || /relation "[^"]+" does not exist/.test(msg);
}

module.exports = { supa, missingTable };
