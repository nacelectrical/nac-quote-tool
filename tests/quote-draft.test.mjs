// ─────────────────────────────────────────────────────────────────────────────
// QUOTING WITHOUT A DUCT DESIGN
//
// Nick, 16 October 2026: "Quoting must work independently using information I
// enter and approve... Do not fabricate a completed duct design or require one
// to issue an installer-approved quote. Retain checks for missing quote
// information, invalid prices and incompatible options."
//
// So these tests come in two halves, and both halves matter equally:
//
//   1. A sound quote with no drawing behind it GOES OUT. Every check that is
//      about a drawing — fittings, plenums, duct sizes, static pressure — has
//      to stand down, and the proof is that the presentation builds.
//
//   2. A quote-only path is NOT an unchecked path. A price of zero, a missing
//      customer, no inclusions, an upgrade that does not fit the chosen brand,
//      two figures on the same quote that contradict each other — every one of
//      those still stops the quote.
// ─────────────────────────────────────────────────────────────────────────────

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  QUOTE_DRAFT_SCHEMA, DRAFT_BLOCK, createQuoteDraft, normaliseQuoteDraft,
  chosenSystem, quoteDraftGate, draftToQuoteSource, draftSelectedOptions
} from '../designer/engines/quote-draft.mjs';
import { buildPresentation, presentationGate, money } from '../designer/engines/presentation.mjs';
import { quoteGate } from '../designer/engines/quote-gate.mjs';
import { quoteOnlyDraft, quoteOnlyContent, UPGRADES, SETTINGS } from './fixtures/quote-only.mjs';

const codes = (list) => (list || []).map(b => b.code);
const gateOf = (d) => quoteDraftGate(d, { upgrades: UPGRADES });

function build(draft, over = {}) {
  const d = draft || quoteOnlyDraft();
  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  return buildPresentation({
    design: src,
    customer: d.customer,
    job: { siteAddress: d.siteAddress },
    content: quoteOnlyContent(),
    settings: SETTINGS,
    proposalNumber: d.proposalNumber,
    revision: 1,
    status: 'issued',
    preparedAt: '2026-10-16T00:00:00Z',
    expiresAt: '2026-11-15T00:00:00Z',
    // PINNED, inside the validity. Without it this fixture quietly expired on
    // 15 November and every check below that needs an Accept button started
    // failing on the sixteenth — which reads as a broken customer page and is
    // a calendar. The expired case has its own test, further down.
    now: '2026-10-20T00:00:00Z',
    systemOptions: src.systemOptions,
    chosenSystemId: src.chosenSystemId,
    selectedOptionIds: draftSelectedOptions(d, { upgrades: UPGRADES }),
    intro: d.intro,
    // The fixture customer is openly a test, so the build is told so and the
    // page carries the label. Every other check still applies.
    testQuote: true,
    ...over
  });
}

// ── 1. A SOUND QUOTE WITH NO DRAWING GOES OUT ──────────────────────────────

test('a quote with no duct design passes its own gate', () => {
  const g = gateOf(quoteOnlyDraft());
  assert.deepEqual(g.blockers, [], 'blockers: ' + JSON.stringify(codes(g.blockers)));
  assert.equal(g.ok, true);
});

test('the duct-design gate stands down on a quote-only job, and says why', () => {
  const src = draftToQuoteSource(quoteOnlyDraft(), { upgrades: UPGRADES });
  const g = quoteGate(src);
  assert.equal(g.ok, true);
  assert.equal(g.quoteOnly, true);
  assert.deepEqual(g.blockers, []);
  // Not a silent pass: the reason is on the result for an estimator to read.
  assert.match(g.summary, /no duct design/i);
});

test('the design-derived presentation checks do not fire on a quote-only job', () => {
  const src = draftToQuoteSource(quoteOnlyDraft(), { upgrades: UPGRADES });
  const d = quoteOnlyDraft();
  const g = presentationGate(src, {
    trust: quoteOnlyContent().trust, customer: d.customer, siteAddress: d.siteAddress,
    settings: SETTINGS, termsAndConditions: quoteOnlyContent().termsAndConditions,
    issuing: true, testQuote: true
  });
  for (const code of ['ZONE_CONTROLLER_NOT_PRICED', 'CAPACITY_BELOW_CALCULATED_LOAD',
                      'ROOM_COUNT_DISAGREEMENT', 'OUTLET_COUNT_DISAGREEMENT',
                      'ZONE_COUNT_DISAGREEMENT']) {
    assert.ok(!codes(g.blockers).includes(code), code + ' fired on a quote-only job');
  }
  assert.deepEqual(g.blockers, [], 'blockers: ' + JSON.stringify(codes(g.blockers)));
});

test('a quote-only job builds a customer presentation', () => {
  const built = build();
  assert.deepEqual(built.blockers || [], [],
    'blockers: ' + JSON.stringify(codes(built.blockers)));
  assert.equal(built.ok, true);
});

// ── 2. NOTHING IS INVENTED TO GET THERE ────────────────────────────────────

test('a quote-only source carries no design it does not have', () => {
  const src = draftToQuoteSource(quoteOnlyDraft(), { upgrades: UPGRADES });
  assert.equal(src.quoteOnly, true);
  for (const key of ['bom', 'network', 'systemLoad', 'pressure', 'supplyGraph',
                     'calibration', 'outletConsistency']) {
    assert.equal(src[key], undefined, key + ' was fabricated on a quote-only job');
  }
  // Absent, not zero: a zero duct length is a measurement, and nobody measured.
  assert.equal(src.network?.totalDuctLengthM, undefined);
});

test('the coverage table is marked provisional when no design has been done', () => {
  const p = build().presentation;
  assert.equal(p.coverage.provisional, true);
  assert.match(p.coverage.provisionalNote, /confirmed during detailed design/i);
});

test('the zone schedule claims no constant zone nobody has chosen', () => {
  const p = build().presentation;
  // On a designed job the zoning engine decides which zone runs constantly.
  // On a quote nobody has, so no row carries that note.
  for (const row of p.zones.rows) assert.equal(row.note, '');
});

// ── 3. THE ESTIMATOR'S OWN SCOPE REACHES THE PAGE ──────────────────────────

test('the typed inclusions and exclusions reach the customer page verbatim', () => {
  const d = quoteOnlyDraft();
  const p = build(d).presentation;
  assert.ok(p.scopeOfWork, 'no scope of work on the presentation');
  assert.deepEqual(p.scopeOfWork.inclusions, d.inclusions);
  assert.deepEqual(p.scopeOfWork.exclusions, d.exclusions);
  assert.equal(p.scopeOfWork.summary, d.scope.summary);
});

test('a plan image is only shown when one was supplied AND approved', () => {
  const src = (over) => draftToQuoteSource(quoteOnlyDraft(over), { upgrades: UPGRADES });
  assert.equal(src({}).quoteScope.planImage, null);
  assert.equal(src({ planImage: { src: 'https://x/p.png', approved: false } })
    .quoteScope.planImage, null);
  const ok = src({ planImage: { src: 'https://x/p.png', approved: true } });
  assert.equal(ok.quoteScope.planImage.src, 'https://x/p.png');
});

test('the per-room outlet counts the estimator typed reach the coverage table', () => {
  const p = build().presentation;
  const living = p.coverage.rooms.find(r => /Living/.test(r.name));
  assert.equal(living.outlets, 3, 'the typed count was dropped for want of a schedule');
  const total = p.coverage.rooms.reduce((s, r) => s + r.outlets, 0);
  assert.equal(total, 10);
});

// ── 4. INVALID PRICES ARE STILL REFUSED ────────────────────────────────────

test('a system with no price stops the quote', () => {
  const d = quoteOnlyDraft({ systems: [
    { id: 'sys-a', brand: 'Daikin', model: 'FDYAN160AV1', capacityKw: 16 }] });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.NO_PRICE));
});

test('a system priced at zero stops the quote', () => {
  const d = quoteOnlyDraft({ systems: [
    { id: 'sys-a', brand: 'Daikin', model: 'FDYAN160AV1', capacityKw: 16,
      priceIncGst: 0 }] });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.BAD_PRICE));
});

test('a negative price is a mistake, not a discount', () => {
  const d = quoteOnlyDraft({ systems: [
    { id: 'sys-a', brand: 'Daikin', model: 'FDYAN160AV1', capacityKw: 16,
      priceIncGst: -500 }] });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.BAD_PRICE));
});

test('a quote with no price builds no presentation', () => {
  const d = quoteOnlyDraft({ systems: [
    { id: 'sys-a', brand: 'Daikin', model: 'FDYAN160AV1', capacityKw: 16 }] });
  const built = build(d);
  assert.equal(built.ok, false);
  assert.ok(codes(built.blockers).includes('NO_SELL_PRICE')
    || codes(built.blockers).includes('NO_SYSTEM_TO_QUOTE'),
    JSON.stringify(codes(built.blockers)));
});

// ── 5. MISSING QUOTE INFORMATION IS STILL REFUSED ──────────────────────────

test('no equipment means there is nothing to quote', () => {
  assert.ok(codes(gateOf(quoteOnlyDraft({ systems: [] })).blockers)
    .includes(DRAFT_BLOCK.NO_EQUIPMENT));
});

test('a system with no model stops the quote', () => {
  const d = quoteOnlyDraft({ systems: [
    { id: 'sys-a', brand: 'Daikin', priceIncGst: 16027 }] });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.NO_EQUIPMENT));
});

test('a quote with no customer name does not go out', () => {
  const d = quoteOnlyDraft({ customer: { name: '', address: '12 Boronia Street, Buderim' } });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.NO_CUSTOMER));
});

test('a quote with no site address does not go out', () => {
  const d = quoteOnlyDraft({ customer: { name: 'Test Quote', address: '' }, siteAddress: '' });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.NO_CUSTOMER));
});

test('a quote with no inclusions does not go out', () => {
  assert.ok(codes(gateOf(quoteOnlyDraft({ inclusions: [] })).blockers)
    .includes(DRAFT_BLOCK.NO_SCOPE));
});

test('no exclusions is worth saying, and does not stop the quote', () => {
  const g = gateOf(quoteOnlyDraft({ exclusions: [] }));
  assert.equal(g.ok, true);
  assert.ok(codes(g.warnings).includes('DRAFT_NO_EXCLUSIONS'));
});

test('a fake customer is still refused on a quote-only job', () => {
  const d = quoteOnlyDraft({
    customer: { name: 'Sample Customer', email: 'sample@example.invalid',
                phone: '0400 000 000', address: '1 Example Street' } });
  const built = build(d);
  assert.equal(built.ok, false);
  assert.ok(codes(built.blockers).includes('CUSTOMER_DATA_NOT_REAL'));
});

// ── 6. THE QUOTE MUST AGREE WITH ITSELF ────────────────────────────────────

test('a zone count that disagrees with the rooms stops the quote', () => {
  // The scope says 6 zones; the rooms are grouped into 2. The page would print
  // one of those numbers and the rest of the quote would contradict it.
  const d = quoteOnlyDraft({ scope: {
    outletCount: 4, returnCount: 1, zoneCount: 6,
    conditionedRooms: [
      { label: 'Living', zone: 'Living', outlets: 3 },
      { label: 'Master', zone: 'Master', outlets: 1 }
    ] } });
  const g = gateOf(d);
  assert.ok(codes(g.blockers).includes(DRAFT_BLOCK.ZONE_COUNT_MISMATCH),
    JSON.stringify(codes(g.blockers)));
});

test('per-room outlets that do not add up to the total stop the quote', () => {
  const d = quoteOnlyDraft({ scope: {
    outletCount: 12, returnCount: 2, zoneCount: 2,
    conditionedRooms: [
      { label: 'Living', zone: 'Living', outlets: 3 },
      { label: 'Master', zone: 'Master', outlets: 1 }
    ] } });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.OUTLET_COUNT_MISMATCH));
});

test('a room list with no outlet counts is not held to the total', () => {
  // Rooms may be listed for coverage before anyone has apportioned the
  // outlets. That is incomplete, not contradictory, and it does not block.
  const d = quoteOnlyDraft({ scope: {
    outletCount: 10, returnCount: 2, zoneCount: 2,
    conditionedRooms: [
      { label: 'Living', zone: 'Living' }, { label: 'Master', zone: 'Master' }
    ] } });
  const g = gateOf(d);
  assert.ok(!codes(g.blockers).includes(DRAFT_BLOCK.OUTLET_COUNT_MISMATCH));
  assert.equal(g.ok, true, JSON.stringify(codes(g.blockers)));
});

// ── 7. INCOMPATIBLE OPTIONS ────────────────────────────────────────────────

test('a Daikin-only upgrade is refused on a quote whose chosen system is a Braemar', () => {
  const d = quoteOnlyDraft({ chosenSystemId: 'sys-b' });
  const g = gateOf(d);
  assert.ok(codes(g.blockers).includes(DRAFT_BLOCK.OPTION_INCOMPATIBLE),
    JSON.stringify(codes(g.blockers)));
});

test('a brand-locked upgrade is withheld from the system it does not fit', () => {
  const p = build().presentation;
  const at5 = p.options.find(o => o.id === 'at5');
  // Offered against the Daikin, and not against the Braemar the customer can
  // also choose on the same page.
  assert.deepEqual(at5.forSystemIds, ['sys-a']);
});

test('an unpriced upgrade is never offerable', () => {
  const up = [{ id: 'nope', title: 'Mystery extra', requires: ['has_zoning'], enabled: true }];
  const d = quoteOnlyDraft({ selectedUpgradeIds: ['nope'] });
  const g = quoteDraftGate(d, { upgrades: up });
  assert.ok(codes(g.blockers).includes(DRAFT_BLOCK.OPTION_UNPRICED));
});

test('an upgrade needing zoning is refused on an unzoned quote', () => {
  const d = quoteOnlyDraft({
    scope: { outletCount: 4, returnCount: 1, zoneCount: 1, conditionedRooms: [] },
    selectedUpgradeIds: ['at5'] });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.OPTION_INCOMPATIBLE));
});

// ── 8. A COUNTED UPGRADE IS PRICED BY ITS COUNT ────────────────────────────

test('the sensor count the estimator entered prices the sensors', () => {
  const p = build().presentation;
  const line = p.investment.selectedOptions.find(o => o.id === 'sensor');
  assert.ok(line, 'the sensors fell off the offer');
  assert.equal(line.quantity, 4);
  assert.equal(line.priceIncGst, 440);          // 4 × $110
});

test('a counted upgrade with no count does not go out priced at nothing', () => {
  // The library default is 0. Sent as a bare id the upgrade would be dropped
  // from the offer silently, which is how four sensors came to be free.
  const d = quoteOnlyDraft({ sensorCount: null, upgradeQuantities: {} });
  const g = gateOf(d);
  assert.ok(codes(g.blockers).includes(DRAFT_BLOCK.SENSOR_COUNT_NOT_SET),
    JSON.stringify(codes(g.blockers)));
});

test('the selection carries the count, not just the id', () => {
  const sel = draftSelectedOptions(quoteOnlyDraft(), { upgrades: UPGRADES });
  assert.deepEqual(sel, ['at5', { id: 'sensor', quantity: 4 }]);
});

test('removing an option removes its price', () => {
  const full = build().presentation.investment.totalIncGst;
  const d = quoteOnlyDraft({ selectedUpgradeIds: ['at5'], sensorCount: 0,
                             upgradeQuantities: {} });
  const less = build(d).presentation.investment.totalIncGst;
  assert.equal(full, 17817);                     // 16027 + 1350 + 440
  assert.equal(less, 17377);                     // 16027 + 1350
  assert.equal(full - less, 440);
});

// ── 9. THE TOTAL AND ITS BREAKDOWN RECONCILE ───────────────────────────────

test('the GST breakdown is of the total the customer is accepting', () => {
  const inv = build().presentation.investment;
  assert.equal(inv.totalIncGst, 17817);
  assert.equal(Math.round((inv.totalExGst + inv.totalGst) * 100) / 100, inv.totalIncGst);
  assert.equal(inv.totalGst, 1619.73);
});

test('the deposit is a percentage of the total, options included', () => {
  const inv = build().presentation.investment;
  assert.equal(inv.deposit.percent, 50);
  assert.equal(inv.deposit.amount, Math.round(inv.totalIncGst * 50) / 100);
});

test('switching the chosen system changes the price on the page', () => {
  // The Braemar is $1,474 cheaper, and the AirTouch does not fit it, so its
  // $1,350 comes off too. The page cannot show the Daikin price beside a
  // Braemar heading.
  const d = quoteOnlyDraft({ chosenSystemId: 'sys-b', selectedUpgradeIds: [],
                             sensorCount: 0, upgradeQuantities: {} });
  const inv = build(d).presentation.investment;
  assert.equal(inv.baseIncGst, 14553);
  assert.equal(inv.totalIncGst, 14553);
});

test('an upgrade that does not fit the chosen system carries no price into the total', () => {
  const d = quoteOnlyDraft({ chosenSystemId: 'sys-b', selectedUpgradeIds: ['at5'],
                             sensorCount: 0, upgradeQuantities: {} });
  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  const built = buildPresentation({
    design: src, customer: d.customer, job: { siteAddress: d.siteAddress },
    content: quoteOnlyContent(), settings: SETTINGS,
    proposalNumber: d.proposalNumber, revision: 1, status: 'issued',
    preparedAt: '2026-10-16T00:00:00Z', expiresAt: '2026-11-15T00:00:00Z',
    systemOptions: src.systemOptions, chosenSystemId: 'sys-b',
    selectedOptionIds: draftSelectedOptions(d, { upgrades: UPGRADES })
  });
  // The gate refuses the quote outright, which is the stronger answer: an
  // offer that cannot be installed is not issued at all.
  assert.equal(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.OPTION_INCOMPATIBLE), true);
  // And if it were built anyway, the AirTouch is not on the Braemar's bill.
  if (built.ok) {
    const at5 = built.presentation.investment.selectedOptions.find(o => o.id === 'at5');
    assert.ok(!at5 || !at5.priceIncGst, 'a Daikin-only kit was priced onto a Braemar');
  }
});

// ── 10. THE DRAFT ITSELF ───────────────────────────────────────────────────

test('a new draft is normalised and schema-stamped', () => {
  const d = createQuoteDraft({});
  assert.equal(d.schema, QUOTE_DRAFT_SCHEMA);
  assert.equal(d.status, 'draft');
  assert.equal(d.validDays, 30);
  assert.deepEqual(d.systems, []);
  assert.equal(d.chosenSystemId, null);
});

test('the recommended system is the one quoted when none was chosen', () => {
  const d = quoteOnlyDraft({ chosenSystemId: '' });
  assert.equal(chosenSystem(d).id, 'sys-a');
});

test('an empty price string stays absent rather than becoming zero', () => {
  // Number('') is 0, which is how a quote with no price read as a quote at
  // nothing and passed every presence check.
  const d = normaliseQuoteDraft({ systems: [{ brand: 'Daikin', model: 'X', priceIncGst: '' }] });
  assert.equal(d.systems[0].priceIncGst, null);
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.NO_PRICE));
});

test('a configured zero stays zero and is not nudged into a default', () => {
  const d = normaliseQuoteDraft({ scope: { outletCount: 0, zoneCount: 0 },
                                  sensorCount: 0, validDays: 0 });
  assert.equal(d.scope.outletCount, 0);
  assert.equal(d.scope.zoneCount, 0);
  assert.equal(d.sensorCount, 0);
  assert.equal(d.validDays, 0);
});

test('an outlet count of nothing is worth saying', () => {
  const d = quoteOnlyDraft({ scope: {
    outletCount: null, returnCount: 2, zoneCount: 1, conditionedRooms: [] },
    selectedUpgradeIds: [], sensorCount: 0, upgradeQuantities: {} });
  assert.ok(codes(gateOf(d).warnings).includes('DRAFT_NO_OUTLET_COUNT'));
});

test('an upgrade not in the library is not quietly priced', () => {
  const d = quoteOnlyDraft({ selectedUpgradeIds: ['ghost'], sensorCount: 0,
                             upgradeQuantities: {} });
  const g = gateOf(d);
  assert.ok(codes(g.warnings).includes('DRAFT_UPGRADE_UNKNOWN'));
  const p = build(d).presentation;
  assert.ok(!p.investment.selectedOptions.some(o => o.id === 'ghost'));
});

// ── 11. NO INTERNAL COSTING REACHES THE CUSTOMER PAGE ──────────────────────

test('the customer page carries no cost, margin or supplier figure', () => {
  const p = build().presentation;
  const json = JSON.stringify({ ...p, _internal: undefined });
  for (const word of ['margin', 'marginPercent', 'supplierCost', 'costIncGst',
                      'tradePrice', 'profit', 'bom']) {
    assert.ok(!new RegExp('"' + word + '"').test(json),
      word + ' reached the customer presentation');
  }
});

// ── 12. A TEST QUOTE IS LABELLED, AND IS STILL CHECKED ─────────────────────

test('a test quote says so on the page', () => {
  const p = build().presentation;
  assert.equal(p.testQuote, true);
  assert.match(p.testQuoteNote, /TEST QUOTE/);
  assert.match(p.testQuoteNote, /not an offer/i);
  // And it is not a demonstration: the content is NAC's real library, so what
  // Nick reviews is what a customer would see.
  assert.equal(p.demonstration, false);
});

test('a real quote carries no test label', () => {
  const d = quoteOnlyDraft({ customer: {
    name: 'A Real Looking Name', email: 'someone@bigpond.com',
    phone: '0412 665 108', address: '12 Boronia Street, Buderim QLD 4556' } });
  const p = build(d, { testQuote: false }).presentation;
  assert.equal(p.testQuote, false);
  assert.equal(p.testQuoteNote, null);
});

test('a test quote still needs a reachable contact', () => {
  const d = quoteOnlyDraft({ customer: {
    name: 'Test Quote — do not send', email: 'nope@example.invalid', phone: '',
    address: '12 Boronia Street, Buderim QLD 4556' } });
  const built = build(d);
  assert.equal(built.ok, false);
  assert.ok(codes(built.blockers).includes('CUSTOMER_DATA_NOT_REAL'));
});

test('a test quote still needs a real site address', () => {
  const d = quoteOnlyDraft({ customer: {
    name: 'Test Quote — do not send', email: 'quotes@nacelectrical.com.au',
    phone: '0455 123 456', address: '1 Example Street' }, siteAddress: '1 Example Street' });
  const built = build(d);
  assert.equal(built.ok, false);
  assert.ok(codes(built.blockers).includes('CUSTOMER_DATA_NOT_REAL'));
});

test('the test-quote name is recorded as a note, not waved through silently', () => {
  const src = draftToQuoteSource(quoteOnlyDraft(), { upgrades: UPGRADES });
  const d = quoteOnlyDraft();
  const g = presentationGate(src, {
    trust: quoteOnlyContent().trust, customer: d.customer, siteAddress: d.siteAddress,
    settings: SETTINGS, issuing: true, testQuote: true });
  assert.equal(g.ok, true);
  assert.ok(codes(g.notes).includes('TEST_QUOTE_NAME'));
});

test('without the test-quote flag the placeholder name blocks', () => {
  const built = build(quoteOnlyDraft(), { testQuote: false });
  assert.equal(built.ok, false);
  assert.ok(codes(built.blockers).includes('CUSTOMER_DATA_NOT_REAL'));
});

// ── 13. THE CUSTOMER PAGE ITSELF ───────────────────────────────────────────

import { renderPresentationHtml } from '../designer/ui/presentation-html.mjs';

const html = () => renderPresentationHtml(build().presentation, { token: 'TESTTOKEN' });

test('the cover names the customer and the property', () => {
  const h = html();
  assert.match(h, /class="cover/);
  assert.ok(h.includes('Prepared for'), 'the cover does not say who it is for');
  assert.ok(h.includes('12 Boronia Street, Buderim QLD 4556'),
    'the cover does not say which house');
});

test('the cover carries the GST-inclusive total', () => {
  assert.ok(html().includes('$17,817'), 'the headline figure is not on the cover');
});

test('the test banner is the first thing on the page', () => {
  const h = html();
  const banner = h.indexOf('test-banner');
  const cover = h.indexOf('class="cover');
  assert.ok(banner > -1, 'no test banner');
  assert.ok(banner < cover, 'the banner comes after the cover');
});

test('the exclusions are on the customer page', () => {
  const h = html();
  assert.ok(h.includes('Not included'), 'no exclusions heading');
  assert.ok(h.includes('Asbestos handling of any kind'), 'an exclusion is missing');
  assert.ok(h.includes('Switchboard or circuit upgrades'), 'an exclusion is missing');
});

test('the inclusions are not printed twice', () => {
  const h = html();
  // The evidence cards and the typed list both describe the same job. Showing
  // both put "Removal of installation waste" on the page in two places.
  const hits = (h.match(/Removal of all installation waste/g) || []).length;
  assert.equal(hits, 1, 'the typed inclusions appear ' + hits + ' times');
  assert.ok(!h.includes('What is included'), 'the evidence card grid is also drawn');
});

test('the investment column adds up to the total beside it', () => {
  const inv = build().presentation.investment;
  const column = (inv.baseIncGst || 0)
    + (inv.selectedOptions || []).reduce((s, o) => s + o.priceIncGst, 0);
  assert.equal(Math.round(column * 100) / 100, inv.totalIncGst);
  const h = html();
  assert.ok(h.includes('Total excluding GST'), 'the GST split is not shown');
  assert.ok(h.includes(money(inv.totalGst)), 'the GST shown is not the total’s GST');
});

test('the customer can accept, decline or ask a question', () => {
  const h = html();
  assert.ok(h.includes('Accept proposal'));
  assert.ok(h.includes('Decline proposal'));
  assert.ok(h.includes('Ask a question'));
});

test('once it has expired, there is nothing left to accept', () => {
  // The other half of the same rule, and the reason the test above has to pin
  // its clock: a quote whose validity has run out must not still carry a
  // button that commits NAC to a price it set six weeks ago.
  const p = build(undefined, { now: '2026-12-01T00:00:00Z' });
  assert.equal(p.presentation.expired, true);
  assert.equal(p.presentation.acceptance.canAccept, false);
  const h = renderPresentationHtml(p.presentation, { token: 'tok' });
  assert.ok(h.includes('This proposal has expired'));
  // The page's own script still carries 'Accept proposal' as the label it
  // would restore a button to after a failed submit, so the check is on what
  // a customer can actually press rather than on the string appearing at all.
  const visible = h.replace(/<script[\s\S]*?<\/script>/g, '');
  assert.ok(!visible.includes('Accept proposal'), 'an expired quote still offered Accept');
  assert.ok(!/<button[^>]*id="accept/i.test(visible), 'the accept button is still rendered');
});

test('a counted upgrade is a spinner the customer can actually see', () => {
  const h = html();
  assert.match(h, /class="opt-q"[^>]*value="4"/);
  // The 22px tick-box rule must not be shrinking it any more.
  assert.ok(!/\.opt input\{width:22px/.test(h), 'the quantity spinner is sized as a tick box');
});

test('an empty column is not printed as a row of dashes', () => {
  // The outlet TYPE is settled at detailed design, so a quote has none.
  const h = html();
  assert.ok(!h.includes('>Outlet type<'), 'an empty outlet-type column was printed');
});

test('nothing on the page is a broken image or a placeholder box', () => {
  // Base64 image data is not prose. A megabyte of it contains "todo", "tbc"
  // and "xxx" by arithmetic, and searching the raw page for those words found
  // them inside a photograph of an outdoor unit.
  const h = html().replace(/data:[a-z/+-]+;base64,[A-Za-z0-9+/=]+/g, 'data:…');
  assert.ok(!/src="(|#|about:blank)"/.test(h), 'an image with no source');
  // `placeholder="Full name"` on the acceptance form is the HTML attribute
  // and is exactly what belongs there, so the check is for placeholder
  // CONTENT, not for the word.
  assert.ok(!/lorem ipsum|TODO|FIXME|TBC|XXX|\[insert/i.test(h));
  assert.ok(!/Sample Customer|example\.com|example\.invalid|0400 000 000/i.test(h));
});

// ── 14. A THIN LIBRARY MAKES A SHORT PAGE, NEVER A BROKEN ONE ──────────────

test('a library with nothing in it leaves sections out rather than empty', () => {
  // Nick: "never show broken images or placeholders on an issued proposal."
  const d = quoteOnlyDraft();
  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  const built = buildPresentation({
    design: src, customer: d.customer, job: { siteAddress: d.siteAddress },
    // No logo, no photographs, no reviews, no past work — a fresh install.
    content: { trust: quoteOnlyContent().trust, upgrades: UPGRADES,
               termsAndConditions: quoteOnlyContent().termsAndConditions,
               reviews: [], installations: [], images: [] },
    settings: SETTINGS, proposalNumber: d.proposalNumber, revision: 1, status: 'issued',
    preparedAt: '2026-10-16T00:00:00Z', expiresAt: '2026-11-15T00:00:00Z',
    systemOptions: src.systemOptions, chosenSystemId: src.chosenSystemId,
    selectedOptionIds: draftSelectedOptions(d, { upgrades: UPGRADES }),
    testQuote: true
  });
  assert.equal(built.ok, true, JSON.stringify(codes(built.blockers)));
  const p = built.presentation;
  // The sections with no content are absent, not empty.
  assert.equal(p.reviews.length, 0);
  assert.equal(p.installations.length, 0);
  assert.equal(p.hero.heroImage, null);
  assert.equal(p.system.image, null, 'a lookalike product photo was substituted');

  const h = renderPresentationHtml(p, { token: 'T' });
  // Nothing is drawn for them.
  assert.ok(!h.includes('What our customers say'), 'an empty reviews section was drawn');
  assert.ok(!h.includes('Recent NAC installations'), 'an empty gallery was drawn');
  assert.ok(!/<img[^>]+src="(?:|#|about:blank)"/.test(h), 'an image with no source');
  // And the page still has the things that make it a quote.
  assert.ok(h.includes('$17,817'));
  assert.ok(h.includes('Accept proposal'));
  assert.ok(h.includes('Not included'));
});

test('the missing content is reported internally, item by item', async () => {
  const { assetRequest } = await import('../designer/engines/asset-request.mjs');
  const r = assetRequest({ trust: quoteOnlyContent().trust, reviews: [], images: [],
                           installations: [] },
    { unit: { brandName: 'Daikin', model: 'FDYAN160AV1' } });
  // Every gap says what it is, why it matters, where it shows and how to fix it.
  for (const n of r.needs) {
    assert.ok(n.what && n.why && n.where, JSON.stringify(n));
  }
  // The things NAC genuinely has not supplied are named.
  const what = r.needs.map(n => n.what).join(' | ');
  assert.match(what, /cover photograph/i);
  assert.match(what, /installation photographs/i);
  assert.match(what, /electrical contractor licence/i);
  // And nothing is invented to fill them.
  assert.ok(!/placeholder|stock photo|sample/i.test(what));
});

// ── 15. THE PAGE'S OWN SAFETY RULES ────────────────────────────────────────

test('a failed acceptance puts the button back and says what happened', () => {
  const h = html();
  // The page fired the acceptance and forgot it: on a dropped connection the
  // button sat on "Sending…", disabled, with nothing to say what had happened,
  // and the customer could not try again.
  assert.match(h, /btn\.disabled=false/, 'the accept button is never re-enabled');
  assert.match(h, /could not send your acceptance/i, 'no message on a failed send');
  assert.match(h, /pressing it twice cannot accept this twice/i,
    'the retry does not reassure the customer it is safe');
  // And it still never claims success it does not have.
  assert.ok(!/thank you/i.test(h.split('acceptForm')[1] || ''));
});

test('looking at the other system does not throw away what was ticked', () => {
  const h = html();
  // A customer who ticks the AirTouch, looks at the Braemar to compare, and
  // comes back to the Daikin had their AirTouch silently un-ticked and the
  // price drop $1,350 with nothing on the page to say why.
  assert.match(h, /data-was-checked/, 'the selection is not put aside');
  assert.match(h, /data-was-value/, 'the count is not put aside');
});

// ── 16. THE ZONE CONTROL ───────────────────────────────────────────────────

test('a kit that cannot cover the zones stops the quote', () => {
  // Nick: "Siemens is used if not AirTouch." The kits are 4, 6 and 8 zone and
  // they are sized to the job — a 4-zone kit on a 6-zone house goes out naming
  // a part that cannot do what the rest of the page promises.
  const d = quoteOnlyDraft({
    controller: { id: 'siemens_z4', name: 'Siemens Home zone control — 4 zone',
                  zoneCount: 4 } });
  const g = gateOf(d);
  assert.ok(codes(g.blockers).includes(DRAFT_BLOCK.CONTROLLER_TOO_SMALL),
    JSON.stringify(codes(g.blockers)));
  assert.match(g.blockers.find(b => b.code === DRAFT_BLOCK.CONTROLLER_TOO_SMALL).message,
    /handles 4 zone\(s\) and this quote is for 6/);
});

test('a kit that covers the zones passes', () => {
  const d = quoteOnlyDraft({
    controller: { id: 'siemens_z6', name: 'Siemens Home zone control — 6 zone',
                  zoneCount: 6 } });
  assert.ok(!codes(gateOf(d).blockers).includes(DRAFT_BLOCK.CONTROLLER_TOO_SMALL));
});

test('a zoned quote with no controller named does not go out', () => {
  const d = quoteOnlyDraft({ controller: {} });
  assert.ok(codes(gateOf(d).blockers).includes(DRAFT_BLOCK.NO_CONTROLLER));
});

test('an unzoned quote needs no controller', () => {
  const d = quoteOnlyDraft({
    controller: {},
    scope: { outletCount: 4, returnCount: 1, zoneCount: 1, conditionedRooms: [] },
    selectedUpgradeIds: [], sensorCount: 0, upgradeQuantities: {} });
  const g = gateOf(d);
  assert.ok(!codes(g.blockers).includes(DRAFT_BLOCK.NO_CONTROLLER));
  assert.equal(g.ok, true, JSON.stringify(codes(g.blockers)));
});

test('the Siemens kits are on file with their MMEM codes and costs', async () => {
  const { ZONE_CONTROLLERS } = await import('../designer/engines/catalogue.mjs');
  const kits = ZONE_CONTROLLERS.filter(c => /^siemens_/.test(c.id));
  assert.equal(kits.length, 3, 'the 4, 6 and 8 zone kits');
  assert.deepEqual(kits.map(k => k.maxZones).sort((a, b) => a - b), [4, 6, 8]);
  for (const k of kits) {
    assert.ok(k.cost > 0, k.id + ' has no cost on file');
    assert.match(k.supplierCode, /^MMASEM\dZTPKIT$/);
    // Fits any brand: it is a zone kit, not a manufacturer's own controller.
    assert.equal(k.brandLock, null);
  }
});

test('the controller cost never leaves for the customer page', async () => {
  // $295.00 is the Siemens 6-zone kit's MMEM cost, and it is inside the job
  // price the estimator typed. A customer may be told the part and how many
  // zones it handles — never what NAC paid for it.
  const d = quoteOnlyDraft({
    controller: { id: 'siemens_z6', name: 'Siemens Home zone control — 6 zone',
                  zoneCount: 6, cost: 295 } });
  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  // The whole key set, pinned: anything new on this object is something new
  // a customer's browser receives, and that has to be a decision.
  // `imageId` is a library id, not a price and not a cost: it names which of
  // NAC's approved photographs goes beside the part on the page, and the page
  // was always going to be told that one way or another.
  assert.deepEqual(Object.keys(src.controller).sort(),
    ['imageId', 'includedInSystem', 'maxZones', 'name', 'priceIncGst']);
  // `priceIncGst` is what a CUSTOMER would be charged for the kit on the rare
  // job where it is not in the system price — never the supplier cost, and
  // null whenever it is included.
  assert.equal(src.controller.includedInSystem, true);
  assert.equal(src.controller.priceIncGst, null);
  assert.ok(!('cost' in src.controller), 'the supplier cost travelled');
  assert.ok(!('supplierCode' in src.controller));
  const built = build(d).presentation;
  const blob = JSON.stringify(built) + renderPresentationHtml(built, { token: 'T' });
  assert.ok(!/\b295\b/.test(blob.replace(/data:[a-z/+-]+;base64,[A-Za-z0-9+/=]+/g, '')),
    'the supplier cost reached the customer page');
  // And the part itself is named, because the customer is buying it.
  assert.equal(built.zones.controller, 'Siemens Home zone control — 6 zone');
  assert.equal(built.zones.controllerMaxZones, 6);
});

test('the house rule sizes the kit to the job, and says it did', async () => {
  const { ZONE_CONTROLLERS } = await import('../designer/engines/catalogue.mjs');
  const { selectZoneController } = await import('../designer/engines/equipment.mjs');
  const at = (zoneCount) => selectZoneController(ZONE_CONTROLLERS,
    { brandId: 'daikin', zoneCount });
  assert.equal(at(4).recommended.id, 'siemens_z4');
  assert.equal(at(5).recommended.id, 'siemens_z6', 'five zones take the next kit up');
  assert.equal(at(6).recommended.id, 'siemens_z6');
  assert.equal(at(8).recommended.id, 'siemens_z8');
  assert.equal(at(6).basis, 'nac_house_rule');
  assert.match(at(6).houseRuleNote, /Siemens/);
  // Past the largest kit the rule cannot apply, and says so rather than
  // picking something that does not fit.
  assert.equal(at(12).houseRuleApplies, false);
});

// ── CHOOSING THE ZONES ─────────────────────────────────────────────────────
//
// Nick, 5 November 2026: "Want to be able to choose the zones."
//
// Before this a zone was not a thing. There was a number in the scope and a
// free-text box on every room, so the same name had to be typed once per room,
// "Living" and "living" were two zones, and a typo was an extra zone that
// blocked the quote on a mismatch with the number.

test('a zone list, in the estimator’s order, drives the count', () => {
  const d = normaliseQuoteDraft(quoteOnlyDraft({ scope: {
    outletCount: 4, returnCount: 1, zoneCount: 99,
    zonesChosen: true,
    zones: ['Living', 'Bedrooms', 'Study'],
    conditionedRooms: [
      { label: 'Living', zone: 'Living', outlets: 2 },
      { label: 'Master', zone: 'Bedrooms', outlets: 1 },
      { label: 'Bedroom 2', zone: 'Bedrooms', outlets: 1 }
    ] } }));
  assert.deepEqual(d.scope.zones, ['Living', 'Bedrooms', 'Study']);
  // The typed 99 does not survive a list: with a list the two cannot disagree,
  // which is the whole point of having one.
  assert.equal(d.scope.zoneCount, 3);
  assert.equal(d.scope.zonesChosen, true);

  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  assert.deepEqual(src.zones.zones.map(z => z.name), ['Living', 'Bedrooms', 'Study']);
  assert.deepEqual(src.zones.zones[1].rooms, ['Master', 'Bedroom 2']);
  // A zone with no rooms in it yet is STILL A ZONE: it is on the quote because
  // somebody put it there, and dropping it would change the printed count.
  assert.deepEqual(src.zones.zones[2].rooms, []);
  assert.equal(src.zones.zoneCount, 3);
});

test('a zone list nobody chose does NOT take over the typed count', () => {
  // The flag is stored, not inferred from "the list is non-empty". Normalising
  // seeds a list from the rooms, so one round trip through the store would
  // otherwise turn every quote raised before today into one whose zones had
  // been chosen — and silently replace a number already on a customer's page.
  const once = normaliseQuoteDraft(quoteOnlyDraft({ scope: {
    outletCount: 4, returnCount: 1, zoneCount: 6,
    conditionedRooms: [
      { label: 'Living', zone: 'Living', outlets: 3 },
      { label: 'Master', zone: 'Master', outlets: 1 }
    ] } }));
  assert.equal(once.scope.zonesChosen, false);
  assert.equal(once.scope.zoneCount, 6, 'the typed count was overwritten');
  // Round-tripped, it still disagrees, and still says so.
  const twice = normaliseQuoteDraft(once);
  assert.equal(twice.scope.zoneCount, 6);
  assert.ok(codes(gateOf(twice).blockers).includes(DRAFT_BLOCK.ZONE_COUNT_MISMATCH));
});

test('a room in a zone that is not on the list stops the quote', () => {
  const d = quoteOnlyDraft({ scope: {
    outletCount: 4, returnCount: 1,
    zonesChosen: true, zones: ['Living', 'Bedrooms'],
    conditionedRooms: [
      { label: 'Living', zone: 'Living', outlets: 2 },
      { label: 'Master', zone: 'Bedroom', outlets: 2 }
    ] } });
  const g = gateOf(d);
  assert.ok(codes(g.blockers).includes(DRAFT_BLOCK.ZONE_COUNT_MISMATCH),
    JSON.stringify(codes(g.blockers)));
  assert.match(g.blockers.find(b => b.code === DRAFT_BLOCK.ZONE_COUNT_MISMATCH).message,
    /Bedroom/);
});

test('zone names differing only in case are one zone', () => {
  const d = normaliseQuoteDraft(quoteOnlyDraft({ scope: {
    outletCount: 2, returnCount: 1,
    zonesChosen: true, zones: ['Living', 'living', 'LIVING'],
    conditionedRooms: [{ label: 'Living', zone: 'living', outlets: 2 }] } }));
  assert.deepEqual(d.scope.zones, ['Living']);
  assert.equal(d.scope.zoneCount, 1);
  // And the room still finds its zone, whichever way it was typed.
  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  assert.deepEqual(src.zones.zones[0].rooms, ['Living']);
  assert.deepEqual(codes(gateOf(d).blockers).filter(c => c === DRAFT_BLOCK.ZONE_COUNT_MISMATCH),
    []);
});

test('an empty zone and an unzoned room are warnings, never blockers', () => {
  const d = quoteOnlyDraft({ scope: {
    outletCount: 4, returnCount: 1,
    zonesChosen: true, zones: ['Living', 'Study'],
    conditionedRooms: [
      { label: 'Living', zone: 'Living', outlets: 2 },
      { label: 'Hall', zone: '', outlets: 2 }
    ] } });
  const g = gateOf(d);
  // A zone really can be quoted before its rooms are settled, and a room
  // really can sit outside the zoning. Both print, so both are said out loud.
  assert.ok(!codes(g.blockers).includes(DRAFT_BLOCK.ZONE_COUNT_MISMATCH));
  assert.ok(codes(g.warnings).includes('DRAFT_ZONE_WITHOUT_ROOMS'),
    JSON.stringify(codes(g.warnings)));
  assert.ok(codes(g.warnings).includes('DRAFT_ROOM_WITHOUT_ZONE'));
  assert.match(g.warnings.find(w => w.code === 'DRAFT_ZONE_WITHOUT_ROOMS').message, /Study/);
  assert.match(g.warnings.find(w => w.code === 'DRAFT_ROOM_WITHOUT_ZONE').message, /Hall/);
});

test('quoting on a zone count alone is still a way through', () => {
  // No rooms grouped, no zone list: the estimator who walked the house and
  // knows it is six zones is not made to build a list before pricing it.
  const d = normaliseQuoteDraft(quoteOnlyDraft({ scope: {
    outletCount: 12, returnCount: 2, zoneCount: 6, conditionedRooms: [] } }));
  assert.deepEqual(d.scope.zones, []);
  assert.equal(d.scope.zoneCount, 6);
  assert.deepEqual(codes(gateOf(d).blockers), []);
  const src = draftToQuoteSource(d, { upgrades: UPGRADES });
  assert.deepEqual(src.zones.zones.map(z => z.name),
    ['Zone 1', 'Zone 2', 'Zone 3', 'Zone 4', 'Zone 5', 'Zone 6']);
});
