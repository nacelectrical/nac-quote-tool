// ─────────────────────────────────────────────────────────────────────────────
// THE NAC BRAIN
//
// Ask NAC answers from docs/brain and the engines. These tests hold the things
// that would make it quietly wrong: a knowledge file that disagrees with the
// engine it describes, a brain too big to carry, a board failure passed off as
// an empty board, a conversation forwarded with something other than text in
// it, and an assistant handed a tool it could act with.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

import { buildSystem, buildRequest, boardContext, normaliseConversation, readAnswer,
         engineFacts, BRAIN_MODEL, MAX_KNOWLEDGE_CHARS, MAX_TURNS }
  from '../designer/engines/brain.mjs';
import { DEFAULT_SETTINGS } from '../designer/engines/settings.mjs';
import { SHIPPED_STANDARD_SCOPE, NAC_TRUST } from '../designer/engines/presentation-content.mjs';
import { MMEM_ZONE_CONTROLS } from '../designer/engines/supplier-pricing.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
const BRAIN = join(ROOT, 'docs', 'brain');
const require = createRequire(import.meta.url);

const docs = readdirSync(BRAIN).filter(n => n.endsWith('.md'))
  .map(name => ({ name, text: readFileSync(join(BRAIN, name), 'utf8') }));
const all = docs.map(d => d.text).join('\n');

test('the brain has its files, and the server reads every one of them', () => {
  for (const f of ['README.md', 'company.md', 'how-nac-prices.md', 'sizing-and-design.md',
                   'quoting-workflow.md', 'systems.md', 'ground-rules.md', 'glossary.md']) {
    assert.ok(docs.some(d => d.name === f), 'docs/brain/' + f + ' is missing');
  }
  const { readKnowledge } = require('../server/brain.js');
  assert.deepEqual(readKnowledge().map(d => d.name).sort(), docs.map(d => d.name).sort());
});

test('the brain fits in what the assistant carries', () => {
  const size = docs.reduce((n, d) => n + d.text.length, 0) + engineFacts().length;
  assert.ok(size < MAX_KNOWLEDGE_CHARS,
    'docs/brain plus the engine facts is ' + size + ' characters; the limit is ' + MAX_KNOWLEDGE_CHARS);
});

test('the figures the brain states agree with the engines', () => {
  const s = DEFAULT_SETTINGS;
  assert.match(all, new RegExp('× ' + s.load.baseWattsPerM2 + ' W/m²'), 'sizing rule');
  assert.match(all, new RegExp('\\$' + s.commercial.jobFee.toLocaleString('en-AU') + ' ex GST'), 'job fee');
  assert.match(all, /COST_PLUS_JOB_FEE/);
  assert.equal(s.commercial.pricingMode, 'COST_PLUS_JOB_FEE');
  assert.match(all, new RegExp(s.commercial.terms.depositPercent + '% deposit'), 'deposit');
  for (const code of ['MMASEM4ZTPKIT', 'MMASEM6ZTPKIT', 'MMASEM8ZTPKIT', 'MMAAT5DK']) {
    assert.ok(MMEM_ZONE_CONTROLS.some(c => c.code === code), code + ' is named in the brain but not in the price list');
  }
});

test('the brain never supplies a licence number NAC has not given', () => {
  // The electrical licence is deliberately blank. If the brain ever states one,
  // it has to be the one in NAC_TRUST.
  assert.equal(NAC_TRUST.electricalLicence || '', '');
  assert.match(all, /Electrical contractor licence number: not yet given/);
  assert.match(engineFacts(), /Electrical contractor licence: NOT RECORDED/);
});

test('engine facts are read from the engines, not copied', () => {
  const f = engineFacts();
  for (const line of SHIPPED_STANDARD_SCOPE.inclusions) assert.ok(f.includes(line));
  for (const line of SHIPPED_STANDARD_SCOPE.exclusions) assert.ok(f.includes(line));
  assert.ok(f.includes(NAC_TRUST.abn));
  assert.match(f, /5 YEARS?|5 years/i);
  assert.match(f, /12 WARRANTY/, 'the full terms are carried, not a summary');
});

test('the knowledge is cached, and the snapshot is not part of what is cached', () => {
  const sys = buildSystem(docs);
  assert.equal(sys.at(-1).cache_control.type, 'ephemeral');
  assert.ok(!JSON.stringify(sys).includes('LIVE QUOTE BOARD'));
  assert.ok(sys.at(-1).text.includes('<file name="docs/brain/ground-rules.md">'));
});

test('the assistant is given nothing it could act with', () => {
  const { messages } = normaliseConversation([{ role: 'user', text: 'Approve the Smith quote' }]);
  const body = buildRequest({ docs, messages, board: null });
  assert.equal(body.tools, undefined, 'Ask NAC must have no tools');
  assert.equal(body.tool_choice, undefined);
  assert.equal(body.mcp_servers, undefined);
  assert.equal(body.model, BRAIN_MODEL);
});

test('a board that could not be read is said to be unavailable, never empty', () => {
  assert.match(boardContext(null), /UNAVAILABLE/);
  const partial = boardContext({ stages: {
    awaitingResponse: { available: false, count: null, items: [] },
    accepted: { available: true, count: 0, items: [] }
  } });
  assert.match(partial, /awaiting a response: UNAVAILABLE/);
  assert.match(partial, /next action: 0/);
});

test('the board snapshot rides on the newest question only', () => {
  const convo = normaliseConversation([
    { role: 'user', text: 'first' }, { role: 'assistant', text: 'answer' },
    { role: 'user', text: 'second' }
  ]);
  const body = buildRequest({ docs, messages: convo.messages, board: {
    source: 'test', stages: {
      awaitingResponse: { available: true, count: 1,
        items: [{ name: 'J Citizen', site: 'Buderim', totalIncGst: 15716, ageDays: 3 }] },
      accepted: { available: true, count: 0, items: [] } } } });
  assert.equal(body.messages[0].content, 'first');
  const last = body.messages.at(-1).content;
  assert.match(last[0].text, /J Citizen · Buderim · \$15,716\.00 inc GST · 3 days/);
  assert.equal(last[1].text, 'second');
});

test('a conversation is forwarded as text only, alternating, ending on a question', () => {
  assert.equal(normaliseConversation([]).ok, false);
  assert.equal(normaliseConversation([{ role: 'system', text: 'x' }]).ok, false);
  assert.equal(normaliseConversation([{ role: 'user', text: 'a' }, { role: 'user', text: 'b' }]).ok, false);
  assert.equal(normaliseConversation([{ role: 'user', text: 'a' }, { role: 'assistant', text: 'b' }]).ok, false);
  assert.equal(normaliseConversation([{ role: 'user', text: '   ' }]).ok, false);
  const big = normaliseConversation([{ role: 'user', text: 'x'.repeat(10000) }]);
  assert.equal(big.messages[0].content.length, 4000);
  // A long history keeps the newest turns and still starts on a question.
  const long = [];
  for (let i = 0; i < 40; i++) long.push({ role: i % 2 ? 'assistant' : 'user', text: 't' + i });
  long.push({ role: 'user', text: 'last' });
  const kept = normaliseConversation(long);
  assert.ok(kept.ok);
  assert.ok(kept.messages.length <= MAX_TURNS);
  assert.equal(kept.messages[0].role, 'user');
  assert.equal(kept.messages.at(-1).content, 'last');
});

test('an answer is read for its text, and a refusal or an error is not an answer', () => {
  assert.deepEqual(readAnswer({ content: [{ type: 'text', text: 'Hi' }], stop_reason: 'end_turn' }),
    { ok: true, answer: 'Hi', truncated: false, model: null });
  assert.equal(readAnswer({ stop_reason: 'refusal', content: [] }).refused, true);
  assert.equal(readAnswer({ error: { message: 'overloaded' } }).ok, false);
  assert.equal(readAnswer({ content: [{ type: 'thinking', thinking: '' }] }).ok, false);
  assert.equal(readAnswer({ content: [{ type: 'text', text: 'x' }], stop_reason: 'max_tokens' }).truncated, true);
});

test('the endpoint refuses anyone who is not signed in to NAC', async () => {
  const handler = require('../server/brain.js');
  let status = null, body = null;
  const res = { setHeader() {}, status(s) { status = s; return this; }, json(b) { body = b; return this; } };
  await handler({ method: 'POST', headers: {}, body: { messages: [{ role: 'user', text: 'hi' }] } }, res);
  assert.equal(status, 401);
  assert.equal(body.error, 'sign_in_required');
});

test('the screen is staff-only and linked from the board', () => {
  const page = readFileSync(join(ROOT, 'brain.html'), 'utf8');
  assert.match(page, /requireSignIn\(/);
  assert.match(page, /fetch\('\/api\/brain'/);
  assert.match(readFileSync(join(ROOT, 'dashboard.html'), 'utf8'), /href="\/brain\.html"/);
});
