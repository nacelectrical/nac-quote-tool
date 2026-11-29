// ─────────────────────────────────────────────────────────────────────────────
// ASK NAC: the staff assistant's endpoint.
//
// POST /api/brain  { messages: [{ role: 'user'|'assistant', text }] }
//               -> { answer, truncated, board: 'live'|'unavailable' }
//
// Staff only. The assistant reads NAC's knowledge base (docs/brain), the facts
// the engines hold (designer/engines/brain.mjs) and the live quote board, and
// answers. It has no tools, so it cannot change anything. See brain.mjs for why
// that is the design and not a limitation to work around.
//
// Raw fetch to the Messages API, as api/plan-read.js and api/design-assistant.js
// already do: this project ships no package.json, and one endpoint is not worth
// adding a build step for.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const fs = require('fs');
const path = require('path');
const { requireStaff } = require('./staff-auth.js');

const BRAIN_DIR = path.join(__dirname, '..', 'docs', 'brain');

/** Every .md file in docs/brain. A missing folder is an empty brain, said so. */
function readKnowledge(dir = BRAIN_DIR) {
  try {
    return fs.readdirSync(dir)
      .filter(n => n.endsWith('.md'))
      .map(name => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8') }));
  } catch (e) {
    return [];
  }
}

/** The board, or null. A failure is "could not be read", never empty. */
async function readBoard() {
  try {
    const ops = require('./ops.js');
    if (typeof ops.quoteBoard !== 'function' || !process.env.SUPABASE_KEY) return null;
    return await ops.quoteBoard(25);
  } catch (e) {
    return null;
  }
}

/**
 * One ServiceM8 job's records, read by the server, never taken from the
 * browser: an answer "supported by the job's records" has to mean the records
 * ServiceM8 holds, not whatever the page sent.
 */
async function readJob(uuid) {
  try {
    const sm8 = require('./servicem8-read.js');
    const ws = await import('../designer/engines/workspace.mjs');
    const rec = await sm8.jobRecords(uuid);
    if (rec.state !== 'live') return { state: rec.state, reason: rec.reason, fetchedAt: rec.fetchedAt };
    const { listTasks } = require('./workspace.js');
    const tasks = await listTasks({ jobUuid: rec.job.uuid, includeDone: true });
    return { state: 'live', fetchedAt: rec.fetchedAt, unreadable: rec.unreadable,
             records: ws.jobRecordsForAssistant({ ...rec, tasks: tasks.ok ? tasks.tasks : [] }) };
  } catch (e) {
    return { state: 'failed', reason: 'The job could not be read: ' + e.message, fetchedAt: null };
  }
}

/** Company memory relevant to the question, or null if it could not be read. */
async function readMemory(question) {
  try {
    const { listKnowledge } = require('./workspace.js');
    const k = await listKnowledge();
    if (!k.ok) return null;
    const ws = await import('../designer/engines/workspace.mjs');
    return ws.knowledgeForAssistant(k.entries, { question });
  } catch (e) {
    return null;
  }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const who = await requireStaff(req, res, 'Ask NAC');
  if (!who) return;

  const KEY = process.env.ANTHROPIC_API_KEY;
  if (!KEY) return res.status(503).json({ error: 'The Anthropic API key is not configured on the server.' });

  const brain = await import('../designer/engines/brain.mjs');
  const convo = brain.normaliseConversation((req.body || {}).messages);
  if (!convo.ok) return res.status(400).json({ error: convo.error });

  const question = convo.messages[convo.messages.length - 1].content;
  const jobUuid = typeof (req.body || {}).jobUuid === 'string' ? req.body.jobUuid.trim() : '';
  const [board, job, knowledge] = await Promise.all([
    readBoard(), jobUuid ? readJob(jobUuid) : Promise.resolve(undefined), readMemory(question)
  ]);
  const body = brain.buildRequest({ docs: readKnowledge(), messages: convo.messages, board, job, knowledge });

  // What the answer was given to work from, so the screen can show it.
  const sources = [{ name: 'NAC knowledge base', state: 'live' },
    { name: 'Quote board', state: board ? 'live' : 'unavailable' }];
  if (knowledge !== undefined) {
    sources.push({ name: 'Company memory', state: knowledge ? 'live' : 'unavailable',
      entries: knowledge ? knowledge.map(k => k.title + (k.status === 'APPROVED' ? '' : ' (draft)')) : [] });
  }
  if (job !== undefined) {
    sources.push({ name: 'ServiceM8 job' + (job.records?.job?.number ? ' ' + job.records.job.number : ''),
      state: job.state === 'live' ? 'live' : 'unavailable', fetchedAt: job.fetchedAt || null,
      reason: job.state === 'live' ? null : job.reason, unreadable: job.unreadable || [] });
  }

  try {
    const apiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': KEY,
        'anthropic-version': '2023-06-01',
        'anthropic-beta': brain.BRAIN_BETAS.join(',')
      },
      body: JSON.stringify(body)
    });
    const data = await apiRes.json().catch(() => null);
    const out = brain.readAnswer(data);
    if (!out.ok) return res.status(out.refused ? 200 : 502).json({ error: out.error, refused: !!out.refused });
    return res.status(200).json({
      answer: out.answer,
      truncated: out.truncated,
      board: board ? 'live' : 'unavailable',
      sources
    });
  } catch (e) {
    return res.status(502).json({ error: 'The assistant could not be reached: ' + e.message });
  }
};

module.exports.readKnowledge = readKnowledge;
