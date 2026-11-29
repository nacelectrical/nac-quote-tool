// ─────────────────────────────────────────────────────────────────────────────
// ASK NAC, IN A REAL BROWSER
//
// The page asks, shows the answer, carries the conversation, says when the
// board could not be read, and a failed question stays out of the history so
// asking again is a clean retry. /api/brain is stubbed: this suite tests the
// screen, not the model.
//
//   node tools/serve.mjs &   node tools/browser-tests/brain.mjs
// ─────────────────────────────────────────────────────────────────────────────

import { chromium } from 'playwright';
import { existsSync } from 'node:fs';
// The pinned build the other suites use, where it exists; otherwise
// Playwright's own browser.
const PINNED = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const EXE = existsSync(PINNED) ? PINNED : undefined;
const B = 'http://127.0.0.1:8777';
let fail = 0;
const step = async (n, fn) => {
  try { await fn(); console.log('  PASS  ' + n); }
  catch (e) { console.log('  FAIL  ' + n + '  — ' + e.message); fail++; }
};

const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
await ctx.addInitScript(() => {
  localStorage.setItem('nac_session_v1', JSON.stringify({
    access_token: 't', refresh_token: 'r',
    user: { email: 'staff@example.test' },
    expires_at: Math.floor(Date.now() / 1000) + 86400 }));
  window.__sent = [];
  let n = 0;
  const real = window.fetch;
  window.fetch = async (u, o = {}) => {
    const s = String(u);
    const J = (x, st = 200) => new Response(JSON.stringify(x),
      { status: st, headers: { 'Content-Type': 'application/json' } });
    if (s.includes('/api/brain')) {
      const body = JSON.parse(o.body);
      window.__sent.push(body);
      n++;
      if (n === 2) return J({ error: 'The assistant could not be reached: test' }, 502);
      return J({ answer: 'Answer ' + n, truncated: false, board: n === 1 ? 'unavailable' : 'live' });
    }
    if (s.includes('/rest/v1/') || s.includes('/auth/v1/')) return J([]);
    return real(u, o);
  };
});
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.goto(B + '/brain.html', { waitUntil: 'networkidle' });
await page.waitForTimeout(500);

await step('the page opens signed in, with suggested questions', async () => {
  const chips = await page.$$('#chips button');
  if (chips.length < 3) throw new Error('only ' + chips.length + ' suggestions');
});

await step('a suggestion asks it, and the answer appears', async () => {
  await page.click('#chips button >> nth=0');
  await page.waitForSelector('.msg.assistant');
  const t = await page.textContent('.msg.assistant');
  if (!t.includes('Answer 1')) throw new Error(t);
});

await step('an unreadable board is said so under the answer', async () => {
  const t = await page.textContent('.msg.assistant .meta');
  if (!/could not be read/.test(t)) throw new Error(t);
});

await step('a failed question shows the error and stays out of the history', async () => {
  await page.fill('#q', 'second question');
  await page.press('#q', 'Enter');
  await page.waitForSelector('.msg.error');
  await page.fill('#q', 'third question');
  await page.click('#send');
  await page.waitForFunction(() => document.querySelectorAll('.msg.assistant').length === 2);
  const sent = await page.evaluate(() => window.__sent);
  const last = sent.at(-1).messages;
  const roles = last.map(m => m.role).join(',');
  if (roles !== 'user,assistant,user') throw new Error(roles);
  if (last.some(m => m.text === 'second question')) throw new Error('the failed question was resent');
  if (last[1].text !== 'Answer 1') throw new Error('the earlier answer was not carried');
});

await step('nothing on the page scrolls sideways on a phone', async () => {
  const w = await page.evaluate(() => document.documentElement.scrollWidth);
  if (w > 390) throw new Error('scrollWidth ' + w);
});

await page.screenshot({ path: process.env.SHOT || '/tmp/brain.png' });

await step('no errors in the console', async () => {
  if (errs.length) throw new Error(errs.join(' | '));
});

await browser.close();
console.log(fail ? fail + ' FAILED' : 'all passed');
process.exit(fail ? 1 : 0);
