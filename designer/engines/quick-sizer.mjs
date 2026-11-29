// ─────────────────────────────────────────────────────────────────────────────
// SIX QUESTIONS, AND AN HONEST ANSWER
//
// Nick, 29 November 2026, showing a competitor's page: "Can we have a part
// like this?" Six chips on a public page — storeys, bedrooms, living areas,
// ceilings, glass, insulation — and an instant indicative system size.
//
// ── WHY THIS IS NOT THE PLAN READER ─────────────────────────────────────────
//
// The plan reader needs a floor plan, a minute of the customer's patience and
// an AI call. Most people looking at a website at nine at night have none of
// the three. This asks six things anybody knows about their own house and
// answers in the time it takes to tap them.
//
// It is a DIFFERENT TOOL, not a cheaper one, and the difference is the
// measurements: the plan reader reads real dimensions off a real sheet, and
// this counts rooms and applies a typical size to each. So it produces a
// RANGE and says so, every time, in those words.
//
// ── THERE IS NO AI IN HERE ──────────────────────────────────────────────────
//
// Nick's standing rule: AI must never invent engineering data. Nothing here
// is generated. Every factor below is NAC's own published figure out of
// designer/engines/settings.mjs, every outlet comes from NAC's OUTLET_RULES,
// and every zone from NAC's ZONING rule. The arithmetic is deterministic and
// the same six answers always give the same result.
//
// ── THE ANCHOR, WHICH IS THE POINT OF THE WHOLE FILE ────────────────────────
//
// On the middle answers — standard 2.4 m ceilings, NCC-standard insulation,
// an ordinary amount of west or north glass — the watts per square metre this
// produces comes to 145, WHICH IS NAC'S OWN EXISTING RULE. It has to: that
// rule is what every quote NAC has issued was sized from, and a public widget
// that quietly disagreed with it would be a second opinion on the business's
// own method. tests/quick-sizer.test.mjs fails if it drifts by more than a
// tenth of a watt.
//
// What the six answers do is move AROUND that anchor, using the factors the
// detailed engine already uses for the same things.
//
// ── THE ONE THING THAT IS AN ASSUMPTION ─────────────────────────────────────
//
// Turning "3 bedrooms" into square metres. Nobody can do that from a room
// count — it is the entire reason NAC asks for a floor plan — so this carries
// a table of TYPICAL room sizes, each with a low and a high, and the answer is
// the range those produce rather than a number pretending to be measured.
//
// Those figures are the only ones in this file that are not already NAC's.
// They are declared in one place below, shown to the customer under "what this
// assumes", and listed for Nick to confirm or change. They are not hidden
// inside the arithmetic.
//
// ── AND NO PRICE, EVER ──────────────────────────────────────────────────────
//
// Nick: "Keep internal costs and margins out of public responses, page source
// and customer-facing documents." This module is imported by the PUBLIC intake
// page, so it deliberately imports nothing that can reach a cost: not
// settings.mjs, not catalogue pricing, not rooms.mjs. The figures it needs
// from NAC's settings are restated in SIZING_BASIS below and a test asserts
// they still match. Drift is caught by a failing test rather than by a
// customer reading NAC's margin in the page source.
// ─────────────────────────────────────────────────────────────────────────────

import { OUTLET_RULES, ZONING } from './nac-standard.mjs';
import { outletsForRoom } from './outlet-plan.mjs';

const n = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  return Number.isFinite(x) ? x : null;
};
const round = (v, dp = 1) => {
  const f = Math.pow(10, dp);
  return Math.round((Number(v) + Number.EPSILON) * f) / f;
};
/** Outward to the nearest half kilowatt: a range must not look surveyed. */
const halfDown = (v) => Math.floor(v * 2) / 2;
const halfUp = (v) => Math.ceil(v * 2) / 2;

/**
 * NAC's own figures, restated for a page that must not import the settings
 * module. Every one of these is checked against DEFAULT_SETTINGS.load by
 * tests/quick-sizer.test.mjs.
 */
export const SIZING_BASIS = Object.freeze({
  /** The all-in rule every NAC quote has been sized from. */
  baseWattsPerM2: 145,
  litresPerSecondPerKw: 50,

  referenceCeilingHeightMm: 2400,
  ceilingHeightDamping: 0.7,
  ceilingHeightFactorMax: 1.35,

  /** What fraction of the floor is glass when nobody has measured it. */
  assumedGlazingRatio: 0.14,
  glazingWattsPerM2: 190,

  insulationFactors: Object.freeze({
    unknown: 1.06, none: 1.18, basic: 1.06, standard: 1.00, high: 0.92
  }),
  orientationFactors: Object.freeze({
    N: 1.05, S: 0.85, W: 1.30, unknown: 1.10
  }),

  /** Above this, a single indoor unit is not the answer. The intake's own rule. */
  singleSystemMaxKw: 18
});

/**
 * ── THE ASSUMPTIONS. NAC'S TO CONFIRM. ──────────────────────────────────────
 *
 * Typical conditioned room sizes on the Sunshine Coast, in square metres, each
 * with the spread that makes the answer a range. THESE ARE THE ONLY INVENTED
 * NUMBERS IN THIS FILE and they are deliberately the easiest thing in it to
 * find and change.
 *
 * `open` is the kitchen, dining and main living taken together, because NAC's
 * own ZONING rule treats those three as one open-plan space and a modern
 * Queensland house does not have them as separate rooms.
 */
export const TYPICAL_AREAS = Object.freeze({
  masterBedroom: Object.freeze({ low: 12, typical: 14, high: 17, label: 'Main bedroom' }),
  bedroom: Object.freeze({ low: 9, typical: 11, high: 13, label: 'Bedroom' }),
  open: Object.freeze({ low: 32, typical: 40, high: 50,
    label: 'Open-plan kitchen, dining and living' }),
  extraLiving: Object.freeze({ low: 14, typical: 18, high: 24,
    label: 'Additional living, media or rumpus room' }),
  circulation: Object.freeze({ low: 8, typical: 12, high: 16,
    label: 'Hallway and entry' })
});

/** The six questions, and the only answers each will take. */
export const QUESTIONS = Object.freeze([
  Object.freeze({ id: 'storeys', number: '01', title: 'How many storeys?',
    options: Object.freeze([
      { value: 'single', label: 'Single storey' },
      { value: 'two', label: 'Two storey' }
    ]), fallback: 'single' }),

  Object.freeze({ id: 'bedrooms', number: '02', title: 'Bedrooms to air condition',
    options: Object.freeze([
      { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' },
      { value: '4', label: '4' }, { value: '5', label: '5' }, { value: '6', label: '6+' }
    ]), fallback: '3' }),

  Object.freeze({ id: 'living', number: '03', title: 'Living areas',
    // The question has to say this, or somebody counts the kitchen, the dining
    // and the lounge as three and the answer comes out half a system too big.
    hint: 'Lounge, family, media or rumpus rooms. Kitchen and dining count as one.',
    options: Object.freeze([
      { value: '1', label: '1' }, { value: '2', label: '2' }, { value: '3', label: '3' }
    ]), fallback: '1' }),

  Object.freeze({ id: 'ceilings', number: '04', title: 'Ceilings',
    options: Object.freeze([
      { value: 'standard', label: 'Standard 2.4 m' },
      { value: 'high', label: 'High 2.7 m+' },
      { value: 'raked', label: 'Raked or vaulted' }
    ]), fallback: 'standard' }),

  Object.freeze({ id: 'glass', number: '05', title: 'West or north facing glass',
    options: Object.freeze([
      { value: 'little', label: 'Not much' },
      { value: 'some', label: 'Some' },
      { value: 'lots', label: 'Lots of it' }
    ]), fallback: 'some' }),

  Object.freeze({ id: 'insulation', number: '06', title: 'Ceiling insulation',
    options: Object.freeze([
      { value: 'good', label: 'Good' },
      { value: 'average', label: 'Average' },
      { value: 'poor', label: 'Poor or none' },
      { value: 'unsure', label: 'Not sure' }
    ]), fallback: 'unsure' })
]);

/** An answer the question does not offer is the question's own fallback. */
function answerOf(answers, id) {
  const q = QUESTIONS.find(x => x.id === id);
  const given = String((answers || {})[id] ?? '').trim();
  return q.options.some(o => o.value === given) ? given : q.fallback;
}

/** Ceiling height, as a factor, by NAC's own damped volume scaling. */
function ceilingFactor(choice) {
  const heights = { standard: 2400, high: 2700, raked: 3000 };
  const mm = heights[choice] ?? 2400;
  const ratio = mm / SIZING_BASIS.referenceCeilingHeightMm;
  const damped = 1 + (ratio - 1) * SIZING_BASIS.ceilingHeightDamping;
  return round(Math.min(damped, SIZING_BASIS.ceilingHeightFactorMax), 4);
}

/** Glass, as the fraction of floor that is glass and the orientation it faces. */
function glazing(choice) {
  const F = SIZING_BASIS.orientationFactors;
  switch (choice) {
    // Glass that does not face the sun, and not much of it.
    case 'little': return { ratio: 0.08, orientation: F.S, label: 'Not much' };
    // A west wall of glass is the single biggest thing a Queensland house can
    // do to its own cooling load, which is why the question is asked at all.
    case 'lots': return { ratio: 0.22, orientation: F.W, label: 'Lots of it' };
    // The middle answer is the one the 145 rule already assumes.
    default: return { ratio: SIZING_BASIS.assumedGlazingRatio,
                      orientation: F.unknown, label: 'Some' };
  }
}

function insulationFactor(choice) {
  const F = SIZING_BASIS.insulationFactors;
  return ({ good: F.high, average: F.standard, poor: F.none, unsure: F.unknown })[choice]
    ?? F.unknown;
}

/**
 * Watts per square metre for these answers.
 *
 * The all-in 145 is split into the part that is glass and the part that is
 * not, so a glass answer moves only the glass part. Adding a full glazing load
 * ON TOP of an all-in figure would count the windows twice and size every job
 * with a west wall two kilowatts high.
 */
export function wattsPerM2(answers = {}) {
  const g = glazing(answerOf(answers, 'glass'));
  const typical = glazing('some');

  // What the 145 already carries for windows, on NAC's own assumptions.
  const typicalGlazingW = typical.ratio * SIZING_BASIS.glazingWattsPerM2 * typical.orientation;
  const everythingElse = SIZING_BASIS.baseWattsPerM2 - typicalGlazingW;

  const glazingW = g.ratio * SIZING_BASIS.glazingWattsPerM2 * g.orientation;
  const fabric = everythingElse + glazingW;

  return round(fabric
    * ceilingFactor(answerOf(answers, 'ceilings'))
    * insulationFactor(answerOf(answers, 'insulation')), 2);
}

/**
 * The notional rooms these answers describe.
 *
 * Real room records, in the shape outlet-plan.mjs and classify.mjs already
 * read, so the outlets and the zones come from NAC's published rules rather
 * than from a second set written here.
 *
 * @param {'low'|'typical'|'high'} size which end of the assumption to use
 */
export function notionalRooms(answers = {}, size = 'typical') {
  const pick = (k) => TYPICAL_AREAS[k][size];
  const bedrooms = Number(answerOf(answers, 'bedrooms'));
  const living = Number(answerOf(answers, 'living'));
  const rooms = [];

  // The main bedroom is bigger than the others, and on a four-bedroom house
  // that difference is most of a kilowatt.
  if (bedrooms >= 1) rooms.push({ id: 'bed-1', label: 'Main bedroom', areaSqM: pick('masterBedroom') });
  for (let i = 2; i <= bedrooms; i++) {
    rooms.push({ id: 'bed-' + i, label: 'Bedroom ' + i, areaSqM: pick('bedroom') });
  }

  // One open-plan space, then any further living rooms on their own.
  if (living >= 1) {
    rooms.push({ id: 'living-1', label: 'Open plan living', areaSqM: pick('open') });
  }
  for (let i = 2; i <= living; i++) {
    rooms.push({ id: 'living-' + i, label: 'Media room ' + i, areaSqM: pick('extraLiving') });
  }

  // Hallways and entries ARE conditioned on NAC's rule and are counted. The
  // excluded list — bathrooms, ensuites, the laundry, the garage — is never
  // asked about and never added, which is why the questions only name rooms
  // that count.
  rooms.push({ id: 'hall', label: 'Hallway', areaSqM: pick('circulation') });

  return rooms;
}

/**
 * Total conditioned area, with an honest spread.
 *
 * NOT the sum of every room at its low end and every room at its high end.
 * That is arithmetically easy and physically silly: it describes a house where
 * the main bedroom, all three other bedrooms, the living space AND the hallway
 * are simultaneously at the small end, which is not a house anybody lives in.
 * Done that way a three-bedroom home came out 70–109 m², a range so wide the
 * answer stops being worth reading.
 *
 * The spreads are combined in quadrature instead — the square root of the sum
 * of the squares — which is the ordinary way to add independent uncertainties
 * and gives 77–99 m² for the same house. Wide enough to be honest, narrow
 * enough to be useful.
 */
export function areaRange(answers = {}) {
  const typicalRooms = notionalRooms(answers, 'typical');
  const lowRooms = notionalRooms(answers, 'low');
  const highRooms = notionalRooms(answers, 'high');

  const typical = typicalRooms.reduce((t, r) => t + r.areaSqM, 0);
  const variance = typicalRooms.reduce((t, _r, i) => {
    const half = (highRooms[i].areaSqM - lowRooms[i].areaSqM) / 2;
    return t + half * half;
  }, 0);
  const spread = Math.sqrt(variance);

  return {
    low: round(Math.max(0, typical - spread), 1),
    typical: round(typical, 1),
    high: round(typical + spread, 1),
    /** The extremes, kept because the assumption table is readable from them. */
    allSmall: round(lowRooms.reduce((t, r) => t + r.areaSqM, 0), 1),
    allLarge: round(highRooms.reduce((t, r) => t + r.areaSqM, 0), 1)
  };
}

/**
 * The zones, by NAC's own ZONING rule.
 *
 * `openPlanTypes` — kitchen, dining and living — are ONE zone. Circulation
 * "joins what it opens onto but never starts a group", so the hallway folds
 * into it. Everything else is its own zone, which on a house is one per
 * bedroom. None of that is decided here; it is nac-standard.mjs applied.
 */
export function zoneCount(answers = {}) {
  const bedrooms = Number(answerOf(answers, 'bedrooms'));
  const living = Number(answerOf(answers, 'living'));
  // One open-plan zone (with the hallway in it), plus each further living
  // room, plus each bedroom.
  return (living >= 1 ? 1 : 0) + Math.max(0, living - 1) + bedrooms;
}

/**
 * Outlets, from NAC's OUTLET_RULES.
 *
 * The rules split a room once it is over its type's area, so the count moves
 * with the assumption: a 32 m² open-plan living takes two outlets and a 50 m²
 * one takes three. Both ends are reported, because "6 to 8" is the truth and
 * "7" is not.
 */
export function outletRange(answers = {}) {
  const count = (size) => notionalRooms(answers, size)
    .reduce((t, r) => t + outletsForRoom(r).outlets, 0);
  const low = count('low');
  const high = count('high');
  return { low, high, typical: count('typical') };
}

/**
 * What somebody should go and look at before any of this is relied on.
 *
 * Not a disclaimer — a list of the specific things these six answers cannot
 * settle. Every one of them has changed a system size on a real job.
 */
export function siteChecks(answers = {}) {
  const out = [];
  const add = (what, why) => out.push({ what, why });

  if (answerOf(answers, 'storeys') === 'two') {
    add('Two storeys',
      'Upstairs and downstairs rarely run well off one system. We check whether '
      + 'this is one system, one with a split zone, or two.');
  }
  if (answerOf(answers, 'ceilings') === 'raked') {
    add('Raked or vaulted ceilings',
      'There may be nowhere to run ductwork above the ceiling. We measure the '
      + 'roof space before we promise ducted at all.');
  }
  if (answerOf(answers, 'insulation') === 'unsure') {
    add('Ceiling insulation',
      'We look in the roof space. Poor insulation is about a fifth more load '
      + 'than good insulation on the same house.');
  }
  if (answerOf(answers, 'insulation') === 'poor') {
    add('Ceiling insulation',
      'Topping up the insulation first is often cheaper than the extra capacity '
      + 'needed without it. Worth a conversation.');
  }
  if (answerOf(answers, 'glass') === 'lots') {
    add('West and north glass',
      'How much shade it already has — eaves, awnings, trees — changes this '
      + 'more than the glass area does.');
  }
  add('Roof space and access',
    'Where the indoor unit goes, and whether the return air can get back to it.');
  add('Switchboard',
    'Whether the board has a spare way and the supply to run the system.');
  return out;
}

/**
 * ── THE WHOLE ANSWER ────────────────────────────────────────────────────────
 *
 * @param {object} answers the six, by question id
 * @returns an indicative sizing. `isEstimate` is true and stays true.
 */
export function quickSize(answers = {}) {
  const chosen = {};
  for (const q of QUESTIONS) chosen[q.id] = answerOf(answers, q.id);

  const wPerM2 = wattsPerM2(chosen);
  const area = areaRange(chosen);
  const kwAt = (sqm) => round((sqm * wPerM2) / 1000, 2);

  const lowKw = halfDown(kwAt(area.low));
  const highKw = halfUp(kwAt(area.high));
  const typicalKw = round(kwAt(area.typical), 1);

  const zones = zoneCount(chosen);
  const outlets = outletRange(chosen);

  // Over NAC's single-system ceiling this stops offering a number as though
  // one machine would do it. The intake has carried the same rule since it
  // was written: "Over 18kW = flag CUSTOM/DUAL".
  const overSingle = lowKw > SIZING_BASIS.singleSystemMaxKw;

  return {
    schema: 'nac.quick-size.v1',
    /** It is an estimate. Nothing downstream may quietly forget that. */
    isEstimate: true,
    answers: chosen,

    conditionedAreaSqM: area,
    wattsPerM2: wPerM2,
    /** NAC's own rule, for comparison — this moves around it, never away from it. */
    ruleWattsPerM2: SIZING_BASIS.baseWattsPerM2,

    capacityKw: { low: lowKw, high: highKw, typical: typicalKw },
    overSingleSystem: overSingle,
    airflowLs: Math.round(typicalKw * SIZING_BASIS.litresPerSecondPerKw),

    zones,
    outlets,
    /** One return air grille per indoor unit. A second is a site decision. */
    returnAirGrilles: 1,

    siteChecks: siteChecks(chosen),
    assumptions: describeAssumptions(chosen),

    /**
     * Said in the words a customer reads, because the number above is the
     * thing they will remember and this is the thing that makes it honest.
     */
    basis: 'An indicative range from six answers, on NAC’s own '
      + SIZING_BASIS.baseWattsPerM2 + ' W/m² rule and typical Sunshine Coast room '
      + 'sizes. It is not a heat load calculation: your real system is sized '
      + 'from your actual rooms, your roof space and your switchboard, at a '
      + 'free site visit.'
  };
}

/** Every assumption, in the customer's own terms. Nothing hidden in the maths. */
export function describeAssumptions(answers = {}) {
  const chosen = {};
  for (const q of QUESTIONS) chosen[q.id] = answerOf(answers, q.id);
  const bedrooms = Number(chosen.bedrooms);
  const living = Number(chosen.living);
  const A = TYPICAL_AREAS;

  const out = [
    { label: 'Sizing rule',
      value: SIZING_BASIS.baseWattsPerM2 + ' W/m² of conditioned floor area',
      source: 'NAC’s own rule, the one every quote is sized from' },
    { label: 'Main bedroom',
      value: A.masterBedroom.low + '–' + A.masterBedroom.high + ' m²',
      source: 'Typical, not measured' }
  ];
  if (bedrooms > 1) {
    out.push({ label: 'Other bedrooms',
      value: (bedrooms - 1) + ' × ' + A.bedroom.low + '–' + A.bedroom.high + ' m²',
      source: 'Typical, not measured' });
  }
  out.push({ label: 'Open-plan kitchen, dining and living',
    value: A.open.low + '–' + A.open.high + ' m²',
    source: 'Counted as one space, which is NAC’s zoning rule' });
  if (living > 1) {
    out.push({ label: 'Further living rooms',
      value: (living - 1) + ' × ' + A.extraLiving.low + '–' + A.extraLiving.high + ' m²',
      source: 'Typical, not measured' });
  }
  out.push(
    { label: 'Hallway and entry',
      value: A.circulation.low + '–' + A.circulation.high + ' m²',
      source: 'Conditioned on NAC’s rule, so it is counted' },
    { label: 'Not counted',
      value: 'Bathrooms, ensuites, the laundry, the garage and anything outdoors',
      source: 'NAC never air conditions these, so they are never in the area' },
    { label: 'Ceilings',
      value: QUESTIONS.find(q => q.id === 'ceilings').options
        .find(o => o.value === chosen.ceilings).label
        + ' (×' + ceilingFactor(chosen.ceilings) + ')',
      source: 'NAC’s damped volume scaling' },
    { label: 'Ceiling insulation',
      value: QUESTIONS.find(q => q.id === 'insulation').options
        .find(o => o.value === chosen.insulation).label
        + ' (×' + insulationFactor(chosen.insulation) + ')',
      source: 'NAC’s insulation factors' },
    { label: 'West or north glass',
      value: glazing(chosen.glass).label + ' — '
        + Math.round(glazing(chosen.glass).ratio * 100) + '% of the floor as glass',
      source: 'NAC’s glazing and orientation factors' }
  );
  return out;
}

/**
 * The result, in the same labelled text the intake's plan reader produces.
 *
 * `api/intake-submit.js` writes a plain-text pack into the enquiry and the
 * quote notes, and `enquiry.mjs` parses it back into fields. A submission with
 * no floor plan has to land in exactly the same shape, or the board would show
 * two kinds of enquiry and every reader of them would need to know which.
 *
 * It says SIX ANSWERS, NO FLOOR PLAN at the top, because the difference
 * between a figure read off a plan and a figure from six taps is the single
 * most important thing on the record.
 */
export function packFromQuickSize(result) {
  const r = result || quickSize();
  const q = (id) => {
    const Q = QUESTIONS.find(x => x.id === id);
    const opt = Q.options.find(o => o.value === r.answers[id]);
    return opt ? opt.label : r.answers[id];
  };
  const rooms = notionalRooms(r.answers, 'typical')
    .map(x => x.label + ' ' + x.areaSqM).join(', ');

  return [
    'SIX ANSWERS, NO FLOOR PLAN — indicative only, not read off a plan.',
    'SIZE:            ' + r.capacityKw.low + ' to ' + r.capacityKw.high
      + ' kW  (typical ' + r.capacityKw.typical + ' kW)',
    'CONDITIONED_M2: ' + r.conditionedAreaSqM.typical,
    // LOW on purpose. Six answers about a house nobody has been to is the
    // least confident input this application takes.
    'CONFIDENCE:      LOW',
    'ACTION:          SITE VISIT FIRST',
    'FLAGS:           ' + (r.overSingleSystem
      ? 'Over a single system — needs two systems or a custom arrangement'
      : 'Sized from room counts, not measurements'),
    '',
    'ROOMS COUNTED:   ' + rooms,
    'NOT COUNTED:     Bathrooms, ensuites, laundry, garage, outdoor areas',
    '',
    'THEY TOLD US:    ' + QUESTIONS.map(x => x.title + ': ' + q(x.id)).join('  ·  '),
    'ZONES:           ' + r.zones + '   OUTLETS: ' + r.outlets.low + '-' + r.outlets.high
      + '   RETURN AIR: ' + r.returnAirGrilles,
    '',
    'SITE CHECKS:',
    ...r.siteChecks.map(c => '  - ' + c.what + ': ' + c.why)
  ].join('\n');
}

export default {
  SIZING_BASIS, TYPICAL_AREAS, QUESTIONS, OUTLET_RULES, ZONING,
  quickSize, wattsPerM2, areaRange, zoneCount, outletRange, notionalRooms,
  siteChecks, describeAssumptions, packFromQuickSize
};
