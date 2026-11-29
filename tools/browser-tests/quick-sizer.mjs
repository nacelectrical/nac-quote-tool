// ─────────────────────────────────────────────────────────────────────────────
// THE SIX-QUESTION SIZER ON THE PUBLIC PAGE
//
// This is the only part of the application a customer uses unsupervised, with
// nobody at NAC between them and whatever it prints. So the checks here are
// mostly about what it must NOT do: never show a price, never show a single
// figure as though it were measured, never lose the "we will check on site",
// and never refuse a lead because they could not find their floor plan.
//
//   node tools/serve.mjs &   node tools/browser-tests/quick-sizer.mjs
// ─────────────────────────────────────────────────────────────────────────────

import { chromium, EXE } from './_chromium.mjs';

const B = 'http://127.0.0.1:8777';
let fail = 0;
const step = async (n, fn) => {
  try { await fn(); console.log('  PASS  ' + n); }
  catch (e) { console.log('  FAIL  ' + n + '  — ' + e.message); fail++; }
};

const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });

async function open(device = { width: 390, height: 844 }) {
  const ctx = await browser.newContext({ viewport: device, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => {
    window.__posted = [];
    const real = window.fetch;
    window.fetch = async (u, o = {}) => {
      const s = String(u);
      const J = (x, st = 200) => new Response(JSON.stringify(x),
        { status: st, headers: { 'Content-Type': 'application/json' } });
      if (s.includes('/api/intake-submit')) {
        window.__posted.push(JSON.parse(o.body));
        return J({ ok: true, quoteId: 'NAC-TEST-1', saved: true, notified: true,
                   enquiryStored: true });
      }
      if (s.includes('/api/upload')) return J({ urls: [] });
      if (s.includes('/api/contact')) return J({ ok: false });
      return real(u, o);
    };
  });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  await page.goto(B + '/intake.html', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  return { ctx, page, errs };
}

const chip = (page, q, v) =>
  page.click('.chip[data-q="' + q + '"][data-v="' + v + '"]');
const kw = (page) => page.textContent('.result .kw');

const t = await open();

// ── IT ANSWERS BEFORE ANYTHING IS TOUCHED ──────────────────────────────────

await step('it shows an answer on load, without asking for anything', async () => {
  const text = await kw(t.page);
  if (!/\d+(\.\d+)? to \d+(\.\d+)? kW/.test(text)) {
    throw new Error('no range on load: ' + text);
  }
  const chips = await t.page.locator('.chip[aria-pressed="true"]').count();
  if (chips !== 6) throw new Error(chips + ' questions have a default, expected 6');
});

await step('it is a RANGE, never a single figure', async () => {
  // The number a customer remembers is the one on this line. It has to carry
  // its own uncertainty, because nobody has been to the house.
  const text = await kw(t.page);
  const m = text.match(/([\d.]+) to ([\d.]+) kW/);
  if (!m) throw new Error('not a range: ' + text);
  if (Number(m[1]) >= Number(m[2])) throw new Error('the range is backwards: ' + text);
});

// ── NO PRICE, ANYWHERE ─────────────────────────────────────────────────────

await step('there is no price on the page and none in its source', async () => {
  // Nick: "Keep internal costs and margins out of public responses, page
  // source and customer-facing documents."
  const shown = await t.page.textContent('.sizer');
  if (/\$/.test(shown)) throw new Error('a dollar sign is on screen: ' + shown.slice(0, 200));

  // And the modules the browser actually downloaded.
  const sources = await t.page.evaluate(async () => {
    const out = {};
    for (const url of ['/designer/engines/quick-sizer.mjs',
                       '/designer/engines/nac-standard.mjs',
                       '/designer/engines/outlet-plan.mjs',
                       '/designer/engines/classify.mjs']) {
      const r = await fetch(url);
      out[url] = r.ok ? await r.text() : '';
    }
    return out;
  });
  for (const [url, src] of Object.entries(sources)) {
    if (!src) throw new Error(url + ' did not load');
    for (const word of ['jobFee', 'proposalAllowance', 'supplierCost', 'marginPct']) {
      if (src.includes(word)) throw new Error(word + ' is readable in ' + url);
    }
  }
});

// ── THE ANSWERS MOVE IT, VISIBLY ───────────────────────────────────────────

await step('answering changes the result straight away', async () => {
  const before = await kw(t.page);
  await chip(t.page, 'bedrooms', '5');
  await t.page.waitForTimeout(120);
  const after = await kw(t.page);
  if (before === after) throw new Error('five bedrooms gave the same answer as three');

  const zones = await t.page.textContent('.result .stats');
  if (!/6\s*zones/.test(zones.replace(/\s+/g, ' '))) {
    throw new Error('the zone count did not follow: ' + zones.replace(/\s+/g, ' '));
  }
  await chip(t.page, 'bedrooms', '3');
  await t.page.waitForTimeout(120);
  if (await kw(t.page) !== before) throw new Error('it did not come back');
});

await step('a big hard house says it is past one system', async () => {
  for (const [q, v] of [['bedrooms', '6'], ['living', '3'], ['ceilings', 'raked'],
                        ['glass', 'lots'], ['insulation', 'poor']]) {
    await chip(t.page, q, v);
  }
  await t.page.waitForTimeout(150);
  const text = await t.page.textContent('.result');
  if (!/past one ducted system/.test(text)) {
    throw new Error('it offered one machine for a house that needs two');
  }
});

await step('and going back to an ordinary house drops the warning', async () => {
  for (const [q, v] of [['bedrooms', '3'], ['living', '1'], ['ceilings', 'standard'],
                        ['glass', 'some'], ['insulation', 'average']]) {
    await chip(t.page, q, v);
  }
  await t.page.waitForTimeout(150);
  const text = await t.page.textContent('.result');
  if (/past one ducted system/.test(text)) throw new Error('the warning stuck');
  // On the middle answers it is NAC's own 145 W/m² rule, and says so.
  if (!/145 W\/m²/.test(text)) throw new Error('it does not name the rule it used');
});

// ── IT SAYS WHAT IT DOES NOT KNOW ──────────────────────────────────────────

await step('every assumption is on the page, including what is NOT counted', async () => {
  await t.page.evaluate(() => document.querySelectorAll('.result details')
    .forEach(d => { d.open = true; }));
  const text = await t.page.textContent('.result');
  for (const want of ['Typical, not measured', 'Bathrooms, ensuites',
                      'not a heat load calculation', 'free site visit',
                      'Roof space and access', 'Switchboard']) {
    if (!text.includes(want)) throw new Error('missing: ' + want);
  }
});

await step('the schematic is a picture, not a duct design', async () => {
  const svgCount = await t.page.locator('.schematic').count();
  if (svgCount !== 1) throw new Error('expected one schematic, found ' + svgCount);
  const label = await t.page.getAttribute('.schematic', 'aria-label');
  if (!/return air/i.test(label)) throw new Error('no accessible label: ' + label);
  // Nothing to drag, nothing to edit, no dimension anywhere on it.
  const txt = await t.page.textContent('.schematic');
  if (/\bmm\b|Ø|\bm\b\s*$/.test(txt)) throw new Error('a duct dimension appeared: ' + txt);
});

// ── THE HAND-OFF TO THE FORM ───────────────────────────────────────────────

await step('a lead with no floor plan is accepted, and carries the answers', async () => {
  // It used to be the plan or nothing, and "nothing" meant they shut the tab.
  await chip(t.page, 'bedrooms', '4');
  await chip(t.page, 'insulation', 'poor');
  await t.page.waitForTimeout(120);

  await t.page.fill('#name', 'TEST CUSTOMER (do not contact)');
  await t.page.fill('#phone', '0400 000 111');
  await t.page.fill('#address', '7 Example Court, Testville QLD 4000');
  await t.page.click('#submit');
  await t.page.waitForTimeout(700);

  const posted = await t.page.evaluate(() => window.__posted);
  if (!posted.length) throw new Error('nothing was submitted');
  const p = posted[0];
  if (p.planBase64) throw new Error('it sent a plan it did not have');
  if (!p.quickSize || !p.quickSize.answers) throw new Error('the answers did not travel');
  if (p.quickSize.answers.bedrooms !== '4') throw new Error('wrong answers sent');
  if (p.quickSize.answers.insulation !== 'poor') throw new Error('wrong answers sent');

  const done = await t.page.isVisible('#done');
  if (!done) throw new Error('the thank-you did not show');
  const sizerVisible = await t.page.isVisible('#sizer');
  if (sizerVisible) throw new Error('the questions are still there after sending');
});

await step('no javascript errors through any of it', async () => {
  if (t.errs.length) throw new Error(t.errs.join(' | '));
});
await t.ctx.close();

// ── WITHOUT THE SIZER, THE PLAN IS STILL ASKED FOR ─────────────────────────

const t2 = await open();
await step('submitting with neither a plan nor answers is refused', async () => {
  // The module sets window.NAC_QUICK_SIZE on render, so this simulates a
  // browser where the module failed to load at all — the form must still
  // insist on the plan rather than sending an empty lead.
  await t2.page.evaluate(() => { window.NAC_QUICK_SIZE = null; });
  await t2.page.fill('#name', 'TEST CUSTOMER (do not contact)');
  await t2.page.fill('#phone', '0400 000 111');
  await t2.page.fill('#address', '7 Example Court');
  await t2.page.click('#submit');
  await t2.page.waitForTimeout(300);
  const err = await t2.page.textContent('#errMsg');
  if (!/floor plan/.test(err)) throw new Error('it said: ' + err);
  const posted = await t2.page.evaluate(() => window.__posted.length);
  if (posted) throw new Error('it submitted anyway');
});
await t2.ctx.close();

// ── EVERY SCREEN SIZE NICK QUOTES FROM ─────────────────────────────────────

for (const [name, device] of [['phone', { width: 390, height: 844 }],
                              ['ipad', { width: 820, height: 1180 }],
                              ['laptop', { width: 1440, height: 1000 }]]) {
  const d = await open(device);
  await step('it fits a ' + name + ' with no sideways scroll', async () => {
    const over = await d.page.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 1) throw new Error(over + 'px of sideways scroll at ' + device.width + 'px');
    const small = await d.page.evaluate(() =>
      [...document.querySelectorAll('.chip, .result .cta')]
        .filter(e => e.getBoundingClientRect().height < 40).length);
    if (small) throw new Error(small + ' tap target(s) under 40px');
    if (d.errs.length) throw new Error(d.errs.join(' | '));
  });
  await d.ctx.close();
}

await browser.close();
console.log(fail ? '\n' + fail + ' FAILED' : '\nALL PASSED');
process.exit(fail ? 1 : 0);
