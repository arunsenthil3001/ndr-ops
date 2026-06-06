#!/usr/bin/env node
// NDR Ops v2 — Dataset Generator
// 5,500 records with 33 seeded patterns

const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://tmakiadgtgfyvmapyjup.supabase.co';
const SUPA_KEY = process.env.SUPABASE_SECRET_KEY;

// ── Helpers ────────────────────────────────────────────────────────────────
function uuid() {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
    const r = Math.random() * 16 | 0;
    return (c === 'x' ? r : (r & 0x3 | 0x8)).toString(16);
  });
}
const rnd    = (a, b) => Math.random() * (b - a) + a;
const rndInt = (a, b) => Math.floor(rnd(a, b + 1));
const pick   = arr => arr[Math.floor(Math.random() * arr.length)];

function ts(dateStr, h, m, s = 0) {
  return new Date(`${dateStr}T${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}+04:00`).toISOString();
}
function addSec(t, s) { return new Date(new Date(t).getTime() + s * 1000).toISOString(); }

const TODAY = new Date().toISOString().slice(0,10);
const YESTERDAY = new Date(Date.now() - 86400000).toISOString().slice(0,10);

const HUBS = {
  DSO: { city:'Dubai South',    currency:'AED', lat:25.05, lng:55.18,
         zones:['Al Barsha','Dubai Silicon Oasis','International City','Discovery Gardens','Jumeirah Village Circle'],
         codes:['BAR','DSO','IC','DG','JVC'] },
  RUH: { city:'Riyadh Central', currency:'SAR', lat:24.69, lng:46.72,
         zones:['Al Olaya','Al Malaz','Al Rawdah','Diplomatic Quarter','Al Suwaidi'],
         codes:['OLY','MLZ','RWD','DQ','SUW'] },
};

const FIRST_NAMES = ['Ahmed','Mohammed','Fatima','Sara','Omar','Khalid','Nour','Tariq','Layla','Hassan',
  'Aisha','Ibrahim','Mariam','Yousef','Reem','Ali','Hana','Sami','Dana','Faris'];
const LAST_NAMES = ['Al-Mansouri','Al-Rashidi','Al-Farsi','Al-Zahra','Mohammed','Hassan','Al-Maliki',
  'Al-Harbi','Al-Ghamdi','Al-Shehri','Al-Otaibi','Al-Zahrani','Al-Asmari','Ibrahim','Abdullah'];

const CATEGORIES = ['Electronics','Fashion','Home & Kitchen','Beauty','Sports','Toys','Books','Grocery','Automotive','Health'];

const GEO_GATED  = ['CUSTOMER_UNAVAILABLE','ACCESS_DENIED','CUSTOMER_UNAVAILABLE_PRAYER_TIME','BUILDING_NO_MALE_ACCESS'];
const OPEN_CODES = ['WRONG_ADDRESS','CUSTOMER_REFUSED_COD','CUSTOMER_REFUSED_ITEM','PHONE_UNREACHABLE',
  'SHIPMENT_DAMAGED','WEATHER_DELAY','CUSTOMER_REQUESTED_RESCHEDULE','DUPLICATE_ORDER_CANCELLED',
  'ADDRESS_LANDMARK_NOT_FOUND','COD_AMOUNT_DISPUTED','CUSTOMER_WANTS_OPEN_BOX'];
const WA_RESP    = ['NO_RESPONSE','ATTEMPT_CONFIRMED','ATTEMPT_DISPUTED','REQUESTED_RESCHEDULE'];

// ── Wave seed records ──────────────────────────────────────────────────────
const WAVE_DEFS = [
  // TODAY
  { hub:'DSO', waveNum:1, date:TODAY, dispatch:'08:00', close:'11:00', count:950,  riders:18, status:'CLOSED' },
  { hub:'DSO', waveNum:2, date:TODAY, dispatch:'13:00', close:'16:00', count:1050, riders:20, status:'ACTIVE' },
  { hub:'DSO', waveNum:3, date:TODAY, dispatch:'17:00', close:'20:00', count:800,  riders:16, status:'PENDING' },
  { hub:'RUH', waveNum:1, date:TODAY, dispatch:'08:00', close:'11:00', count:780,  riders:14, status:'CLOSED' },
  { hub:'RUH', waveNum:2, date:TODAY, dispatch:'13:00', close:'16:00', count:820,  riders:16, status:'ACTIVE' },
  { hub:'RUH', waveNum:3, date:TODAY, dispatch:'17:00', close:'20:00', count:600,  riders:12, status:'PENDING' },
  // YESTERDAY
  { hub:'DSO', waveNum:1, date:YESTERDAY, dispatch:'08:00', close:'11:00', count:94,  riders:18, status:'COMPLETE' },
  { hub:'DSO', waveNum:2, date:YESTERDAY, dispatch:'13:00', close:'16:00', count:94,  riders:20, status:'COMPLETE' },
  { hub:'DSO', waveNum:3, date:YESTERDAY, dispatch:'17:00', close:'20:00', count:92,  riders:16, status:'COMPLETE' },
  { hub:'RUH', waveNum:1, date:YESTERDAY, dispatch:'08:00', close:'11:00', count:74,  riders:14, status:'COMPLETE' },
  { hub:'RUH', waveNum:2, date:YESTERDAY, dispatch:'13:00', close:'16:00', count:74,  riders:16, status:'COMPLETE' },
  { hub:'RUH', waveNum:3, date:YESTERDAY, dispatch:'17:00', close:'20:00', count:72,  riders:12, status:'COMPLETE' },
];

function buildWaves() {
  return WAVE_DEFS.map(w => {
    const [dh,dm] = w.dispatch.split(':').map(Number);
    const [ch,cm] = w.close.split(':').map(Number);
    const ndrCount = w.count;
    return {
      id: uuid(), hub_id:w.hub, wave_number:w.waveNum, wave_date:w.date,
      dispatch_time: ts(w.date,dh,dm), close_time: ts(w.date,ch,cm),
      status: w.status,
      total_orders: w.count + rndInt(80,200),
      total_ndrs: ndrCount,
      intelligence_run_at: w.status === 'CLOSED' || w.status === 'COMPLETE' ? ts(w.date,dh+3,15) : null,
      created_at: new Date().toISOString(),
    };
  });
}

// ── Base NDR ───────────────────────────────────────────────────────────────
function baseNdr(hubId, waveNum, date, zone, overrides={}) {
  const hub = HUBS[hubId];
  const zi  = hub.zones.indexOf(zone);
  const zc  = hub.codes[zi] || zone.slice(0,3).toUpperCase();
  const pay = Math.random() < 0.55 ? 'COD' : 'PREPAID';
  const val = parseFloat(rnd(30,600).toFixed(2));
  const att = Math.random()<0.65 ? 1 : Math.random()<0.8 ? 2 : 3;
  const rider = `R${String(rndInt(1,20)).padStart(2,'0')}-${hubId}`;
  const cId   = `C${String(rndInt(10000,99999))}`;
  const fn    = pick(FIRST_NAMES), ln = pick(LAST_NAMES);
  const lo    = rndInt(1,40);
  const ls    = rndInt(0,lo);
  const lrto  = lo - ls;
  const rtoR  = parseFloat((lrto/Math.max(lo,1)).toFixed(2));
  const codO  = rndInt(0,Math.ceil(lo*0.7));
  const codRef= rndInt(0,Math.ceil(codO*0.15));
  const codRR = parseFloat((codRef/Math.max(codO,1)).toFixed(2));
  const wdef  = WAVE_DEFS.find(w=>w.hub===hubId&&w.waveNum===waveNum&&w.date===date);
  const [dh]  = wdef.dispatch.split(':').map(Number);
  const ahr   = dh + rndInt(0,2), amn = rndInt(0,59);
  const waTs  = Math.random()<0.4 ? addSec(ts(date,ahr,amn),rndInt(300,7200)) : null;
  const waR   = waTs ? pick(WA_RESP) : 'NO_RESPONSE';
  const reasons = [...GEO_GATED, ...OPEN_CODES.filter(r=>!(r==='CUSTOMER_REFUSED_COD'&&pay!=='COD'))];
  const reason  = pick(reasons);
  const isGeo   = GEO_GATED.includes(reason);
  const r30     = parseFloat(rnd(0.08,0.20).toFixed(2));
  const rTA     = rndInt(8,18);
  const rTN     = Math.round(rTA*rnd(0.10,0.20));
  const zR      = parseFloat(rnd(0.10,0.22).toFixed(2));
  const zB      = parseFloat(rnd(0.10,0.18).toFixed(2));

  return {
    id:uuid(), hub_id:hubId, hub_city:hub.city, wave_number:waveNum,
    zone_name:zone, postcode:`${zc}-${rndInt(100,499)}`,
    order_id:`ORD-${hubId}-${rndInt(100000,999999)}`,
    order_value:val, currency:hub.currency, payment_type:pay,
    cod_amount: pay==='COD'?val:0, product_category:pick(CATEGORIES),
    attempt_number:att, attempt_timestamp:ts(date,ahr,amn),
    delivery_sla:pick(['SAME_DAY','NEXT_DAY','EXPRESS']),
    customer_id:cId,
    customer_address_raw:`${rndInt(1,200)} ${zone} Street, ${hub.city}`,
    customer_phone_verified: Math.random()>0.15,
    customer_language:pick(['ar','en','ur','hi']),
    customer_lifetime_order_count:lo,
    customer_lifetime_successful_delivery_count:ls,
    customer_lifetime_rto_count:lrto,
    customer_lifetime_rto_rate:rtoR,
    customer_cod_order_count:codO,
    customer_cod_refusal_count:codRef,
    customer_cod_refusal_rate:codRR,
    customer_last_successful_delivery_days_ago:rndInt(0,180),
    customer_whatsapp_engagement_rate:parseFloat(rnd(0.1,0.85).toFixed(2)),
    customer_account_age_days:rndInt(30,1500),
    customer_address_previously_successful: Math.random()>0.3,
    customer_is_first_time_buyer: lo===1,
    customer_open_box_request_history:rndInt(0,2),
    customer_prepaid_order_count:lo-codO,
    rider_id:rider,
    rider_geo_lat: parseFloat((hub.lat+rnd(-0.04,0.04)).toFixed(6)),
    rider_geo_lng: parseFloat((hub.lng+rnd(-0.04,0.04)).toFixed(6)),
    geo_validated: isGeo?Math.random()>0.1:Math.random()>0.4,
    dwell_time_seconds:rndInt(60,600),
    reason_code:reason, reason_code_geo_gated:isGeo,
    photo_proof_uploaded:Math.random()>0.3,
    customer_whatsapp_response:waR,
    customer_whatsapp_response_timestamp:waTs,
    rider_30day_ndr_rate:r30,
    rider_today_ndr_count:rTN,
    rider_today_total_attempts:rTA,
    zone_today_ndr_rate:zR,
    zone_baseline_ndr_rate_30day:zB,
    created_at:new Date().toISOString(),
    ...overrides
  };
}

// ── Pattern generators ─────────────────────────────────────────────────────

// P1 — R07-DSO fake attempt cluster (23)
function genP1(waveIds) {
  const out=[];
  for(let i=0;i<23;i++){
    const t=addSec(ts(TODAY,8,1),i*rndInt(18,28));
    out.push(baseNdr('DSO',1,TODAY,'Dubai Silicon Oasis',{
      rider_id:'R07-DSO', reason_code:'CUSTOMER_UNAVAILABLE', reason_code_geo_gated:true,
      geo_validated:true, dwell_time_seconds:rndInt(15,35), attempt_timestamp:t,
      customer_whatsapp_response: i<7?'ATTEMPT_DISPUTED':'NO_RESPONSE',
      customer_whatsapp_response_timestamp: i<7?addSec(t,rndInt(600,3600)):null,
      rider_30day_ndr_rate:0.12, rider_today_ndr_count:i+1,
      rider_today_total_attempts:i+1+rndInt(0,2),
      zone_today_ndr_rate:parseFloat(((i+1)/(i+1+rndInt(0,2))).toFixed(2)),
      zone_baseline_ndr_rate_30day:0.13,
      payment_type:'COD', order_value:parseFloat(rnd(80,350).toFixed(2)),
      postcode:'DSO-201',
    }));
  }
  return out;
}

// P2 — R07-DSO pending (15) — not yet attempted
function genP2() {
  const out=[];
  for(let i=0;i<15;i++){
    out.push(baseNdr('DSO',1,TODAY,pick(['Al Barsha','Dubai Silicon Oasis','JVC']),{
      rider_id:'R07-DSO', attempt_number:0,
      reason_code:null, reason_code_geo_gated:false,
      attempt_timestamp:null, geo_validated:false,
      customer_whatsapp_response:'NO_RESPONSE',
      dwell_time_seconds:0, rider_30day_ndr_rate:0.12,
      rider_today_ndr_count:23, rider_today_total_attempts:38,
    }));
  }
  return out;
}

// P3 — Same-route reattempt eligible (12)
function genP3() {
  const out=[];
  for(let i=0;i<12;i++){
    out.push(baseNdr('DSO',1,TODAY,'Al Barsha',{
      reason_code:'CUSTOMER_UNAVAILABLE', attempt_number:1,
      customer_whatsapp_response:'ATTEMPT_CONFIRMED',
      customer_whatsapp_response_timestamp: addSec(ts(TODAY,9,rndInt(0,59)),rndInt(300,900)),
      geo_validated:true, dwell_time_seconds:rndInt(120,300),
      rider_30day_ndr_rate:parseFloat(rnd(0.09,0.15).toFixed(2)),
    }));
  }
  return out;
}

// P4 — High-value COD validation call (18)
function genP4() {
  const out=[];
  for(let i=0;i<18;i++){
    const val=parseFloat(rnd(800,2400).toFixed(2));
    out.push(baseNdr('DSO',1,TODAY,pick(['Dubai Silicon Oasis','Al Barsha']),{
      payment_type:'COD', order_value:val, cod_amount:val,
      attempt_number:1, reason_code:'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response:'NO_RESPONSE',
      customer_address_previously_successful:true,
      customer_lifetime_order_count:rndInt(5,20),
      geo_validated:true, dwell_time_seconds:rndInt(120,300),
      rider_id:`R${String(rndInt(1,20)).padStart(2,'0')}-DSO`,
      zone_today_ndr_rate:0.13, zone_baseline_ndr_rate_30day:0.12,
    }));
  }
  return out;
}

// P5 — Genuine unavailable WA confirmed (34)
function genP5() {
  const out=[];
  for(let i=0;i<34;i++){
    out.push(baseNdr('DSO',1,TODAY,pick(HUBS.DSO.zones),{
      reason_code:'CUSTOMER_UNAVAILABLE', attempt_number:1,
      customer_whatsapp_response:'ATTEMPT_CONFIRMED',
      customer_whatsapp_response_timestamp: addSec(ts(TODAY,9,rndInt(0,59)),rndInt(300,1800)),
      geo_validated:true, dwell_time_seconds:rndInt(90,240),
    }));
  }
  return out;
}

// P6 — COD chronic refuser (14)
function genP6() {
  const out=[];
  for(let i=0;i<14;i++){
    out.push(baseNdr('DSO',1,TODAY,pick(HUBS.DSO.zones),{
      payment_type:'COD', reason_code:'CUSTOMER_REFUSED_COD',
      customer_cod_refusal_count:rndInt(3,6),
      customer_cod_refusal_rate:parseFloat(rnd(0.6,0.9).toFixed(2)),
      attempt_number:2, customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// P7 — Damaged item (8)
function genP7() {
  const out=[];
  for(let i=0;i<8;i++){
    out.push(baseNdr('DSO',1,TODAY,pick(HUBS.DSO.zones),{
      reason_code:'SHIPMENT_DAMAGED', photo_proof_uploaded:true,
      customer_whatsapp_response:'NO_RESPONSE', geo_validated:true,
    }));
  }
  return out;
}

// P8 — Suspicious order (6)
function genP8() {
  const out=[];
  for(let i=0;i<6;i++){
    const val=parseFloat(rnd(600,1800).toFixed(2));
    out.push(baseNdr('DSO',1,TODAY,pick(HUBS.DSO.zones),{
      reason_code:'PHONE_UNREACHABLE', customer_phone_verified:false,
      customer_address_previously_successful:false,
      customer_is_first_time_buyer:true, payment_type:'COD',
      order_value:val, cod_amount:val, customer_lifetime_order_count:1,
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// P9 — Building no male access (11)
function genP9() {
  const out=[];
  for(let i=0;i<11;i++){
    out.push(baseNdr('DSO',1,TODAY,pick(['International City','Discovery Gardens']),{
      reason_code:'BUILDING_NO_MALE_ACCESS', geo_validated:true,
      dwell_time_seconds:rndInt(60,180),
    }));
  }
  return out;
}

// P10 — Al Barsha new development (28)
function genP10() {
  const out=[];
  const riders=['R02-DSO','R05-DSO','R09-DSO','R13-DSO','R17-DSO','R20-DSO'];
  for(let i=0;i<28;i++){
    out.push(baseNdr('DSO',2,TODAY,'Al Barsha',{
      postcode:'BAR-341', rider_id:pick(riders),
      reason_code: Math.random()<0.89?'ADDRESS_LANDMARK_NOT_FOUND':'WRONG_ADDRESS',
      customer_address_previously_successful:false,
      zone_today_ndr_rate:0.38, zone_baseline_ndr_rate_30day:0.14,
      geo_validated:false, dwell_time_seconds:rndInt(180,420),
    }));
  }
  return out;
}

// P11 — High-value COD window closing (11)
function genP11() {
  const out=[];
  for(let i=0;i<11;i++){
    const val=parseFloat(rnd(500,2000).toFixed(2));
    out.push(baseNdr('DSO',2,TODAY,pick(HUBS.DSO.zones),{
      payment_type:'COD', order_value:val, cod_amount:val,
      attempt_number:2, reason_code:Math.random()<0.6?'CUSTOMER_UNAVAILABLE':'PHONE_UNREACHABLE',
      customer_whatsapp_response:'NO_RESPONSE',
      attempt_timestamp:ts(TODAY,16,rndInt(30,55)),
    }));
  }
  return out;
}

// P12 — COD amount disputed (16)
function genP12() {
  const out=[];
  for(let i=0;i<16;i++){
    out.push(baseNdr('DSO',2,TODAY,pick(HUBS.DSO.zones),{
      reason_code:'COD_AMOUNT_DISPUTED', attempt_number:1,
      customer_whatsapp_response:'NO_RESPONSE', payment_type:'COD',
    }));
  }
  return out;
}

// P13 — Open box policy conflict (9)
function genP13() {
  const out=[];
  for(let i=0;i<9;i++){
    out.push(baseNdr('DSO',2,TODAY,pick(HUBS.DSO.zones),{
      reason_code:'CUSTOMER_WANTS_OPEN_BOX', attempt_number:2,
      customer_open_box_request_history:rndInt(2,4),
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// P14 — Access denied gated community (14)
function genP14() {
  const out=[];
  for(let i=0;i<14;i++){
    out.push(baseNdr('DSO',2,TODAY,pick(['JVC','Discovery Gardens']),{
      reason_code:'ACCESS_DENIED', geo_validated:true,
      dwell_time_seconds:rndInt(60,180),
    }));
  }
  return out;
}

// P15 — Wave 1 carryover attempt 2 (32)
function genP15() {
  const out=[];
  for(let i=0;i<32;i++){
    out.push(baseNdr('DSO',2,TODAY,pick(HUBS.DSO.zones),{
      attempt_number:2, reason_code:pick(['CUSTOMER_UNAVAILABLE','PHONE_UNREACHABLE','WRONG_ADDRESS']),
    }));
  }
  return out;
}

// P16 — Evening urgent window (22)
function genP16() {
  const out=[];
  for(let i=0;i<22;i++){
    out.push(baseNdr('DSO',3,TODAY,pick(HUBS.DSO.zones),{
      attempt_number:1, reason_code:'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response:'ATTEMPT_CONFIRMED',
      customer_whatsapp_response_timestamp: addSec(ts(TODAY,18,rndInt(30,55)),rndInt(300,900)),
      attempt_timestamp:ts(TODAY,18,rndInt(30,55)),
      geo_validated:true, dwell_time_seconds:rndInt(90,240),
    }));
  }
  return out;
}

// P17 — Recovered from W1 (41 records - mark as delivered, Wave 3 slot)
// These are Wave 1 NDRs that got reattempted and delivered
// We include them as Wave 2 records with a special flag
function genP17() {
  const out=[];
  for(let i=0;i<41;i++){
    out.push(baseNdr('DSO',3,TODAY,pick(HUBS.DSO.zones),{
      attempt_number:2, reason_code:'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response:'ATTEMPT_CONFIRMED',
      geo_validated:true, dwell_time_seconds:rndInt(200,600),
      // Mark as recovery success
      delivery_sla:'SAME_DAY',
      zone_today_ndr_rate:parseFloat(rnd(0.05,0.12).toFixed(2)),
    }));
  }
  return out;
}

// P18 — Al Suwaidi zone mapping (62)
function genP18() {
  const out=[];
  const riders=['R11-RUH','R14-RUH','R17-RUH','R19-RUH','R22-RUH','R25-RUH'];
  for(let i=0;i<62;i++){
    out.push(baseNdr('RUH',1,TODAY,'Al Suwaidi',{
      rider_id:pick(riders), postcode:`SUW-${rndInt(300,399)}`,
      reason_code:Math.random()<0.78?'ADDRESS_LANDMARK_NOT_FOUND':'WRONG_ADDRESS',
      customer_address_previously_successful:false,
      zone_today_ndr_rate:0.41, zone_baseline_ndr_rate_30day:0.14,
      geo_validated:false, dwell_time_seconds:rndInt(120,360),
    }));
  }
  return out;
}

// P19 — Prayer time Dhuhr (34)
function genP19() {
  const out=[];
  for(let i=0;i<34;i++){
    const m=rndInt(5,55);
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      reason_code:'CUSTOMER_UNAVAILABLE_PRAYER_TIME',
      attempt_timestamp:ts(TODAY,12,m), geo_validated:true,
      dwell_time_seconds:rndInt(120,240), customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// P20 — Customer elimination do-not-attempt (18)
function genP20() {
  const out=[];
  // 6x COD refusal
  for(let i=0;i<6;i++){
    const val=parseFloat(rnd(100,500).toFixed(2));
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      payment_type:'COD', order_value:val, cod_amount:val,
      customer_cod_refusal_count:rndInt(3,6), customer_cod_refusal_rate:0.70,
      attempt_number:2, reason_code:'CUSTOMER_REFUSED_COD',
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  // 4x high RTO
  for(let i=0;i<4;i++){
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      customer_lifetime_rto_rate:parseFloat(rnd(0.62,0.85).toFixed(2)),
      attempt_number:2, reason_code:'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  // 3x phone unreachable + never succeeded
  for(let i=0;i<3;i++){
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      reason_code:'PHONE_UNREACHABLE', customer_address_previously_successful:false,
      attempt_number:2, customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  // 3x open box attempt 2
  for(let i=0;i<3;i++){
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      reason_code:'CUSTOMER_WANTS_OPEN_BOX',
      customer_open_box_request_history:rndInt(2,4), attempt_number:2,
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  // 2x disputed + zero engagement
  for(let i=0;i<2;i++){
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      customer_whatsapp_response:'ATTEMPT_DISPUTED',
      customer_whatsapp_engagement_rate:parseFloat(rnd(0.0,0.05).toFixed(2)),
      attempt_number:2, reason_code:'CUSTOMER_UNAVAILABLE', dwell_time_seconds:rndInt(10,28),
      geo_validated:false,
    }));
  }
  return out;
}

// P21 — Hold and retry borderline (9)
function genP21() {
  const out=[];
  for(let i=0;i<9;i++){
    out.push(baseNdr('RUH',1,TODAY,pick(HUBS.RUH.zones),{
      attempt_number:1, reason_code:'CUSTOMER_UNAVAILABLE_PRAYER_TIME',
      customer_whatsapp_response:'NO_RESPONSE',
      customer_lifetime_rto_rate:parseFloat(rnd(0.05,0.28).toFixed(2)),
      geo_validated:true, dwell_time_seconds:rndInt(120,240),
    }));
  }
  return out;
}

// P22 — Prayer time Asr (31)
function genP22() {
  const out=[];
  for(let i=0;i<31;i++){
    const m=rndInt(30,59);
    out.push(baseNdr('RUH',2,TODAY,pick(HUBS.RUH.zones),{
      reason_code:'CUSTOMER_UNAVAILABLE_PRAYER_TIME',
      attempt_timestamp:ts(TODAY,15,m),
      geo_validated:true, dwell_time_seconds:rndInt(120,240),
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// P23 — Al Malaz repeat zone issue (24)
function genP23() {
  const out=[];
  for(let i=0;i<24;i++){
    out.push(baseNdr('RUH',2,TODAY,'Al Malaz',{
      reason_code:Math.random()<0.67?'WRONG_ADDRESS':'ADDRESS_LANDMARK_NOT_FOUND',
      zone_today_ndr_rate:0.29, zone_baseline_ndr_rate_30day:0.13,
    }));
  }
  return out;
}

// P24 — High-value COD SAR (14)
function genP24() {
  const out=[];
  for(let i=0;i<14;i++){
    const val=parseFloat(rnd(800,2400).toFixed(2));
    out.push(baseNdr('RUH',2,TODAY,pick(HUBS.RUH.zones),{
      payment_type:'COD', order_value:val, cod_amount:val, attempt_number:2,
      reason_code:Math.random()<0.5?'PHONE_UNREACHABLE':'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// P25 — Diplomatic Quarter access (11)
function genP25() {
  const out=[];
  for(let i=0;i<11;i++){
    out.push(baseNdr('RUH',2,TODAY,'Diplomatic Quarter',{
      reason_code:'ACCESS_DENIED', geo_validated:true,
      dwell_time_seconds:rndInt(60,180),
    }));
  }
  return out;
}

// P26 — Carryover attempt 2 (28)
function genP26() {
  const out=[];
  for(let i=0;i<28;i++){
    out.push(baseNdr('RUH',3,TODAY,pick(HUBS.RUH.zones),{
      attempt_number:2, reason_code:pick(['CUSTOMER_UNAVAILABLE','PHONE_UNREACHABLE','WRONG_ADDRESS']),
    }));
  }
  return out;
}

// P27 — RUH W1 recovered (38)
function genP27() {
  const out=[];
  for(let i=0;i<38;i++){
    out.push(baseNdr('RUH',3,TODAY,pick(HUBS.RUH.zones),{
      attempt_number:2, reason_code:'CUSTOMER_UNAVAILABLE',
      customer_whatsapp_response:'ATTEMPT_CONFIRMED',
      geo_validated:true, dwell_time_seconds:rndInt(200,600),
    }));
  }
  return out;
}

// P28 — Yesterday unresolved (3 DSO)
function genP28() {
  const out=[];
  for(let i=0;i<3;i++){
    out.push(baseNdr('DSO',rndInt(1,3),YESTERDAY,pick(HUBS.DSO.zones),{
      reason_code:'CUSTOMER_UNAVAILABLE', attempt_number:2,
      customer_whatsapp_response:'NO_RESPONSE',
      zone_today_ndr_rate:0.15, zone_baseline_ndr_rate_30day:0.13,
    }));
  }
  return out;
}

// P29 — R07-DSO yesterday flags (5)
function genP29() {
  const out=[];
  for(let i=0;i<5;i++){
    const t=addSec(ts(YESTERDAY,8,1),i*rndInt(18,28));
    out.push(baseNdr('DSO',1,YESTERDAY,'Dubai Silicon Oasis',{
      rider_id:'R07-DSO', reason_code:'CUSTOMER_UNAVAILABLE', reason_code_geo_gated:true,
      geo_validated:true, dwell_time_seconds:rndInt(15,35), attempt_timestamp:t,
      customer_whatsapp_response:i<2?'ATTEMPT_DISPUTED':'NO_RESPONSE',
      rider_30day_ndr_rate:0.12,
    }));
  }
  return out;
}

// P30 — Al Suwaidi ongoing yesterday (12 RUH)
function genP30() {
  const out=[];
  for(let i=0;i<12;i++){
    out.push(baseNdr('RUH',1,YESTERDAY,'Al Suwaidi',{
      postcode:`SUW-${rndInt(300,399)}`,
      reason_code:'ADDRESS_LANDMARK_NOT_FOUND',
      customer_address_previously_successful:false,
      zone_today_ndr_rate:0.38, zone_baseline_ndr_rate_30day:0.14,
    }));
  }
  return out;
}

// P31 — Yesterday recovered (noise records with low rate = successful waves)
function genP31(hubId, count) {
  const out=[];
  for(let i=0;i<count;i++){
    const hub=HUBS[hubId];
    out.push(baseNdr(hubId,rndInt(1,3),YESTERDAY,pick(hub.zones),{
      zone_today_ndr_rate:parseFloat(rnd(0.10,0.15).toFixed(2)),
      zone_baseline_ndr_rate_30day:parseFloat(rnd(0.10,0.14).toFixed(2)),
    }));
  }
  return out;
}

// P32 — Yesterday RTOs (28 total)
function genP32(hubId, count) {
  const out=[];
  for(let i=0;i<count;i++){
    const hub=HUBS[hubId];
    out.push(baseNdr(hubId,rndInt(1,2),YESTERDAY,pick(hub.zones),{
      customer_lifetime_rto_rate:parseFloat(rnd(0.55,0.85).toFixed(2)),
      attempt_number:2, reason_code:pick(['CUSTOMER_REFUSED_COD','PHONE_UNREACHABLE']),
      customer_whatsapp_response:'NO_RESPONSE',
    }));
  }
  return out;
}

// ── Noise filler ──────────────────────────────────────────────────────────
function genNoise(hubId, waveNum, date, count) {
  const out=[];
  for(let i=0;i<count;i++) {
    out.push(baseNdr(hubId,waveNum,date,pick(HUBS[hubId].zones)));
  }
  return out;
}

// ── Assemble ──────────────────────────────────────────────────────────────
function buildAll() {
  // DSO TODAY
  const p1=genP1(), p2=genP2(), p3=genP3(), p4=genP4(), p5=genP5();
  const p6=genP6(), p7=genP7(), p8=genP8(), p9=genP9();
  const dsoW1Pattern = [...p1,...p2,...p3,...p4,...p5,...p6,...p7,...p8,...p9];
  // DSO W1 target 950 NDRs
  const dsoW1Noise = genNoise('DSO',1,TODAY, Math.max(0, 950 - dsoW1Pattern.length));

  const p10=genP10(), p11=genP11(), p12=genP12(), p13=genP13(), p14=genP14(), p15=genP15();
  const dsoW2Pattern = [...p10,...p11,...p12,...p13,...p14,...p15];
  const dsoW2Noise = genNoise('DSO',2,TODAY, Math.max(0, 1050 - dsoW2Pattern.length));

  const p16=genP16(), p17=genP17();
  const dsoW3Pattern = [...p16,...p17];
  const dsoW3Noise = genNoise('DSO',3,TODAY, Math.max(0, 800 - dsoW3Pattern.length));

  // RUH TODAY
  const p18=genP18(), p19=genP19(), p20=genP20(), p21=genP21();
  const ruhW1Pattern = [...p18,...p19,...p20,...p21];
  const ruhW1Noise = genNoise('RUH',1,TODAY, Math.max(0, 780 - ruhW1Pattern.length));

  const p22=genP22(), p23=genP23(), p24=genP24(), p25=genP25();
  const ruhW2Pattern = [...p22,...p23,...p24,...p25];
  const ruhW2Noise = genNoise('RUH',2,TODAY, Math.max(0, 820 - ruhW2Pattern.length));

  const p26=genP26(), p27=genP27();
  const ruhW3Pattern = [...p26,...p27];
  const ruhW3Noise = genNoise('RUH',3,TODAY, Math.max(0, 600 - ruhW3Pattern.length));

  // YESTERDAY
  const p28=genP28(), p29=genP29(), p30=genP30();
  const p31dso=genP31('DSO',248), p31ruh=genP31('RUH',196);
  const p32dso=genP32('DSO',16),  p32ruh=genP32('RUH',12);
  const ydayDso = [...p28,...p29,...p31dso,...p32dso];
  const ydayRuh = [...p30,...p31ruh,...p32ruh];
  // Pad to targets
  const ydayDsoNoise = genNoise('DSO',1,YESTERDAY, Math.max(0, 280 - ydayDso.length));
  const ydayRuhNoise = genNoise('RUH',1,YESTERDAY, Math.max(0, 220 - ydayRuh.length));

  return [
    ...dsoW1Pattern, ...dsoW1Noise,
    ...dsoW2Pattern, ...dsoW2Noise,
    ...dsoW3Pattern, ...dsoW3Noise,
    ...ruhW1Pattern, ...ruhW1Noise,
    ...ruhW2Pattern, ...ruhW2Noise,
    ...ruhW3Pattern, ...ruhW3Noise,
    ...ydayDso, ...ydayDsoNoise,
    ...ydayRuh, ...ydayRuhNoise,
  ];
}

// ── Supabase insert ────────────────────────────────────────────────────────
async function insert(table, rows, batchSize=250) {
  let done=0;
  for(let i=0;i<rows.length;i+=batchSize) {
    const batch=rows.slice(i,i+batchSize);
    const res=await fetch(`${SUPA_URL}/rest/v1/${table}`,{
      method:'POST',
      headers:{
        apikey:SUPA_KEY, Authorization:`Bearer ${SUPA_KEY}`,
        'Content-Type':'application/json', Prefer:'return=minimal',
      },
      body:JSON.stringify(batch),
    });
    if(!res.ok){ const e=await res.text(); throw new Error(`${table} batch ${i}: ${e}`); }
    done+=batch.length;
    process.stdout.write(`\r  ${table}: ${done}/${rows.length}`);
  }
  console.log(`\r  ${table}: ${rows.length} rows ✓                `);
}

// ── Main ───────────────────────────────────────────────────────────────────
async function main() {
  console.log('\n═══════════════════════════════════════');
  console.log('  NDR Ops v2 — Dataset Generator');
  console.log('═══════════════════════════════════════\n');

  const ndrs  = buildAll();
  const waves = buildWaves();

  // Distribution report
  const slots={};
  ndrs.forEach(r=>{
    const k=`${r.hub_id} W${r.wave_number} ${r.wave_number>0?'TODAY':'YDAY'} (${r.attempt_timestamp?.slice(0,10)||'no-ts'})`;
    slots[k]=(slots[k]||0)+1;
  });
  console.log('Distribution:');
  Object.entries(slots).sort().forEach(([k,v])=>console.log(`  ${k}: ${v}`));
  console.log(`  TOTAL: ${ndrs.length}\n`);

  // Pattern checks
  console.log('Pattern checks:');
  console.log(`  P1  R07-DSO fraud:        ${ndrs.filter(r=>r.rider_id==='R07-DSO'&&r.dwell_time_seconds>0&&r.dwell_time_seconds<40).length} records`);
  console.log(`  P2  R07-DSO pending:      ${ndrs.filter(r=>r.rider_id==='R07-DSO'&&r.attempt_number===0).length} records`);
  console.log(`  P3  Same-route reattempt: ${ndrs.filter(r=>r.customer_whatsapp_response==='ATTEMPT_CONFIRMED'&&r.wave_number===1&&r.hub_id==='DSO').length} records`);
  console.log(`  P10 BAR-341 mapping:      ${ndrs.filter(r=>r.postcode==='BAR-341').length} records`);
  console.log(`  P18 Al Suwaidi TODAY:     ${ndrs.filter(r=>r.zone_name==='Al Suwaidi'&&r.attempt_timestamp?.startsWith(TODAY)).length} records`);
  console.log(`  P19 Prayer Dhuhr:         ${ndrs.filter(r=>r.reason_code==='CUSTOMER_UNAVAILABLE_PRAYER_TIME'&&r.hub_id==='RUH'&&r.wave_number===1).length} records`);
  console.log(`  P22 Prayer Asr:           ${ndrs.filter(r=>r.reason_code==='CUSTOMER_UNAVAILABLE_PRAYER_TIME'&&r.hub_id==='RUH'&&r.wave_number===2).length} records`);
  console.log(`  P29 R07 yesterday:        ${ndrs.filter(r=>r.rider_id==='R07-DSO'&&r.attempt_timestamp?.startsWith(YESTERDAY)).length} records`);
  console.log(`  P30 Al Suwaidi YDAY:      ${ndrs.filter(r=>r.zone_name==='Al Suwaidi'&&r.attempt_timestamp?.startsWith(YESTERDAY)).length} records\n`);

  console.log('Inserting into Supabase...\n');
  await insert('ndr_waves', waves);
  await insert('ndr_ndrs',  ndrs);

  // Verify
  const cr = await fetch(`${SUPA_URL}/rest/v1/ndr_ndrs?select=count`,{
    headers:{apikey:SUPA_KEY,Authorization:`Bearer ${SUPA_KEY}`,Prefer:'count=exact',Range:'0-0'},
  });
  const total = cr.headers.get('content-range')?.split('/')[1];
  console.log(`\nTotal in Supabase: ${total} NDRs`);

  // Print wave IDs
  const wr = await fetch(`${SUPA_URL}/rest/v1/ndr_waves?select=id,hub_id,wave_number,wave_date,status&order=hub_id.asc,wave_date.desc,wave_number.asc`,{
    headers:{apikey:SUPA_KEY,Authorization:`Bearer ${SUPA_KEY}`},
  });
  const waveData=await wr.json();
  console.log('\nWave IDs:');
  waveData.forEach(w=>console.log(`  ${w.hub_id} W${w.wave_number} ${w.wave_date} [${w.status}] ${w.id}`));
  console.log('\n✓ Done.\n');
}

main().catch(e=>{console.error('\n✗',e.message);process.exit(1);});
