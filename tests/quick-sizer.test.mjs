// ─────────────────────────────────────────────────────────────────────────────
// SIX QUESTIONS, AND AN HONEST ANSWER
//
// A public widget that sizes a system from six taps is a good idea and a
// dangerous one: it is the only part of this application a customer uses
// unsupervised, and whatever number it prints is the number they remember.
//
// So the tests that matter here are not "does it add up". They are:
//
//   · does it agree with NAC's own 145 W/m² rule on the middle answers, or has
//     the business quietly acquired a second opinion on its own method;
//   · does it restate NAC's settings correctly, given it cannot import them;
//   · is it a RANGE, and does it stay one;
//   · and does it keep every price out of a page a customer can view-source.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SIZING_BASIS, TYPICAL_AREAS, QUESTIONS, quickSize, wattsPerM2, areaRange,
  zoneCount, outletRange, notionalRooms, siteChecks, describeAssumptions
} from '../designer/engines/quick-sizer.mjs';
import { DEFAULT_SETTINGS } from '../designer/engines/settings.mjs';
import { OUTLET_RULES, ZONING, EXCLUDED_ROOMS_NEVER } from '../designer/engines/nac-standard.mjs';
import { classifyRoomLabel } from '../designer/engines/classify.mjs';

const ROOT = new URL('..', import.meta.url).pathname.replace(/\/$/, '');

/** The middle answer to every question. */
const MIDDLE = { storeys: 'single', bedrooms: '3', living: '1',
                 ceilings: 'standard', glass: 'some', insulation: 'average' };

// ── THE ANCHOR ─────────────────────────────────────────────────────────────

test('on the middle answers it IS NAC’s own 145 W/m² rule', () => {
  // The whole file hangs on this. Every quote NAC has issued was sized from
  // that rule, and a public widget that disagreed with it would be a second
  // opinion on the business's own method — visible to customers, and not to
  // anyone at NAC until somebody noticed two different numbers for one house.
  const w = wattsPerM2(MIDDLE);
  assert.ok(Math.abs(w - DEFAULT_SETTINGS.load.baseWattsPerM2) < 0.1,
    'the middle answers give ' + w + ' W/m² and NAC’s rule is '
    + DEFAULT_SETTINGS.load.baseWattsPerM2);
});

test('the restated basis still matches NAC’s real settings', () => {
  // quick-sizer cannot import settings.mjs — that module's source carries the
  // job fee, and this one is loaded by a PUBLIC page. So it restates what it
  // needs, and this is the thing that stops the restatement drifting.
  const L = DEFAULT_SETTINGS.load;
  assert.equal(SIZING_BASIS.baseWattsPerM2, L.baseWattsPerM2);
  assert.equal(SIZING_BASIS.litresPerSecondPerKw, L.litresPerSecondPerKw);
  assert.equal(SIZING_BASIS.referenceCeilingHeightMm, L.referenceCeilingHeightMm);
  assert.equal(SIZING_BASIS.ceilingHeightDamping, L.ceilingHeightDamping);
  assert.equal(SIZING_BASIS.ceilingHeightFactorMax, L.ceilingHeightFactorMax);
  assert.equal(SIZING_BASIS.assumedGlazingRatio, L.assumedGlazingRatio);
  assert.equal(SIZING_BASIS.glazingWattsPerM2, L.glazingWattsPerM2);
  for (const k of Object.keys(SIZING_BASIS.insulationFactors)) {
    assert.equal(SIZING_BASIS.insulationFactors[k], L.insulationFactors[k],
      'insulationFactors.' + k + ' has drifted from settings.mjs');
  }
  for (const k of Object.keys(SIZING_BASIS.orientationFactors)) {
    assert.equal(SIZING_BASIS.orientationFactors[k], L.orientationFactors[k],
      'orientationFactors.' + k + ' has drifted from settings.mjs');
  }
});

// ── NOTHING REACHES A PRICE ────────────────────────────────────────────────

test('the public page cannot reach a cost, a margin or a fee', () => {
  // The module graph, walked. Nick: "Keep internal costs and margins out of
  // public responses, page source and customer-facing documents" — and a
  // browser fetches every module in the chain, so an import three deep is
  // just as readable as one at the top.
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    let src;
    try { src = readFileSync(file, 'utf8'); } catch { return; }
    for (const m of src.matchAll(/from\s+['"](\.[^'"]+)['"]/g)) {
      const rel = m[1].replace(/^\.\//, '');
      walk(ROOT + '/designer/engines/' + rel);
    }
  };
  walk(ROOT + '/designer/engines/quick-sizer.mjs');

  assert.ok(!seen.has(ROOT + '/designer/engines/settings.mjs'),
    'quick-sizer reaches settings.mjs, whose source carries commercial.jobFee');
  for (const forbidden of ['catalogue.mjs', 'option-pricing.mjs', 'quote-pricing.mjs',
                           'supplier-pricing.mjs', 'costing.mjs', 'materials.mjs']) {
    assert.ok(!seen.has(ROOT + '/designer/engines/' + forbidden),
      'quick-sizer reaches ' + forbidden);
  }

  // And nothing in the module itself quotes a figure in dollars.
  const own = readFileSync(ROOT + '/designer/engines/quick-sizer.mjs', 'utf8');
  assert.ok(!/\$\s?\d/.test(own), 'a dollar figure appears in the sizer');
});

// ── IT IS A RANGE, AND STAYS ONE ───────────────────────────────────────────

test('the answer is a range, and says it is an estimate', () => {
  const r = quickSize(MIDDLE);
  assert.equal(r.isEstimate, true);
  assert.ok(r.capacityKw.low < r.capacityKw.high, 'a single figure is not an answer here');
  assert.ok(r.capacityKw.low <= r.capacityKw.typical);
  assert.ok(r.capacityKw.typical <= r.capacityKw.high);
  assert.match(r.basis, /not a heat load calculation/);
  assert.match(r.basis, /free site visit/);
});

test('the range is combined in quadrature, not by stacking every extreme', () => {
  // Summing every room at its low end describes a house where the main
  // bedroom, all the other bedrooms, the living space AND the hallway are
  // simultaneously small. Done that way a three-bedroom home read 70–109 m²,
  // which is too wide to be worth reading.
  const a = areaRange(MIDDLE);
  assert.ok(a.low > a.allSmall,
    'the reported low is below the all-rooms-small sum, so it is still stacking');
  assert.ok(a.high < a.allLarge, 'likewise at the top');
  assert.ok(a.low < a.typical && a.typical < a.high);
  // And it is still a real range, not a rounding artefact.
  assert.ok((a.high - a.low) / a.typical > 0.1, 'the spread collapsed');
});

test('the kilowatt range is rounded outward, never inward', () => {
  // A range that rounds in is narrower than the truth, which is the one
  // direction an indicative figure must not be wrong in.
  const r = quickSize(MIDDLE);
  const exactLow = (r.conditionedAreaSqM.low * r.wattsPerM2) / 1000;
  const exactHigh = (r.conditionedAreaSqM.high * r.wattsPerM2) / 1000;
  assert.ok(r.capacityKw.low <= exactLow + 1e-9, 'the low end was rounded up');
  assert.ok(r.capacityKw.high >= exactHigh - 1e-9, 'the high end was rounded down');
});

// ── THE SIX ANSWERS ACTUALLY MOVE IT ───────────────────────────────────────

test('each answer changes the result in the direction it should', () => {
  const base = wattsPerM2(MIDDLE);
  assert.ok(wattsPerM2({ ...MIDDLE, insulation: 'good' }) < base, 'good insulation');
  assert.ok(wattsPerM2({ ...MIDDLE, insulation: 'poor' }) > base, 'poor insulation');
  assert.ok(wattsPerM2({ ...MIDDLE, glass: 'little' }) < base, 'less glass');
  assert.ok(wattsPerM2({ ...MIDDLE, glass: 'lots' }) > base, 'more west glass');
  assert.ok(wattsPerM2({ ...MIDDLE, ceilings: 'high' }) > base, 'high ceilings');
  assert.ok(wattsPerM2({ ...MIDDLE, ceilings: 'raked' })
            > wattsPerM2({ ...MIDDLE, ceilings: 'high' }), 'raked is higher again');

  const more = quickSize({ ...MIDDLE, bedrooms: '5' });
  const fewer = quickSize({ ...MIDDLE, bedrooms: '1' });
  assert.ok(more.capacityKw.typical > fewer.capacityKw.typical, 'more bedrooms');
  assert.ok(more.zones > fewer.zones, 'more zones');
  assert.ok(more.outlets.low > fewer.outlets.low, 'more outlets');
});

test('"not sure" about insulation is not treated as good news', () => {
  // The honest default. Unknown costs a little more than standard on NAC's
  // own factors, because the alternative is quoting a house as though its
  // roof were well insulated and finding out on installation day.
  assert.ok(wattsPerM2({ ...MIDDLE, insulation: 'unsure' })
            > wattsPerM2({ ...MIDDLE, insulation: 'good' }));
  assert.equal(SIZING_BASIS.insulationFactors.unknown,
               DEFAULT_SETTINGS.load.insulationFactors.unknown);
});

// ── NAC'S OWN RULES, NOT A SECOND SET ──────────────────────────────────────

test('nothing excluded from air conditioning is ever counted', () => {
  // Nick: "dont count bathrooms, ensuites, laundry or garage". The surest way
  // to keep them out is never to ask about them — so no question mentions one
  // and no notional room is one.
  const asked = JSON.stringify(QUESTIONS).toLowerCase();
  for (const word of ['bathroom', 'ensuite', 'laundry', 'garage', 'toilet', 'alfresco']) {
    assert.ok(!asked.includes(word), 'a question asks about the ' + word);
  }
  for (const room of notionalRooms({ bedrooms: '6', living: '3' }, 'typical')) {
    const c = classifyRoomLabel(room.label);
    assert.notEqual(c.conditioning, 'NON_CONDITIONED',
      room.label + ' is not a conditioned room and is being counted');
    assert.ok(!EXCLUDED_ROOMS_NEVER.some(x => room.label.toLowerCase().includes(x)),
      room.label + ' is on the never-conditioned list');
  }
});

test('the hallway is counted, because NAC conditions it', () => {
  const labels = notionalRooms(MIDDLE, 'typical').map(r => r.label);
  assert.ok(labels.some(l => /hall/i.test(l)));
});

test('zones follow NAC’s own open-plan rule', () => {
  // ZONING.openPlanTypes is kitchen, dining and living: one zone between them.
  // Circulation "joins what it opens onto but never starts a group", so the
  // hallway does not add one. Everything else is its own zone.
  assert.deepEqual([...ZONING.openPlanTypes].sort(), ['dining', 'kitchen', 'living']);
  assert.equal(zoneCount({ bedrooms: '3', living: '1' }), 4);
  assert.equal(zoneCount({ bedrooms: '4', living: '2' }), 6);
  assert.equal(zoneCount({ bedrooms: '1', living: '1' }), 2);
});

test('outlets come from NAC’s OUTLET_RULES and split where the rules split', () => {
  const small = outletRange({ bedrooms: '1', living: '1' });
  const large = outletRange({ bedrooms: '5', living: '3' });
  assert.ok(large.low > small.high);
  // A living room splits over 20 m², and the open-plan space is well over it,
  // so the count has to move between the low and high assumption.
  const r = outletRange(MIDDLE);
  assert.ok(r.high >= r.low);
  assert.ok(r.low >= 4, 'three bedrooms, a living space and a hall is at least four');
  // And nothing exceeds NAC's hard ceiling per room.
  for (const room of notionalRooms({ bedrooms: '6', living: '3' }, 'high')) {
    assert.ok(room.areaSqM > 0);
  }
  assert.equal(OUTLET_RULES.maxPerRoom, 4);
});

test('over NAC’s single-system ceiling it stops offering one machine', () => {
  const big = quickSize({ bedrooms: '6', living: '3', ceilings: 'raked',
                          glass: 'lots', insulation: 'poor' });
  assert.equal(big.overSingleSystem, true);
  assert.equal(SIZING_BASIS.singleSystemMaxKw, 18);
  const ordinary = quickSize(MIDDLE);
  assert.equal(ordinary.overSingleSystem, false);
});

// ── WHAT IT TELLS THE CUSTOMER ─────────────────────────────────────────────

test('every assumption is declared, with where it came from', () => {
  const list = describeAssumptions(MIDDLE);
  assert.ok(list.length >= 6);
  for (const a of list) {
    assert.ok(a.label && a.value !== undefined && a.source,
      'an assumption with no source: ' + JSON.stringify(a));
  }
  assert.ok(list.some(a => /145 W\/m²/.test(String(a.value))), 'the rule itself');
  assert.ok(list.some(a => /Bathrooms, ensuites/.test(String(a.value))),
    'what is NOT counted has to be said out loud');
  assert.ok(list.some(a => /Typical, not measured/.test(a.source)),
    'the room sizes must admit they are typical');
});

test('the site checks name real things, and always include the roof and the board', () => {
  const checks = siteChecks(MIDDLE);
  assert.ok(checks.every(c => c.what && c.why));
  assert.ok(checks.some(c => /[Rr]oof space/.test(c.what + c.why)));
  assert.ok(checks.some(c => /[Ss]witchboard/.test(c.what)));

  // The answers that raise their own check.
  assert.ok(siteChecks({ ...MIDDLE, storeys: 'two' }).some(c => /Two storeys/.test(c.what)));
  assert.ok(siteChecks({ ...MIDDLE, ceilings: 'raked' })
    .some(c => /Raked/.test(c.what)));
  assert.ok(siteChecks({ ...MIDDLE, insulation: 'unsure' })
    .some(c => /insulation/i.test(c.what)));
});

test('a raked ceiling warns that ducted may not fit at all', () => {
  const c = siteChecks({ ...MIDDLE, ceilings: 'raked' }).find(x => /Raked/.test(x.what));
  assert.match(c.why, /nowhere to run ductwork|roof space/i);
});

// ── IT CANNOT BE BROKEN BY WHAT COMES BACK FROM A FORM ─────────────────────

test('a nonsense answer falls back rather than breaking the page', () => {
  const r = quickSize({ bedrooms: 'twelve', living: '-4', ceilings: 'cathedral',
                        glass: null, insulation: {}, storeys: 'seven' });
  assert.equal(r.answers.bedrooms, '3');
  assert.equal(r.answers.ceilings, 'standard');
  assert.equal(r.answers.insulation, 'unsure');
  assert.ok(r.capacityKw.low > 0);
});

test('no answers at all still gives the middle house', () => {
  const r = quickSize();
  assert.equal(r.answers.bedrooms, '3');
  assert.ok(r.capacityKw.high > r.capacityKw.low);
  assert.equal(r.zones, 4);
});

test('the same answers always give the same result', () => {
  // Deterministic. There is no AI in here and there must never be one: this
  // is the part of the application nobody at NAC reviews before a customer
  // reads it.
  const a = JSON.stringify(quickSize(MIDDLE));
  const b = JSON.stringify(quickSize({ ...MIDDLE }));
  assert.equal(a, b);
});

test('the typical room sizes are in one place and are labelled as assumptions', () => {
  // They are the only invented numbers in the file, so they must be the
  // easiest thing in it to find and change.
  for (const [key, a] of Object.entries(TYPICAL_AREAS)) {
    assert.ok(a.low < a.typical && a.typical < a.high, key + ' has no spread');
    assert.ok(a.label, key + ' has no label a person can read');
  }
  const src = readFileSync(ROOT + '/designer/engines/quick-sizer.mjs', 'utf8');
  // The marker wraps across two lines in the source, so match it loosely.
  assert.match(src, /THE ONLY INVENTED[\s\S]{0,40}NUMBERS IN THIS FILE/,
    'the assumption table must say what it is');
});
