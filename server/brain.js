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

  const board = await readBoard();
  const body = brain.buildRequest({ docs: readKnowledge(), messages: convo.messages, board });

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
      board: board ? 'live' : 'unavailable'
    });
  } catch (e) {
    return res.status(502).json({ error: 'The assistant could not be reached: ' + e.message });
  }
};

module.exports.readKnowledge = readKnowledge;
