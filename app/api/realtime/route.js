export const dynamic = 'force-dynamic';

// ── DSO: R07-DSO fraud cluster + same-route reattempt ─────────────────────
const DSO_EVENTS = [
  { delay: 0,    type:'NDR', rider_id:'R03-DSO', rider_name:'Bilal',   zone:'Al Barsha',          reason:'PHONE_UNREACHABLE',     dwell:142, time:'08:07', order_id:'ORD-DSO-334201' },
  { delay: 2800, type:'NDR', rider_id:'R11-DSO', rider_name:'Younis',  zone:'JVC',                 reason:'CUSTOMER_UNAVAILABLE',  dwell:198, time:'08:09', order_id:'ORD-DSO-334455' },
  { delay: 5000, type:'NDR', rider_id:'R19-DSO', rider_name:'Kareem',  zone:'Discovery Gardens',   reason:'WRONG_ADDRESS',         dwell:87,  time:'08:10', order_id:'ORD-DSO-334788' },
  // P1 fraud cluster starts
  { delay: 7800, type:'NDR', rider_id:'R07-DSO', rider_name:'Fahad',   zone:'Dubai Silicon Oasis', reason:'CUSTOMER_UNAVAILABLE',  dwell:22,  time:'08:01', order_id:'ORD-DSO-335001' },
  { delay: 10200,type:'NDR', rider_id:'R07-DSO', rider_name:'Fahad',   zone:'Dubai Silicon Oasis', reason:'CUSTOMER_UNAVAILABLE',  dwell:18,  time:'08:03', order_id:'ORD-DSO-335042' },
  { delay: 12500,type:'NDR', rider_id:'R07-DSO', rider_name:'Fahad',   zone:'Dubai Silicon Oasis', reason:'CUSTOMER_UNAVAILABLE',  dwell:25,  time:'08:05', order_id:'ORD-DSO-335089' },
  // ALERT fires at NDR #4
  { delay: 15000, type:'RIDER_ALERT',
    rider_id:'R07-DSO', rider_name:'Fahad',
    ndr_count:4, avg_dwell_seconds:23, disputed_count:2,
    pending_shipments:15, estimated_risk_aed:375 },
  // Normal NDRs continue
  { delay: 18000,type:'NDR', rider_id:'R05-DSO', rider_name:'Mansoor', zone:'International City',  reason:'CUSTOMER_REFUSED_COD',  dwell:310, time:'08:14', order_id:'ORD-DSO-335301' },
  { delay: 20500,type:'NDR', rider_id:'R24-DSO', rider_name:'Saeed',   zone:'Al Barsha',           reason:'ACCESS_DENIED',         dwell:55,  time:'08:16', order_id:'ORD-DSO-335488' },
  // Same-route reattempt
  { delay: 25000, type:'REATTEMPT_OPENED',
    customer_name:'Ahmed Al-Mansouri', zone:'Al Barsha',
    rider_name:'Bilal', reason:'Customer back home',
    order_id:'ORD-DSO-334201' },
  { delay: 28000,type:'NDR', rider_id:'R14-DSO', rider_name:'Faisal',  zone:'JVC',                 reason:'CUSTOMER_REQUESTED_RESCHEDULE', dwell:420, time:'08:19', order_id:'ORD-DSO-335601' },
  { delay: 30500,type:'NDR', rider_id:'R08-DSO', rider_name:'Tariq',   zone:'Discovery Gardens',   reason:'BUILDING_NO_MALE_ACCESS', dwell:95, time:'08:22', order_id:'ORD-DSO-335902' },
];

// ── RUH: Al Suwaidi zone + prayer warning ─────────────────────────────────
const RUH_EVENTS = [
  { delay: 0,    type:'NDR', rider_id:'R08-RUH', rider_name:'Nasser',  zone:'Al Olaya',    reason:'PHONE_UNREACHABLE',           dwell:135, time:'08:06', order_id:'ORD-RUH-551101' },
  { delay: 2500, type:'NDR', rider_id:'R11-RUH', rider_name:'Salem',   zone:'Al Suwaidi',  reason:'ADDRESS_LANDMARK_NOT_FOUND',  dwell:145, time:'08:11', order_id:'ORD-RUH-551201' },
  { delay: 4800, type:'NDR', rider_id:'R14-RUH', rider_name:'Wael',    zone:'Al Suwaidi',  reason:'ADDRESS_LANDMARK_NOT_FOUND',  dwell:160, time:'08:14', order_id:'ORD-RUH-551398' },
  { delay: 7200, type:'NDR', rider_id:'R17-RUH', rider_name:'Hisham',  zone:'Al Suwaidi',  reason:'ADDRESS_LANDMARK_NOT_FOUND',  dwell:138, time:'08:16', order_id:'ORD-RUH-551441' },
  // Zone alert
  { delay: 10000, type:'ZONE_ALERT',
    zone:'Al Suwaidi', postcode_cluster:'SUW-3xx',
    today_rate:0.41, baseline_rate:0.14,
    dominant_reason:'ADDRESS_LANDMARK_NOT_FOUND', dominant_pct:78,
    unique_riders:3, affected_shipments:12, is_systemic:true },
  { delay: 13000,type:'NDR', rider_id:'R03-RUH', rider_name:'Faris',   zone:'Al Malaz',    reason:'CUSTOMER_UNAVAILABLE',        dwell:210, time:'08:22', order_id:'ORD-RUH-551780' },
  { delay: 16000,type:'NDR', rider_id:'R22-RUH', rider_name:'Ziad',    zone:'Al Suwaidi',  reason:'ADDRESS_LANDMARK_NOT_FOUND',  dwell:155, time:'08:28', order_id:'ORD-RUH-551902' },
  // Prayer warning fires at t=30s
  { delay: 30000, type:'PRAYER_WARNING',
    hub_id:'RUH', prayer:'Dhuhr', minutes_until:15,
    window_start:'12:10', window_end:'12:50' },
  { delay: 32500,type:'NDR', rider_id:'R09-RUH', rider_name:'Basim',   zone:'Al Rawdah',   reason:'CUSTOMER_UNAVAILABLE',        dwell:185, time:'08:31', order_id:'ORD-RUH-552201' },
];

function sse(data) { return `data: ${JSON.stringify(data)}\n\n`; }

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id = searchParams.get('hub_id') || 'DSO';
  const events = hub_id === 'RUH' ? RUH_EVENTS : DSO_EVENTS;

  const enc = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    async start(ctrl) {
      try {
        for (let i = 0; i < events.length; i++) {
          if (closed) break;
          const waitMs = i === 0 ? 1000 : 2800;
          await new Promise(r => setTimeout(r, waitMs));
          if (closed) break;
          ctrl.enqueue(enc.encode(sse(events[i])));
        }
        if (!closed) {
          ctrl.enqueue(enc.encode(sse({ type: 'DONE' })));
          ctrl.close();
        }
      } catch { if (!closed) ctrl.close(); }
    },
    cancel() { closed = true; },
  });

  return new Response(stream, {
    headers: {
      'Content-Type':      'text/event-stream',
      'Cache-Control':     'no-cache, no-transform',
      'Connection':        'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
