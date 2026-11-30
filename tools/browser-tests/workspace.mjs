// ─────────────────────────────────────────────────────────────────────────────
// THE WORKSPACE, IN A REAL BROWSER, ON THE REAL SERVER CODE.
//
//   node tools/workspace-preview.mjs &   node tools/browser-tests/workspace.mjs
//
// Drives the daily workflow on an iPhone-sized screen and on a desktop:
// today → a job → ask about it → save a task, then company memory, the
// assistant using it, tasks, and connections. The server code and the
// database are real (see workspace-preview.mjs); ServiceM8 and Claude are
// simulated there, and the answers say so.
//
// SHOTS=<dir> saves a screenshot of each screen.
// ─────────────────────────────────────────────────────────────────────────────

import { chromium, devices } from 'playwright';
import { existsSync, mkdirSync } from 'node:fs';

const PINNED = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const B = process.env.PREVIEW || 'http://127.0.0.1:8778';
const SHOTS = process.env.SHOTS || null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let fail = 0;
const step = async (n, fn) => {
  try { await fn(); console.log('  PASS  ' + n); }
  catch (e) { console.log('  FAIL  ' + n + '  — ' + e.message.split('\n')[0]); fail++; }
};
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: SHOTS + '/' + name + '.png', fullPage: false }); };

const browser = await chromium.launch({ executablePath: existsSync(PINNED) ? PINNED : undefined, args: ['--no-sandbox'] });
async function open(opts) {
  const ctx = await browser.newContext(opts);
  await ctx.addInitScript(() => {
    localStorage.setItem('nac_session_v1', JSON.stringify({ access_token: 'preview-staff-token', refresh_token: 'r',
      user: { email: 'preview@nac.local' }, expires_at: Math.floor(Date.now() / 1000) + 86400 }));
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push('console: ' + m.text()); });
  return { ctx, page, errs };
}
const noSideScroll = async (page) => {
  const w = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
  if (w[0] > w[1]) throw new Error('scrolls sideways: ' + w[0] + ' > ' + w[1]);
};

// ── iPhone ──────────────────────────────────────────────────────────────────
const phone = await open({ ...devices['iPhone 13'] });
const p = phone.page;
await p.goto(B + '/workspace.html', { waitUntil: 'networkidle' });

await step('Today: the briefing says what was read', async () => {
  await p.waitForSelector('.job');
  const brief = await p.textContent('#brief');
  if (!/2 visits booked today/.test(brief)) throw new Error(brief);
  if (!/1 won job not in the diary/.test(brief)) throw new Error(brief);
  const chips = await p.textContent('#chips');
  if (!/ServiceM8 · live · just now/.test(chips)) throw new Error(chips);
});

await step('Today: booked jobs in time order, won work flagged for attention', async () => {
  const refs = await p.$$eval('#jobs .job .m', els => els.map(e => e.textContent));
  if (!/#9002/.test(refs[0]) || !/#9001/.test(refs[1])) throw new Error(refs.join(' | '));
  const prio = await p.textContent('#prio');
  if (!/1 won job with no upcoming visit/.test(prio)) throw new Error(prio);
  await noSideScroll(p);
});
await shot(p, '1-today-iphone');

await step('Main navigation reaches the quote tool', async () => {
  await p.click('.tabs a[data-v="more"]');
  await p.waitForSelector('a.job[href="/quote-builder.html"]');
  await p.goBack();
  await p.waitForSelector('#jobs .job');
});

await step('Open a job: its ServiceM8 records, with their source and age', async () => {
  await p.click('#jobs .job >> nth=1');
  await p.waitForSelector('text=Gate code 4321');
  const text = await p.textContent('#view');
  for (const want of ['TEST CLIENT: Example Family', 'Gate code 4321', 'Pat Example', 'From ServiceM8, read just now'])
    if (!text.includes(want)) throw new Error('missing ' + want);
  await noSideScroll(p);
});
await shot(p, '2-job-iphone');

await step('Ask about the job: the answer cites the job’s records', async () => {
  await p.fill('textarea[aria-label="Your question"]', 'What do I need to know before I arrive?');
  await p.press('textarea[aria-label="Your question"]', 'Enter');
  await p.waitForSelector('.msg.assistant');
  const a = await p.textContent('.msg.assistant');
  if (!/Gate code 4321.*ServiceM8 note, 2026-11-25/s.test(a)) throw new Error(a);
  if (!/ServiceM8 job 9001 · read just now/.test(a)) throw new Error('no source line: ' + a);
});
await p.locator('.msg.assistant').scrollIntoViewIfNeeded();
await shot(p, '3-ask-job-iphone');

await step('Save the answer as an internal task on the job', async () => {
  await p.click('.msg.assistant >> text=Save as task');
  await p.waitForSelector('dialog[open]');
  await p.fill('dialog input[type="text"]', 'Bring gate code and keep side gate shut (job 9001)');
  await shot(p, '4-save-task-iphone');
  await p.click('dialog >> text=Save task');
  await p.waitForSelector('[role="status"]');
  await p.waitForSelector('.item >> text=Bring gate code and keep side gate shut (job 9001)');
});

await step('The task persists: it is still there after a reload, and on Today', async () => {
  await p.goto(B + '/workspace.html#today', { waitUntil: 'networkidle' });
  await p.waitForSelector('#tasklist .item');
  const t = await p.textContent('#tasklist');
  if (!/Bring gate code/.test(t) || !/Job #9001/.test(t)) throw new Error(t);
});

await step('Company memory: add an entry, with its source and date', async () => {
  await p.click('.tabs a[data-v="memory"]');
  await p.click('text=+ Add entry');
  await p.fill('dialog label:has-text("Title") input', 'MMEM delivery day');
  await p.fill('dialog textarea', 'TEST ENTRY: MMEM deliver equipment to site on Tuesdays only. Order by Friday.');
  await p.fill('dialog label:has-text("Source") input', 'Nick, phone call with MMEM rep');
  await p.fill('dialog label:has-text("Tags") input', 'suppliers, mmem');
  await p.click('dialog >> text=Save');
  await p.waitForSelector('.item >> text=MMEM delivery day');
  const pill = await p.textContent('.item .pill');
  if (!/Draft/.test(pill)) throw new Error('should be a draft: ' + pill);
});

await step('Search finds it; a search for something else does not', async () => {
  await p.fill('input[type="search"]', 'tuesday');
  await p.waitForFunction(() => /1 found/.test(document.querySelector('.src')?.textContent || ''));
  await p.fill('input[type="search"]', 'switchboard');
  await p.waitForSelector('text=Nothing matches.');
  await p.fill('input[type="search"]', 'mmem');
  await p.waitForFunction(() => /1 found/.test(document.querySelector('.src')?.textContent || ''));
  await noSideScroll(p);
});
await shot(p, '5-memory-iphone');

await step('Ask NAC uses the entry, and says it is an unapproved note', async () => {
  await p.click('.tabs a[data-v="ask"]');
  await p.fill('textarea[aria-label="Your question"]', 'When does MMEM deliver to site?');
  await p.click('form.composer button');
  await p.waitForSelector('.msg.assistant');
  const a = await p.textContent('.msg.assistant');
  if (!/Tuesdays only.*unapproved note/s.test(a)) throw new Error(a);
  if (!/Company memory: MMEM delivery day \(draft\)/.test(a)) throw new Error('no memory source: ' + a);
});
await shot(p, '6-ask-memory-iphone');

await step('Approve it: the badge changes and the approver is named', async () => {
  await p.click('.tabs a[data-v="memory"]');
  await p.click('.item >> text=Approve');
  await p.waitForSelector('.item .pill.ok');
  const m = await p.textContent('.item .m');
  if (!/approved by preview@nac\.local/.test(m)) throw new Error(m);
});

await step('Connections: tested now, honest states', async () => {
  await p.goto(B + '/workspace.html#connections', { waitUntil: 'networkidle' });
  await p.waitForSelector('.conn');
  await p.click('#testall');
  await p.waitForFunction(() => [...document.querySelectorAll('.conn')].filter(c => /Tested/.test(c.textContent)).length >= 3);
  const t = await p.textContent('#view');
  if (!/ServiceM8 \(jobs, read only here\)Connected/.test(t)) throw new Error('servicem8 ' + t);
  if (!/Xero \(bookkeeping\)Not connected/.test(t)) throw new Error('xero');
  if (!/Podium.*Not connected/.test(t)) throw new Error('podium');
  await noSideScroll(p);
});
await shot(p, '7-connections-iphone');

await step('Tasks: the saved task and nothing pretending to be sent', async () => {
  await p.click('.tabs a[data-v="tasks"]');
  await p.waitForSelector('.item');
  const t = await p.textContent('#view');
  if (!/Bring gate code/.test(t)) throw new Error(t);
  if (/sent to|was sent/i.test(t)) throw new Error('claims something was sent');
});

await step('Onboarding: reached from More, the plan in order, progress starts at zero', async () => {
  await p.click('.tabs a[data-v="more"]');
  await p.click('a.job[href="#onboarding"]');
  await p.waitForSelector('.ob-item');
  const t = await p.textContent('#view');
  for (const want of ['Get set up', 'Welcome to NAC', 'How NAC works', 'Quoting a job', 'What we promise customers', 'NAC’s own documents', '0 of '])
    if (!t.includes(want)) throw new Error('missing ' + want);
  if (/on-site use|Site Adjust/i.test(t)) throw new Error('the removed designer guide is listed');
  await noSideScroll(p);
});
await shot(p, '10-onboarding-iphone');

await step('Onboarding: tick a step, and it is saved', async () => {
  await p.click('button[aria-label="Mark done: Sign in to NAC on your phone"]');
  await p.waitForSelector('button[aria-label="Mark not done: Sign in to NAC on your phone"]');
  if (!/1 of /.test(await p.textContent('.hero h1'))) throw new Error(await p.textContent('.hero h1'));
});

await step('Onboarding: open a document, read it, mark it read', async () => {
  await p.click('a.t >> text=Ground rules');
  await p.waitForSelector('article.doc h1');
  const h = await p.textContent('article.doc h1');
  if (h !== 'Ground rules') throw new Error(h);
  if ((await p.$$('article.doc h2')).length < 3) throw new Error('headings not rendered');
  if (!/Source: docs\/brain\/ground-rules\.md/.test(await p.textContent('#view'))) throw new Error('no source');
  await noSideScroll(p);
  await shot(p, '11-onboarding-doc-iphone');
  await p.click('text=Mark as read');
  await p.waitForSelector('.ob-item');
  if (!/2 of /.test(await p.textContent('.hero h1'))) throw new Error(await p.textContent('.hero h1'));
});

await step('Onboarding: tables in a guide render as tables, and scroll inside themselves', async () => {
  await p.click('a.t >> text=Sizing and design');
  await p.waitForSelector('article.doc table');
  await noSideScroll(p);
  await p.goBack(); await p.waitForSelector('.ob-item');
});

await step('Onboarding: write a missing NAC document; it waits for approval, not shown as policy', async () => {
  const row = p.locator('.ob-item', { hasText: 'Safety induction' });
  await row.locator('text=Write it').click();
  await p.waitForSelector('dialog[open]');
  await p.fill('dialog textarea', 'TEST ENTRY: induction steps written by NAC.');
  await p.fill('dialog label:has-text("Source") input', 'Nick');
  await p.click('dialog >> text=Save');
  await p.waitForSelector('.ob-item >> text=Awaiting approval');
  const listed = await p.locator('.ob-item', { hasText: 'Safety induction' }).count();
  if (listed !== 1) throw new Error('Safety induction listed ' + listed + ' times');
  const company = await p.locator('section', { hasText: 'Written and approved by NAC' }).textContent();
  if (/Safety induction/.test(company)) throw new Error('a draft appeared as a company document');
});

await step('Onboarding: progress survives a reload', async () => {
  await p.goto(B + '/workspace.html#onboarding', { waitUntil: 'networkidle' });
  await p.waitForSelector('.ob-item');
  if (!/2 of /.test(await p.textContent('.hero h1'))) throw new Error(await p.textContent('.hero h1'));
});

await step('no errors in the console on the phone', async () => { if (phone.errs.length) throw new Error(phone.errs.join(' | ')); });

// ── Desktop ─────────────────────────────────────────────────────────────────
const desk = await open({ viewport: { width: 1366, height: 860 }, deviceScaleFactor: 2 });
const d = desk.page;
await d.goto(B + '/workspace.html', { waitUntil: 'networkidle' });
await step('Desktop: sidebar navigation, today’s jobs and the saved task', async () => {
  await d.waitForSelector('#jobs .job');
  if (!(await d.isVisible('.side'))) throw new Error('no sidebar');
  if (await d.isVisible('.tabs')) throw new Error('phone tab bar showing on desktop');
  if (!(await d.isVisible('.side a[href="/quote-builder.html"]'))) throw new Error('no quote tool link');
  await d.waitForSelector('#tasklist .item');
});
await shot(d, '8-today-desktop');
await d.click('#jobs .job >> nth=1');
await d.waitForSelector('text=Gate code 4321');
await shot(d, '9-job-desktop');
await step('no errors in the console on the desktop', async () => { if (desk.errs.length) throw new Error(desk.errs.join(' | ')); });

await browser.close();
console.log(fail ? fail + ' FAILED' : 'all passed');
process.exit(fail ? 1 : 0);
