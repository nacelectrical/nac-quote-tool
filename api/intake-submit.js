// NAC — Intake form submission handler.
//
// ── WHAT CHANGED, 8 November 2026 ───────────────────────────────────────────
//
// This wrote the customer's phone number, their address and the whole AI
// sizing pack into the free-text `notes` column of a row in nac_quotes — the
// QUOTE table — because when it was written there was nowhere else to put
// them. Nothing could read an enquiry back as a record, so the dashboard's
// enquiry panel said "could not be read".
//
// It now ALSO writes a proper enquiry row. Both writes happen, and the old one
// is unchanged:
//
//   · nac_enquiries  the enquiry as a record, with the links that let it be
//                    followed to its assessment and its quote.
//   · nac_quotes     exactly as before, byte for byte, so admin.html,
//                    sign.html, the designer's intake handoff and every record
//                    NAC already has keep working.
//
// The two share an id, so they are provably the same enquiry.
//
// NEITHER WRITE IS ALLOWED TO LOSE A LEAD. A customer has just filled in a
// form and uploaded their floor plan; if the enquiry table does not exist yet
// the submission must still succeed on the paths that do. Each is reported
// separately and the refusal at the foot of this file fires only when NOTHING
// durable took it.
import { enquiryFromIntake, toRow as enquiryRow }
  from '../designer/engines/enquiry.mjs';
import { quickSize, packFromQuickSize } from '../designer/engines/quick-sizer.mjs';

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const ANTHROPIC = process.env.ANTHROPIC_API_KEY;
  const SUPA_URL = 'https://icnznjhwybryizbdqrgx.supabase.co';
  const SUPA = process.env.SUPABASE_KEY;
  const NOTIFY = process.env.NAC_NOTIFY_WEBHOOK || 'https://services.leadconnectorhq.com/hooks/F9lqSglbu2mMtfJYp22L/webhook-trigger/6ef18034-fff0-47ae-82f6-032a62ee8947';

  if (!ANTHROPIC) return res.status(500).json({ error: 'Anthropic key missing' });

  const b = req.body || {};

  // ── TWO WAYS IN, 29 November 2026 ─────────────────────────────────────
  //
  // A floor plan, which is the better one, OR the six questions from the
  // sizer on the intake page. It used to be the plan or nothing, and
  // "nothing" meant the customer closed the tab and NAC never knew.
  const quick = b.quickSize && typeof b.quickSize === 'object' ? b.quickSize : null;
  if (!b.client || (!b.planBase64 && !quick)) {
    return res.status(400).json({
      error: 'name, and either a floor plan or the six questions, are required'
    });
  }

  const MODELS = {
    Daikin: [
      { kw: 6.0, m: 'FDYAN60AV1 / RZA60C2V1' }, { kw: 7.1, m: 'FDYAN71AV1 / RZA71C2V1' },
      { kw: 8.5, m: 'FDYAN85AV1 / RZA85C2V1' }, { kw: 10.0, m: 'FDYAN100AV1 / RZA100C2V1' },
      { kw: 12.5, m: 'FDYAN125AV1 / RZA125C2V1' }, { kw: 14.0, m: 'FDYAN140AV1 / RZA140C2V1' },
      { kw: 15.5, m: 'FDYAN160AV1 / RZA160C2V1' }, { kw: 16.0, m: 'FDYA160AV19 / RZAS160C2V1' },
      { kw: 18.0, m: 'FDYA180AV1 / outdoor TBC' }
    ],
    Fujitsu: [
      { kw: 7.1, m: 'ARTH24KHTA' }, { kw: 8.5, m: 'ARTH30KHTA' },
      { kw: 10.0, m: 'ARTH36KHTA' }, { kw: 12.5, m: 'ARTH45KHTA' },
      { kw: 14.0, m: 'ARTH54KHTA' }, { kw: 15.5, m: 'ARTH60KHTA' }
    ],
    Midea: [
      { kw: 7.1, m: 'DUCMI70IB / UCMI70OB' }, { kw: 10.0, m: 'DUCMI105IHB / UCMI105OB' },
      { kw: 10.5, m: 'DUCMI90IB / UCMI90OB' }, { kw: 12.0, m: 'DUCMI125IHB / UCMI125OB' },
      { kw: 14.0, m: 'DUCMI140IHB / UCMI140OB' }, { kw: 17.0, m: 'DUCMI170IHB / UCMI170OB' }
    ]
  };

  function nearestModel(list, target) {
    return list.reduce(function (best, cur) {
      return Math.abs(cur.kw - target) < Math.abs(best.kw - target) ? cur : best;
    });
  }

  const isPdf = (b.mediaType || '').includes('pdf');
  const planBlock = {
    type: isPdf ? 'document' : 'image',
    source: { type: 'base64', media_type: b.mediaType || 'image/jpeg', data: b.planBase64 }
  };

  const prompt = `You are NAC Electrical Air & Refrigeration's INTERNAL design assistant. You never speak to customers. Produce SHORT DRAFT NOTES for the NAC team to review and quote from. It is a proposal, not a decision.

HARD SIZING RULE: 145 W/m2 on CONDITIONED floor area only.
CONDITIONED (count these): bedrooms, living, dining, family, kitchen, study, media/theatre, and hallways/entry.
EXCLUDED — NEVER count these, even if labelled and dimensioned: garage, DOUBLE GARAGE, carport, laundry, L'DRY, bathrooms, BATH, ensuite, WC, toilet, walk-in-robes, WIR, robes, linen, pantry, P'TRY, alfresco, patio, verandah, porch, deck, outdoor areas.
CRITICAL: The GARAGE and ALFRESCO are the most common errors — they are large and labelled but are NEVER conditioned. Never count them. Ignore any "INT", "TOTAL", or total-area number printed on the plan (it includes excluded rooms). Build the total ONLY from the conditioned rooms you list.
NO modifiers. Add conditioned rooms = ONE total. Total x 145 = ONE kW figure. Over 18kW = flag CUSTOM/DUAL.

CALCULATION: List the CONDITIONED rooms with their m2. Add them to ONE total conditioned area. DO NOT calculate kW yourself — just report the total area. DO NOT reconcile against any total-area label on the plan; use ONLY the sum of the rooms you listed. If a conditioned room isn't dimensioned, make one quick assumption. If the plan is unreadable, say so and set confidence LOW.

Customer / job info:
- Name: ${b.client}
- Address: ${b.address || '-'}
- Property type: ${b.houseType || '-'}
- Existing AC: ${b.existingAC || '-'}
- Preferred brand: ${b.brand || 'no preference'}
- Notes: ${b.comments || '-'}

KEEP IT SHORT. These are quick notes anyone on the team can read and quote from — NOT a long report. No price. Plain text, no markdown, no asterisks, no tables.

Output EXACTLY this and nothing else:

CONDITIONED_M2: [total conditioned area, number only, e.g. 108]
CONFIDENCE:      [HIGH / MEDIUM / LOW]
ACTION:          [READY TO QUOTE / NEEDS REVIEW / SITE VISIT FIRST]
FLAGS:           [one short line, or "None"]

ROOMS COUNTED:   [list conditioned rooms with m2, comma-separated on one line]
NOT COUNTED:     [excluded rooms, comma-separated on one line]

NOTES:           [2-4 short bullet lines max — anything the quoter needs to know]`;

  let pack = '';
  let source = b.planBase64 ? 'floor_plan' : 'six_questions';
  let quickResult = null;

  // ── NO PLAN: NO AI CALL AT ALL ────────────────────────────────────────
  //
  // The six answers are arithmetic, not interpretation. Sending them to a
  // model would be slower, cost money and — the part that matters — put a
  // generated number where a deterministic one belongs. The same engine the
  // public page ran is run again here, server-side, so the record is built
  // from NAC's rules and not from whatever the browser posted.
  if (!b.planBase64) {
    quickResult = quickSize(quick.answers || quick);
    pack = packFromQuickSize(quickResult);
  }

  if (b.planBase64) {
  try {
    const aiRes = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': ANTHROPIC, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6',
        max_tokens: 1200,
        messages: [{ role: 'user', content: [planBlock, { type: 'text', text: prompt }] }]
      })
    });
    const data = await aiRes.json();
    if (data.error) return res.status(502).json({ error: data.error.message });
    pack = (data.content || []).filter(function (x) { return x.type === 'text'; }).map(function (x) { return x.text; }).join('\n').trim();
  } catch (e) {
    return res.status(500).json({ error: 'Design generation failed: ' + e.message });
  }
  }

  const qid = 'NAC-' + String(b.client).replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 10) + '-' + Date.now();

  var m2Match = pack.match(/CONDITIONED_M2:\s*([0-9]+(?:\.[0-9]+)?)/i);
  var area = m2Match ? parseFloat(m2Match[1]) : null;
  var kw = area ? Math.round(area * 145 / 100) / 10 : null;
  var prefillOptions = [];

  if (quickResult) {
    // The sizer has already applied the ceiling, insulation and glass
    // factors, so re-deriving kW from area × 145 here would throw all three
    // away and quietly disagree with the figure the customer was just shown.
    kw = quickResult.capacityKw.typical;
    area = quickResult.conditionedAreaSqM.typical;
  } else if (area) {
    pack = 'SIZE:            ' + kw + ' kW  (conditioned area ' + area + ' m2 x 145)\n' + pack;
  }

  if (kw) {
    var d = nearestModel(MODELS.Daikin, kw);
    var f = nearestModel(MODELS.Fujitsu, kw);
    var mi = nearestModel(MODELS.Midea, kw);
    prefillOptions = [
      { brand: 'Daikin', model: d.m, kw: d.kw },
      { brand: 'Fujitsu', model: f.m, kw: f.kw },
      { brand: 'Midea', model: mi.m, kw: mi.kw }
    ];
  }

  var confMatch = pack.match(/CONFIDENCE:\s*([A-Za-z]+)/);
  var actMatch = pack.match(/ACTION:\s*([A-Za-z \/]+)/);
  var flagMatch = pack.match(/FLAGS:\s*(.+)/);
  var conf = confMatch ? confMatch[1].trim() : '-';
  var act = actMatch ? actMatch[1].trim() : '-';
  var flag = flagMatch ? flagMatch[1].trim() : 'None';

  let saved = false, notified = false, saveError = null, notifyError = null;
  let enquiryStored = false, enquiryError = null;

  // ── THE ENQUIRY, AS A RECORD ──────────────────────────────────────────
  //
  // Built before either write so the same object is the source of both the id
  // and the fields. /api/upload labels the floor plan `plan` and the site
  // pictures `photo`, which is how the plan is picked out of the list.
  const photoUrls = Array.isArray(b.photoUrls) ? b.photoUrls : [];
  const planUrl = photoUrls.find(function (u) {
    var decoded = u;
    try { decoded = decodeURIComponent(u); } catch (e) { /* use the raw form */ }
    return /\/plan-/.test(decoded);
  }) || null;

  const enquiry = enquiryFromIntake(b, {
    id: qid, pack: pack, planUrl: planUrl,
    photoUrls: photoUrls.filter(function (u) { return u !== planUrl; })
  });
  // The assessment keeps HOW it was arrived at, and the answers themselves.
  // The pack text says it too, in words, but a field is what the board reads.
  if (enquiry.assessment) {
    enquiry.assessment.sizedFrom = source;
    if (quickResult) {
      enquiry.assessment.answers = quickResult.answers;
      enquiry.assessment.capacityKw = quickResult.capacityKw;
      enquiry.assessment.zones = quickResult.zones;
      enquiry.assessment.outlets = quickResult.outlets;
    }
  }

  try {
    const notifyRes = await fetch(NOTIFY, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customer_name: b.client || '',
        customer_phone: b.phone || '',
        customer_email: b.email || '',
        customer_address: b.address || '',
        property_type: b.houseType || '',
        existing_ac: b.existingAC || '',
        size_kw: kw ? String(kw) : '',
        conditioned_m2: area ? String(area) : '',
        // Which path produced the figure above. A size read off a plan and a
        // size from six taps are not the same claim, and whoever picks this
        // lead up has to be able to tell them apart at a glance.
        sized_from: source,
        size_range_kw: quickResult
          ? (quickResult.capacityKw.low + '-' + quickResult.capacityKw.high) : '',
        confidence: conf,
        action: act,
        flag: flag,
        unit_daikin: prefillOptions.length ? prefillOptions[0].model : '',
        unit_fujitsu: prefillOptions.length ? prefillOptions[1].model : '',
        unit_midea: prefillOptions.length ? prefillOptions[2].model : '',
        draft_ref: qid,
        admin_link: 'https://nac-quote-tool.vercel.app/admin.html?draft=' + qid,
        // Opens NAC AI HVAC Designer on this job with the customer's details
        // and their uploaded floor plan already loaded.
        designer_link: 'https://nac-quote-tool.vercel.app/quote-builder.html?intake=' + qid,
        photos: (b.photoUrls && b.photoUrls.length) ? b.photoUrls.join(' | ') : 'none'
      })
    });
    notified = notifyRes.ok;
    if (!notified) notifyError = 'notification webhook returned ' + notifyRes.status;
  } catch (e) { notifyError = 'notification webhook failed: ' + e.message; }

  try {
    if (!SUPA) {
      enquiryError = 'SUPABASE_KEY is not configured on the server';
    } else {
      const enqRes = await fetch(SUPA_URL + '/rest/v1/nac_enquiries', {
        method: 'POST',
        headers: { 'apikey': SUPA, 'Authorization': 'Bearer ' + SUPA,
                   'Content-Type': 'application/json',
                   'Prefer': 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify([enquiryRow(enquiry)])
      });
      enquiryStored = enqRes.ok;
      if (!enquiryStored) {
        // A 404 here is the table not existing yet, which is a deployment step
        // and NOT a fault in the submission. Named as such so a log reader can
        // tell the two apart.
        enquiryError = enqRes.status === 404
          ? 'nac_enquiries does not exist yet — apply designer/enquiries-handovers-schema.sql'
          : 'enquiry write returned ' + enqRes.status + ' ' +
            (await enqRes.text().catch(() => '')).slice(0, 200);
      }
    }
  } catch (e) { enquiryError = 'enquiry write failed: ' + e.message; }

  try {
    if (!SUPA) {
      saveError = 'SUPABASE_KEY is not configured on the server';
    } else {
      const saveRes = await fetch(SUPA_URL + '/rest/v1/nac_quotes', {
        method: 'POST',
        headers: { 'apikey': SUPA, 'Authorization': 'Bearer ' + SUPA, 'Content-Type': 'application/json', 'Prefer': 'return=minimal' },
        body: JSON.stringify({
          id: qid,
          client: b.client,
          job_desc: 'Ducted AC Supply & Install',
          line_items: JSON.stringify(prefillOptions.length ? prefillOptions.map(function(o){ return { name: o.brand + ' ' + o.model + ' ' + o.kw + 'kW', desc: o.kw + 'kW ducted reverse cycle system', price: 0, link: '', _brand: o.brand, _model: o.model, _kw: o.kw }; }) : [{ name: 'Draft — see notes', desc: 'Auto-generated from intake. Confirm size & set price.', price: 0, link: '' }]),
          notes: 'INTAKE DRAFT | ' + (b.phone || '') + ' | ' + (b.address || '') + '\n\n' + pack + '\n\nPHOTOS:\n' + ((b.photoUrls && b.photoUrls.length) ? b.photoUrls.join('\n') : 'none'),
          accepted: false
        })
      });
      saved = saveRes.ok;
      if (!saved) {
        // fetch resolves on a 4xx/5xx, so the status has to be read explicitly
        // or a rejected write looks exactly like a successful one.
        saveError = 'database returned ' + saveRes.status + ' ' +
                    (await saveRes.text().catch(() => '')).slice(0, 200);
      }
    }
  } catch (e) { saveError = 'database write failed: ' + e.message; }

  // The customer has just filled in a form and uploaded their floor plan. If
  // NEITHER durable path took it, telling them "thanks, we'll be in touch" is a
  // lie — nobody at NAC will ever see this lead. Say so, so they can ring.
  if (!saved && !notified && !enquiryStored) {
    console.error('[intake-submit] nothing recorded for', qid, '|', saveError, '|',
                  notifyError, '|', enquiryError);
    return res.status(502).json({
      error: 'We could not record your details. Please call NAC on 0427 101 685 — ' +
             'nothing has been lost on your end, but we have not received it.',
      quoteId: qid, enquiryId: qid, saved: false, notified: false, enquiryStored: false,
      detail: [saveError, notifyError, enquiryError].filter(Boolean).join(' / ')
    });
  }

  // One path succeeded. Report exactly which, so a half-failure is visible in
  // the logs and to the caller rather than reading as a clean success.
  if (!saved || !notified || !enquiryStored) {
    console.warn('[intake-submit]', qid, 'saved=' + saved, 'notified=' + notified,
                 'enquiry=' + enquiryStored, '|', saveError || '', notifyError || '',
                 enquiryError || '');
  }
  return res.status(200).json({ ok: true, quoteId: qid,
                                /** The same id. One enquiry, two rows, both findable. */
                                enquiryId: qid,
                                saved: saved, notified: notified,
                                enquiryStored: enquiryStored,
                                warning: saved && notified && enquiryStored
                                  ? null : (saveError || notifyError || enquiryError) });
}
