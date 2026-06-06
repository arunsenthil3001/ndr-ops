// SSE endpoint — replays P1 pattern (R07-DSO fake attempt cluster)
export const dynamic = 'force-dynamic';

const P1_EVENTS = [
  { at: 0,    type: 'ndr',   data: { rider_id: 'R07-DSO', reason: 'CUSTOMER_UNAVAILABLE', dwell: 22, time: '08:01', zone: 'Dubai Silicon Oasis', order_id: 'ORD-441203', alert: false, message: 'NDR filed — R07-DSO, Dubai Silicon Oasis, 22s dwell' } },
  { at: 4000, type: 'ndr',   data: { rider_id: 'R07-DSO', reason: 'CUSTOMER_UNAVAILABLE', dwell: 18, time: '08:03', zone: 'Dubai Silicon Oasis', order_id: 'ORD-441891', alert: false, message: 'NDR filed — R07-DSO, Dubai Silicon Oasis, 18s dwell' } },
  { at: 7000, type: 'warn',  data: { rider_id: 'R07-DSO', reason: 'CUSTOMER_UNAVAILABLE', dwell: 28, time: '08:04', zone: 'Dubai Silicon Oasis', order_id: 'ORD-442017', alert: true,  level: 'WARN', message: '⚠️ Pattern forming — R07-DSO: 3 NDRs in 3 mins, avg dwell 23s' } },
  { at: 11000,type: 'alert', data: { rider_id: 'R07-DSO', reason: 'CUSTOMER_UNAVAILABLE', dwell: 31, time: '08:06', zone: 'Dubai Silicon Oasis', order_id: 'ORD-442388', alert: true,  level: 'CRITICAL', message: '🚨 Fake attempt cluster — R07-DSO — 4 NDRs in 8 minutes. Bench immediately.' } },
  { at: 15000,type: 'ndr',   data: { rider_id: 'R12-DSO', reason: 'WRONG_ADDRESS',         dwell: 180, time: '08:09', zone: 'Al Barsha', order_id: 'ORD-443102', alert: false, message: 'NDR filed — R12-DSO, Al Barsha, WRONG_ADDRESS' } },
  { at: 18000,type: 'ndr',   data: { rider_id: 'R05-DSO', reason: 'PHONE_UNREACHABLE',     dwell: 95, time: '08:11', zone: 'JVC', order_id: 'ORD-443455', alert: false, message: 'NDR filed — R05-DSO, JVC, PHONE_UNREACHABLE' } },
  { at: 22000,type: 'ndr',   data: { rider_id: 'R19-DSO', reason: 'CUSTOMER_UNAVAILABLE',  dwell: 210, time: '08:14', zone: 'Discovery Gardens', order_id: 'ORD-443901', alert: false, message: 'NDR filed — R19-DSO, Discovery Gardens, 210s dwell' } },
  { at: 25000,type: 'ndr',   data: { rider_id: 'R07-DSO', reason: 'CUSTOMER_UNAVAILABLE', dwell: 25, time: '08:16', zone: 'Dubai Silicon Oasis', order_id: 'ORD-444112', alert: false, message: 'NDR filed — R07-DSO, Dubai Silicon Oasis, 25s dwell (5th NDR)' } },
];

const RUH_EVENTS = [
  { at: 0,    type: 'ndr',  data: { rider_id: 'R11-RUH', reason: 'ADDRESS_LANDMARK_NOT_FOUND', dwell: 145, time: '08:12', zone: 'Al Suwaidi', order_id: 'ORD-551201', alert: false, message: 'NDR filed — R11-RUH, Al Suwaidi, ADDRESS_LANDMARK_NOT_FOUND' } },
  { at: 3000, type: 'ndr',  data: { rider_id: 'R14-RUH', reason: 'ADDRESS_LANDMARK_NOT_FOUND', dwell: 160, time: '08:15', zone: 'Al Suwaidi', order_id: 'ORD-551398', alert: false, message: 'NDR filed — R14-RUH, Al Suwaidi, ADDRESS_LANDMARK_NOT_FOUND' } },
  { at: 6000, type: 'warn', data: { rider_id: null, reason: null, dwell: null, time: '08:18', zone: 'Al Suwaidi', order_id: null, alert: true, level: 'WARN', message: '⚠️ Al Suwaidi NDR rate 41% vs 14% baseline — 3 riders affected, address mapping failure suspected' } },
  { at: 9000, type: 'info', data: { rider_id: null, reason: null, dwell: null, time: '11:45', zone: 'Riyadh', order_id: null, alert: true, level: 'INFO', message: '⏰ Prayer window in 15 mins — pause new Riyadh assignments until 1:00pm' } },
];

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id = searchParams.get('hub_id') || 'DSO';

  const events = hub_id === 'DSO' ? P1_EVENTS : RUH_EVENTS;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for (const event of events) {
        await new Promise(r => setTimeout(r, event.at === 0 ? 500 : 3000));
        const payload = `data: ${JSON.stringify(event.data)}\n\n`;
        controller.enqueue(encoder.encode(payload));
      }
      controller.enqueue(encoder.encode('data: {"type":"done"}\n\n'));
      controller.close();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
