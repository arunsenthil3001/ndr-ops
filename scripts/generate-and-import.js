#!/usr/bin/env node
// NDR Ops — Dataset Generator & Importer
// Generates 2,000 NDR records + 6 waves and inserts into Supabase

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://tmakiadgtgfyvmapyjup.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SECRET_KEY;

// ── Helpers ────────────────────────────────────────────────────────────────

function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}

function rnd(min, max) { return Math.random() * (max - min) + min; }
function rndInt(min, max) { return Math.floor(rnd(min, max + 1)); }
function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
function pickN(arr, n) {
  const a = [...arr]; const out = [];
  for (let i = 0; i < n; i++) { const j = rndInt(i, a.length - 1); [a[i], a[j]] = [a[j], a[i]]; out.push(a[i]); }
  return out;
}

function tsAt(dateStr, hour, minute, second = 0) {
  return new Date(`${dateStr}T${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}:${String(second).padStart(2,'0')}+04:00`).toISOString();
}

function addSeconds(ts, secs) {
  return new Date(new Date(ts).getTime() + secs * 1000).toISOString();
}

// ── Config ─────────────────────────────────────────────────────────────────

const TODAY = new Date().toISOString().slice(0, 10);

const HUBS = {
  DSO: { city: 'Dubai', currency: 'AED', language: 'ar', zones: ['Al Barsha','Dubai Silicon Oasis','International City','Discovery Gardens','Jumeirah Village Circle'], zoneCodes: ['BAR','DSO','IC','DG','JVC'], lat: 25.1, lng: 55.4 },
  RUH: { city: 'Riyadh', currency: 'SAR', language: 'ar', zones: ['Al Olaya','Al Malaz','Al Rawdah','Diplomatic Quarter','Al Suwaidi'], zoneCodes: ['OLY','MLZ','RWD','DQ','SUW'], lat: 24.7, lng: 46.7 }
};

const CATEGORIES = ['Electronics','Fashion','Home & Kitchen','Beauty','Sports','Toys','Books','Grocery','Automotive','Health'];

const GEO_GATED_REASONS = ['CUSTOMER_UNAVAILABLE','ACCESS_DENIED','CUSTOMER_UNAVAILABLE_PRAYER_TIME','BUILDING_NO_MALE_ACCESS'];
const OPEN_REASONS = ['WRONG_ADDRESS','CUSTOMER_REFUSED_COD','CUSTOMER_REFUSED_ITEM','PHONE_UNREACHABLE','SHIPMENT_DAMAGED','WEATHER_DELAY','CUSTOMER_REQUESTED_RESCHEDULE','DUPLICATE_ORDER_CANCELLED','ADDRESS_LANDMARK_NOT_FOUND','COD_AMOUNT_DISPUTED','CUSTOMER_WANTS_OPEN_BOX'];
const WHATSAPP_RESPONSES = ['NO_RESPONSE','CONFIRMED_AVAILABLE','ATTEMPT_DISPUTED','REQUESTED_RESCHEDULE','CONFIRMED_RTO'];

// ── Wave definitions ───────────────────────────────────────────────────────

const WAVE_DEFS = [
  { hub: 'DSO', waveNum: 1, dispatch: '08:00', close: '11:00', count: 367 },
  { hub: 'DSO', waveNum: 2, dispatch: '13:00', close: '16:00', count: 398 },
  { hub: 'DSO', waveNum: 3, dispatch: '17:00', close: '20:00', count: 335 },
  { hub: 'RUH', waveNum: 1, dispatch: '08:00', close: '11:00', count: 298 },
  { hub: 'RUH', waveNum: 2, dispatch: '13:00', close: '16:00', count: 312 },
  { hub: 'RUH', waveNum: 3, dispatch: '17:00', close: '20:00', count: 290 },
];

// ── Base NDR builder ───────────────────────────────────────────────────────

function baseNdr(hubId, waveNum, zone, overrides = {}) {
  const hub = HUBS[hubId];
  const zoneIdx = hub.zones.indexOf(zone);
  const zoneCode = hub.zoneCodes[zoneIdx] || zone.slice(0,3).toUpperCase();
  const paymentType = Math.random() < 0.55 ? 'COD' : 'PREPAID';
  const orderValue = parseFloat(rnd(30, 600).toFixed(2));
  const codAmount = paymentType === 'COD' ? orderValue : 0;
  const attemptNum = Math.random() < 0.65 ? 1 : Math.random() < 0.8 ? 2 : 3;
  const riderId = `R${String(rndInt(1,30)).padStart(2,'0')}-${hubId}`;
  const customerId = `C${String(rndInt(1000,9999))}`;
  const lifetimeOrders = rndInt(1, 40);
  const lifetimeSuc = rndInt(0, lifetimeOrders);
  const lifetimeRTO = lifetimeOrders - lifetimeSuc;
  const rtoRate = parseFloat((lifetimeRTO / Math.max(lifetimeOrders, 1)).toFixed(2));
  const codOrders = rndInt(0, Math.ceil(lifetimeOrders * 0.7));
  const codRefusals = rndInt(0, Math.ceil(codOrders * 0.15));
  const codRefusalRate = parseFloat((codRefusals / Math.max(codOrders, 1)).toFixed(2));
  const reasons = [...GEO_GATED_REASONS, ...OPEN_REASONS.filter(r => !(r === 'CUSTOMER_REFUSED_COD' && paymentType !== 'COD'))];
  const reason = pick(reasons);
  const isGeoGated = GEO_GATED_REASONS.includes(reason);
  const dispatch = WAVE_DEFS.find(w => w.hub === hubId && w.waveNum === waveNum);
  const [dh, dm] = dispatch.dispatch.split(':').map(Number);
  const attemptHour = dh + rndInt(0, 2);
  const attemptMin = rndInt(0, 59);
  const waTs = Math.random() < 0.6 ? addSeconds(tsAt(TODAY, attemptHour, attemptMin), rndInt(300, 7200)) : null;
  const waResponse = waTs ? pick(WHATSAPP_RESPONSES) : 'NO_RESPONSE';
  const riderNdrRate30 = parseFloat(rnd(0.08, 0.20).toFixed(2));
  const riderTodayAttempts = rndInt(8, 18);
  const riderTodayNdrs = Math.round(riderTodayAttempts * rnd(0.10, 0.20));
  const zoneRate = parseFloat(rnd(0.10, 0.22).toFixed(2));
  const zoneBaseline = parseFloat(rnd(0.10, 0.18).toFixed(2));

  return {
    id: uuid(),
    hub_id: hubId,
    hub_city: hub.city,
    wave_number: waveNum,
    zone_name: zone,
    postcode: `${zoneCode}-${rndInt(100,499)}`,
    order_id: `ORD-${rndInt(100000,999999)}`,
    order_value: orderValue,
    currency: hub.currency,
    payment_type: paymentType,
    cod_amount: codAmount,
    product_category: pick(CATEGORIES),
    attempt_number: attemptNum,
    attempt_timestamp: tsAt(TODAY, attemptHour, attemptMin),
    delivery_sla: pick(['SAME_DAY','NEXT_DAY','EXPRESS']),
    customer_id: customerId,
    customer_address_raw: `${rndInt(1,200)} ${zone} Street, ${hub.city}`,
    customer_phone_verified: Math.random() > 0.15,
    customer_language: pick(['ar','en','ur','hi']),
    customer_lifetime_order_count: lifetimeOrders,
    customer_lifetime_successful_delivery_count: lifetimeSuc,
    customer_lifetime_rto_count: lifetimeRTO,
    customer_lifetime_rto_rate: rtoRate,
    customer_cod_order_count: codOrders,
    customer_cod_refusal_count: codRefusals,
    customer_cod_refusal_rate: codRefusalRate,
    customer_last_successful_delivery_days_ago: rndInt(0, 180),
    customer_whatsapp_engagement_rate: parseFloat(rnd(0.1, 0.85).toFixed(2)),
    customer_account_age_days: rndInt(30, 1500),
    customer_address_previously_successful: Math.random() > 0.3,
    customer_is_first_time_buyer: lifetimeOrders === 1,
    customer_open_box_request_history: rndInt(0, 2),
    customer_prepaid_order_count: lifetimeOrders - codOrders,
    rider_id: riderId,
    rider_geo_lat: parseFloat((hub.lat + rnd(-0.05, 0.05)).toFixed(6)),
    rider_geo_lng: parseFloat((hub.lng + rnd(-0.05, 0.05)).toFixed(6)),
    geo_validated: isGeoGated ? Math.random() > 0.1 : Math.random() > 0.4,
    dwell_time_seconds: rndInt(60, 600),
    reason_code: reason,
    reason_code_geo_gated: isGeoGated,
    photo_proof_uploaded: Math.random() > 0.3,
    customer_whatsapp_response: waResponse,
    customer_whatsapp_response_timestamp: waTs,
    rider_30day_ndr_rate: riderNdrRate30,
    rider_today_ndr_count: riderTodayNdrs,
    rider_today_total_attempts: riderTodayAttempts,
    zone_today_ndr_rate: zoneRate,
    zone_baseline_ndr_rate_30day: zoneBaseline,
    ...overrides
  };
}

// ── Pattern generators ─────────────────────────────────────────────────────

// P1 — Rider fraud, DSO Wave 1, R07-DSO (23 records)
function genP1() {
  const records = [];
  const baseTime = tsAt(TODAY, 8, 1);
  for (let i = 0; i < 23; i++) {
    const ts = addSeconds(baseTime, i * rndInt(20, 35));
    const isDisputed = i < 7;
    records.push(baseNdr('DSO', 1, 'Dubai Silicon Oasis', {
      rider_id: 'R07-DSO',
      reason_code: 'CUSTOMER_UNAVAILABLE',
      reason_code_geo_gated: true,
      geo_validated: true,
      dwell_time_seconds: rndInt(15, 35),
      attempt_timestamp: ts,
      customer_whatsapp_response: isDisputed ? 'ATTEMPT_DISPUTED' : 'NO_RESPONSE',
      customer_whatsapp_response_timestamp: isDisputed ? addSeconds(ts, rndInt(600, 3600)) : null,
      rider_30day_ndr_rate: 0.12,
      rider_today_ndr_count: i + 1,
      rider_today_total_attempts: i + 1 + rndInt(0, 2),
      zone_today_ndr_rate: parseFloat(((i + 1) / (i + 1 + rndInt(0, 2))).toFixed(2)),
      zone_baseline_ndr_rate_30day: 0.13,
      payment_type: 'COD',
      cod_amount: parseFloat(rnd(80, 350).toFixed(2)),
      order_value: parseFloat(rnd(80, 350).toFixed(2)),
      postcode: 'DSO-201',
    }));
  }
  return records;
}

// P2 — Zone mapping failure, RUH Wave 1, Al Suwaidi (~60 records)
function genP2() {
  const records = [];
  const riders = ['R11-RUH','R14-RUH','R17-RUH','R19-RUH','R22-RUH','R25-RUH'];
  for (let i = 0; i < 60; i++) {
    const rider = pick(riders);
    const isMainReason = Math.random() < 0.78;
    records.push(baseNdr('RUH', 1, 'Al Suwaidi', {
      rider_id: rider,
      reason_code: isMainReason ? 'ADDRESS_LANDMARK_NOT_FOUND' : pick(['WRONG_ADDRESS','PHONE_UNREACHABLE']),
      reason_code_geo_gated: false,
      postcode: `SUW-${rndInt(300, 399)}`,
      customer_address_previously_successful: false,
      zone_today_ndr_rate: 0.41,
      zone_baseline_ndr_rate_30day: 0.14,
      geo_validated: false,
    }));
  }
  return records;
}

// P3 — Prayer time cluster, RUH Wave 2 (34 records) — LEGITIMATE
function genP3() {
  const records = [];
  for (let i = 0; i < 34; i++) {
    const min = rndInt(5, 55);
    records.push(baseNdr('RUH', 2, pick(HUBS.RUH.zones), {
      reason_code: 'CUSTOMER_UNAVAILABLE_PRAYER_TIME',
      reason_code_geo_gated: true,
      geo_validated: true,
      attempt_timestamp: tsAt(TODAY, 12, min),
      customer_whatsapp_response_timestamp: null,
      customer_whatsapp_response: 'NO_RESPONSE',
      dwell_time_seconds: rndInt(120, 240),
    }));
  }
  return records;
}

// P4 — High value COD at risk, DSO Wave 2 (11 records)
function genP4() {
  const records = [];
  for (let i = 0; i < 11; i++) {
    const val = parseFloat(rnd(800, 2400).toFixed(2));
    records.push(baseNdr('DSO', 2, pick(HUBS.DSO.zones), {
      payment_type: 'COD',
      order_value: val,
      cod_amount: val,
      attempt_number: 2,
      reason_code: Math.random() < 0.6 ? 'CUSTOMER_UNAVAILABLE' : 'PHONE_UNREACHABLE',
      customer_whatsapp_response: 'NO_RESPONSE',
      customer_whatsapp_response_timestamp: null,
    }));
  }
  return records;
}

// P5 — Customer elimination, both hubs Wave 1 (27 records)
function genP5() {
  const records = [];

  // Do-not-attempt: 6 × COD refused twice + NO_RESPONSE
  for (let i = 0; i < 6; i++) {
    const val = parseFloat(rnd(100, 500).toFixed(2));
    records.push(baseNdr(pick(['DSO','RUH']), 1, pick(HUBS.DSO.zones), {
      payment_type: 'COD', order_value: val, cod_amount: val,
      customer_cod_refusal_count: 2, customer_cod_refusal_rate: 0.67,
      attempt_number: 2, reason_code: 'CUSTOMER_REFUSED_COD',
      customer_whatsapp_response: 'NO_RESPONSE', customer_whatsapp_response_timestamp: null,
    }));
  }
  // Do-not-attempt: 4 × high RTO rate attempt 2
  for (let i = 0; i < 4; i++) {
    records.push(baseNdr(pick(['DSO','RUH']), 1, pick(HUBS.RUH.zones), {
      customer_lifetime_rto_rate: parseFloat(rnd(0.62, 0.85).toFixed(2)),
      attempt_number: 2, reason_code: 'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response: 'NO_RESPONSE',
    }));
  }
  // Do-not-attempt: 3 × PHONE_UNREACHABLE + address never succeeded
  for (let i = 0; i < 3; i++) {
    records.push(baseNdr(pick(['DSO','RUH']), 1, pick(HUBS.DSO.zones), {
      reason_code: 'PHONE_UNREACHABLE', customer_address_previously_successful: false,
      attempt_number: 2, customer_whatsapp_response: 'NO_RESPONSE',
    }));
  }
  // Do-not-attempt: 3 × open box request attempt 2
  for (let i = 0; i < 3; i++) {
    records.push(baseNdr(pick(['DSO','RUH']), 1, pick(HUBS.DSO.zones), {
      reason_code: 'CUSTOMER_WANTS_OPEN_BOX',
      customer_open_box_request_history: rndInt(2, 4),
      attempt_number: 2, customer_whatsapp_response: 'NO_RESPONSE',
    }));
  }
  // Do-not-attempt: 2 × disputed + zero engagement
  for (let i = 0; i < 2; i++) {
    records.push(baseNdr(pick(['DSO','RUH']), 1, pick(HUBS.RUH.zones), {
      customer_whatsapp_response: 'ATTEMPT_DISPUTED',
      customer_whatsapp_engagement_rate: parseFloat(rnd(0.0, 0.05).toFixed(2)),
      attempt_number: 2, reason_code: 'CUSTOMER_UNAVAILABLE',
    }));
  }
  // Hold-retry: 9 × attempt 1, prayer time / NO_RESPONSE, low RTO rate
  for (let i = 0; i < 9; i++) {
    records.push(baseNdr('RUH', 1, pick(HUBS.RUH.zones), {
      attempt_number: 1,
      reason_code: Math.random() < 0.5 ? 'CUSTOMER_UNAVAILABLE_PRAYER_TIME' : 'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response: 'NO_RESPONSE',
      customer_lifetime_rto_rate: parseFloat(rnd(0.05, 0.25).toFixed(2)),
    }));
  }
  return records;
}

// ── Normal noise filler ────────────────────────────────────────────────────

function genNoise(hubId, waveNum, count) {
  const hub = HUBS[hubId];
  const records = [];
  for (let i = 0; i < count; i++) {
    records.push(baseNdr(hubId, waveNum, pick(hub.zones)));
  }
  return records;
}

// ── Build all records ──────────────────────────────────────────────────────

function buildAllRecords() {
  const p1 = genP1(); // 23 DSO W1
  const p2 = genP2(); // 60 RUH W1
  const p3 = genP3(); // 34 RUH W2
  const p4 = genP4(); // 11 DSO W2
  const p5 = genP5(); // 27 mixed W1

  // Pattern counts per slot:
  // DSO W1: 23(P1) + some(P5) + noise = 367
  // DSO W2: 11(P4) + noise = 398
  // DSO W3: noise = 335
  // RUH W1: 60(P2) + some(P5) + noise = 298
  // RUH W2: 34(P3) + noise = 312
  // RUH W3: noise = 290

  const p5_dso = p5.filter(r => r.hub_id === 'DSO');
  const p5_ruh = p5.filter(r => r.hub_id === 'RUH');

  const dso_w1_noise = genNoise('DSO', 1, 367 - 23 - p5_dso.length);
  const dso_w2_noise = genNoise('DSO', 2, 398 - 11);
  const dso_w3_noise = genNoise('DSO', 3, 335);
  const ruh_w1_noise = genNoise('RUH', 1, 298 - 60 - p5_ruh.length);
  const ruh_w2_noise = genNoise('RUH', 2, 312 - 34);
  const ruh_w3_noise = genNoise('RUH', 3, 290);

  return [
    ...p1, ...p5_dso, ...dso_w1_noise,
    ...p4, ...dso_w2_noise,
    ...dso_w3_noise,
    ...p2, ...p5_ruh, ...ruh_w1_noise,
    ...p3, ...ruh_w2_noise,
    ...ruh_w3_noise,
  ];
}

// ── Wave records ───────────────────────────────────────────────────────────

function buildWaves() {
  return WAVE_DEFS.map(w => {
    const [dh, dm] = w.dispatch.split(':').map(Number);
    const [ch, cm] = w.close.split(':').map(Number);
    return {
      id: uuid(),
      hub_id: w.hub,
      wave_number: w.waveNum,
      wave_date: TODAY,
      dispatch_time: tsAt(TODAY, dh, dm),
      close_time: tsAt(TODAY, ch, cm),
      status: w.waveNum === 1 ? 'CLOSED' : w.waveNum === 2 ? 'ACTIVE' : 'COMPLETE',
      total_orders: w.count + rndInt(50, 150),
      total_ndrs: w.count,
      intelligence_run_at: w.waveNum === 1 ? tsAt(TODAY, 11, 15) : null,
      created_at: new Date().toISOString(),
    };
  });
}

// ── Supabase insert ────────────────────────────────────────────────────────

async function supabaseInsert(table, records, batchSize = 200) {
  let inserted = 0;
  for (let i = 0; i < records.length; i += batchSize) {
    const batch = records.slice(i, i + batchSize);
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
      method: 'POST',
      headers: {
        'apikey': SUPABASE_KEY,
        'Authorization': `Bearer ${SUPABASE_KEY}`,
        'Content-Type': 'application/json',
        'Prefer': 'return=minimal',
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) {
      const err = await res.text();
      throw new Error(`Insert failed on ${table} batch ${i}: ${err}`);
    }
    inserted += batch.length;
    process.stdout.write(`\r  ${table}: ${inserted}/${records.length} rows inserted`);
  }
  console.log(`\r  ${table}: ${inserted} rows ✓                    `);
  return inserted;
}

// ── Main ───────────────────────────────────────────────────────────────────

async function main() {
  console.log('\n═══════════════════════════════════════');
  console.log('  NDR Ops — Dataset Generator');
  console.log('═══════════════════════════════════════\n');

  console.log('Building records...');
  const ndrs = buildAllRecords();
  const waves = buildWaves();

  // Verify counts
  const countBySlot = {};
  ndrs.forEach(r => {
    const k = `${r.hub_id}-W${r.wave_number}`;
    countBySlot[k] = (countBySlot[k] || 0) + 1;
  });
  console.log('\nRecord distribution:');
  Object.entries(countBySlot).sort().forEach(([k,v]) => console.log(`  ${k}: ${v}`));
  console.log(`  TOTAL: ${ndrs.length}\n`);

  // Count pattern records
  const p1Count = ndrs.filter(r => r.rider_id === 'R07-DSO').length;
  const p2Count = ndrs.filter(r => r.zone_name === 'Al Suwaidi' && r.reason_code === 'ADDRESS_LANDMARK_NOT_FOUND').length;
  const p3Count = ndrs.filter(r => r.reason_code === 'CUSTOMER_UNAVAILABLE_PRAYER_TIME').length;
  const p4Count = ndrs.filter(r => r.order_value >= 800 && r.payment_type === 'COD' && r.attempt_number >= 2).length;
  console.log('Seeded patterns:');
  console.log(`  P1 Rider fraud R07-DSO: ${p1Count} records`);
  console.log(`  P2 Al Suwaidi mapping failure: ${p2Count}+ records`);
  console.log(`  P3 Prayer time cluster: ${p3Count} records`);
  console.log(`  P4 High-value COD at risk: ${p4Count} records`);
  console.log(`  P5 Customer elimination: ${ndrs.filter(r => r.customer_cod_refusal_count >= 2 || r.customer_lifetime_rto_rate > 0.6).length} records\n`);

  console.log('Inserting into Supabase...\n');
  await supabaseInsert('ndr_waves', waves);
  await supabaseInsert('ndr_ndrs', ndrs);

  // Fetch wave IDs for display
  const waveRes = await fetch(`${SUPABASE_URL}/rest/v1/ndr_waves?select=id,hub_id,wave_number,status`, {
    headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}` }
  });
  const waveData = await waveRes.json();
  console.log('\nWaves inserted:');
  waveData.sort((a,b) => a.hub_id.localeCompare(b.hub_id) || a.wave_number - b.wave_number)
    .forEach(w => console.log(`  ${w.hub_id} Wave ${w.wave_number} [${w.status}] — id: ${w.id}`));

  // Verify NDR count
  const countRes = await fetch(`${SUPABASE_URL}/rest/v1/ndr_ndrs?select=count`, {
    headers: { 'apikey': SUPABASE_KEY, 'Authorization': `Bearer ${SUPABASE_KEY}`, 'Prefer': 'count=exact', 'Range': '0-0' }
  });
  const total = countRes.headers.get('content-range')?.split('/')[1];
  console.log(`\nTotal NDRs in Supabase: ${total}`);
  console.log('\n✓ Dataset ready.\n');
}

main().catch(err => { console.error('\n✗ Error:', err.message); process.exit(1); });
