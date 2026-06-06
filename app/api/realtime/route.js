export const dynamic = 'force-dynamic';

// ── DSO event script — replays P1 (R07-DSO fake attempt cluster) ──────────
const DSO_EVENTS = [
  { delay: 0,     type: 'NDR',   rider_id: 'R03-DSO', zone: 'Al Barsha',           reason: 'PHONE_UNREACHABLE',        dwell: 142, time: '08:07', order_id: 'ORD-334201' },
  { delay: 2500,  type: 'NDR',   rider_id: 'R11-DSO', zone: 'JVC',                 reason: 'CUSTOMER_UNAVAILABLE',     dwell: 198, time: '08:09', order_id: 'ORD-334455' },
  { delay: 4500,  type: 'NDR',   rider_id: 'R19-DSO', zone: 'Discovery Gardens',   reason: 'WRONG_ADDRESS',            dwell: 87,  time: '08:10', order_id: 'ORD-334788' },
  // P1 starts
  { delay: 6000,  type: 'NDR',   rider_id: 'R07-DSO', zone: 'Dubai Silicon Oasis', reason: 'CUSTOMER_UNAVAILABLE',     dwell: 22,  time: '08:01', order_id: 'ORD-335001' },
  { delay: 9000,  type: 'NDR',   rider_id: 'R07-DSO', zone: 'Dubai Silicon Oasis', reason: 'CUSTOMER_UNAVAILABLE',     dwell: 18,  time: '08:03', order_id: 'ORD-335042' },
  { delay: 12000, type: 'NDR',   rider_id: 'R07-DSO', zone: 'Dubai Silicon Oasis', reason: 'CUSTOMER_UNAVAILABLE',     dwell: 25,  time: '08:05', order_id: 'ORD-335089' },
  // Threshold hit on NDR #4
  { delay: 16000, type: 'ALERT', rider_id: 'R07-DSO', zone: 'Dubai Silicon Oasis', reason: 'CUSTOMER_UNAVAILABLE',     dwell: 27,  time: '08:08', order_id: 'ORD-335112',
    ndr_count: 4, avg_dwell: 23, disputed: 2, pending_shipments: 15, estimated_risk_aed: 375 },
  // Normal NDRs continue
  { delay: 19000, type: 'NDR',   rider_id: 'R05-DSO', zone: 'International City',  reason: 'CUSTOMER_REFUSED_COD',     dwell: 310, time: '08:14', order_id: 'ORD-335301' },
  { delay: 21500, type: 'NDR',   rider_id: 'R24-DSO', zone: 'Al Barsha',           reason: 'ACCESS_DENIED',            dwell: 55,  time: '08:16', order_id: 'ORD-335488' },
  { delay: 24000, type: 'NDR',   rider_id: 'R14-DSO', zone: 'JVC',                 reason: 'CUSTOMER_REQUESTED_RESCHEDULE', dwell: 420, time: '08:19', order_id: 'ORD-335601' },
];

// ── RUH event script — replays P2 (zone mapping) + P3 (prayer) ───────────
const RUH_EVENTS = [
  { delay: 0,     type: 'NDR',   rider_id: 'R08-RUH', zone: 'Al Olaya',   reason: 'PHONE_UNREACHABLE',           dwell: 135, time: '08:06', order_id: 'ORD-551101' },
  { delay: 2000,  type: 'NDR',   rider_id: 'R11-RUH', zone: 'Al Suwaidi', reason: 'ADDRESS_LANDMARK_NOT_FOUND',  dwell: 145, time: '08:11', order_id: 'ORD-551201' },
  { delay: 4500,  type: 'NDR',   rider_id: 'R14-RUH', zone: 'Al Suwaidi', reason: 'ADDRESS_LANDMARK_NOT_FOUND',  dwell: 160, time: '08:14', order_id: 'ORD-551398' },
  { delay: 7000,  type: 'NDR',   rider_id: 'R17-RUH', zone: 'Al Suwaidi', reason: 'ADDRESS_LANDMARK_NOT_FOUND',  dwell: 138, time: '08:16', order_id: 'ORD-551441' },
  { delay: 10000, type: 'ZONE_ALERT', zone: 'Al Suwaidi',
    today_rate: 0.41, baseline_rate: 0.14, dominant_reason: 'ADDRESS_LANDMARK_NOT_FOUND',
    dominant_pct: 78, unique_riders: 3, is_systemic: true,
    message: 'Zone mapping failure — Al Suwaidi 41% NDR vs 14% baseline, 3 riders affected' },
  { delay: 13000, type: 'NDR',   rider_id: 'R03-RUH', zone: 'Al Malaz',   reason: 'CUSTOMER_UNAVAILABLE',        dwell: 210, time: '08:22', order_id: 'ORD-551780' },
  // Prayer time warning
  { delay: 16000, type: 'PRAYER_WARNING', zone: 'Riyadh',
    message: '⚠ Dhuhr prayer in 15 mins — expect CUSTOMER_UNAVAILABLE cluster across Riyadh',
    prayer_time: '12:10', window_end: '12:50' },
  { delay: 19000, type: 'NDR',   rider_id: 'R22-RUH', zone: 'Al Suwaidi', reason: 'ADDRESS_LANDMARK_NOT_FOUND',  dwell: 155, time: '08:28', order_id: 'ORD-551902' },
];

function makeSSE(data) {
  return `data: ${JSON.stringify(data)}\n\n`;
}

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id = searchParams.get('hub_id') || 'DSO';
  const events = hub_id === 'RUH' ? RUH_EVENTS : DSO_EVENTS;

  const enc = new TextEncoder();
  let closed = false;

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (const ev of events) {
          if (closed) break;
          if (ev.delay > 0) await new Promise(r => setTimeout(r, 2800));
          if (closed) break;
          controller.enqueue(enc.encode(makeSSE(ev)));
        }
        if (!closed) {
          controller.enqueue(enc.encode(makeSSE({ type: 'DONE' })));
          controller.close();
        }
      } catch {
        if (!closed) controller.close();
      }
    },
    cancel() { closed = true; },
  });

  return new Response(stream, {
    headers: {
      'Content-Type':                'text/event-stream',
      'Cache-Control':               'no-cache, no-transform',
      'Connection':                  'keep-alive',
      'X-Accel-Buffering':           'no',
    },
  });
}
