import { supabase } from '@/lib/supabase';

// Pre-seeded demo outcomes — shown in Recovery Tracker
const DEMO_OUTCOMES = {
  DSO: {
    same_day_recovery_rate: 67,
    wave1_recovered: 8,
    wave1_total_ndrs: 12,
    wave2_check_summary: '8 of 12 Wave 1 NDRs recovered in Wave 2',
    interventions: [
      {
        type: 'RIDER_BENCHED',
        entity: 'R07-DSO',
        outcome: 'RECOVERED',
        detail: 'R07-DSO benched at 08:10am — fake attempt rate dropped from 0.67 to 0.04 for remainder of wave. 6 reassigned orders delivered successfully.',
        impact_metric: 'NDR rate 0.67 → 0.04',
      },
      {
        type: 'HIGH_VALUE_COD',
        entity: '5 orders',
        outcome: 'RECOVERED',
        detail: '3 of 5 high-value COD orders (AED 800–1,200) recovered in Wave 2 after phone team confirmed availability. AED 2,840 collected.',
        impact_metric: 'AED 2,840 recovered',
      },
      {
        type: 'ZONE_ESCALATION',
        entity: 'Dubai Silicon Oasis',
        outcome: 'RESOLVED',
        detail: 'Address mapping issue escalated to address team at 11:20am — 4 corrected pincodes updated before Wave 2 dispatch.',
        impact_metric: '4 pincodes corrected',
      },
    ],
    zone_recovery: [
      { zone: 'Dubai Silicon Oasis', wave1_ndrs: 23, wave2_recovered: 9, rate: '39%' },
      { zone: 'Al Barsha', wave1_ndrs: 18, wave2_recovered: 14, rate: '78%' },
      { zone: 'JVC', wave1_ndrs: 15, wave2_recovered: 12, rate: '80%' },
    ],
  },
  RUH: {
    same_day_recovery_rate: 58,
    wave1_recovered: 7,
    wave1_total_ndrs: 12,
    wave2_check_summary: '7 of 12 Wave 1 NDRs recovered in Wave 2',
    interventions: [
      {
        type: 'ZONE_ESCALATION',
        entity: 'Al Suwaidi',
        outcome: 'RESOLVED',
        detail: 'Address team notified at 09:45am — 6 new landmark references added to routing system. Wave 2 Al Suwaidi NDR rate dropped to 0.18.',
        impact_metric: 'NDR rate 0.41 → 0.18',
      },
      {
        type: 'PRAYER_TIME',
        entity: '34 orders',
        outcome: 'RECOVERED',
        detail: 'Prayer-time cluster rescheduled to 1:30pm–3:00pm window. 22 of 34 successfully delivered in Wave 2.',
        impact_metric: '22/34 recovered',
      },
    ],
    zone_recovery: [
      { zone: 'Al Suwaidi', wave1_ndrs: 60, wave2_recovered: 22, rate: '37%' },
      { zone: 'Al Olaya', wave1_ndrs: 12, wave2_recovered: 9, rate: '75%' },
      { zone: 'Al Malaz', wave1_ndrs: 10, wave2_recovered: 8, rate: '80%' },
    ],
  },
};

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id = searchParams.get('hub_id') || 'DSO';

  // Return any real outcomes from DB first
  const { data: dbOutcomes } = await supabase
    .from('ndr_outcomes')
    .select('*, ndr_tasks(*)')
    .eq('hub_id', hub_id)
    .order('created_at', { ascending: false })
    .limit(20);

  const demo = DEMO_OUTCOMES[hub_id] || DEMO_OUTCOMES.DSO;

  return Response.json({
    hub_id,
    demo_outcomes: demo,
    db_outcomes: dbOutcomes || [],
  });
}
