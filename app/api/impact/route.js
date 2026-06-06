import { supabase } from '@/lib/supabase';

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id  = searchParams.get('hub_id');
  const wave_id = searchParams.get('wave_id');
  if (!hub_id) return Response.json({ error: 'hub_id required' }, { status: 400 });

  // Fetch all tasks for this hub+wave
  let q = supabase.from('ndr_tasks').select('*').eq('hub_id', hub_id);
  if (wave_id) q = q.eq('wave_id', wave_id);
  const { data: tasks, error } = await q;
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const all       = tasks || [];
  const actioned  = all.filter(t => t.status !== 'PENDING');
  const confirmed = all.filter(t => t.status === 'CONFIRMED');
  const overridden= all.filter(t => t.status === 'OVERRIDDEN');

  const redispatch = confirmed.filter(t => t.context?.classification === 'REDISPATCH');
  const rtoConfirmed = confirmed.filter(t => t.context?.classification === 'RTO');
  const hold       = confirmed.filter(t => t.context?.classification === 'HOLD');

  // Same-day recovery rate = redispatch confirmed / total actioned (non-RTO)
  const eligibleForRecovery = all.filter(t =>
    t.context?.classification === 'REDISPATCH' || t.context?.classification === 'HOLD'
  );
  const recoveryRate = eligibleForRecovery.length > 0
    ? Math.round((redispatch.length / eligibleForRecovery.length) * 100)
    : 0;

  // Value recovered (orders back in dispatch pool)
  const valueRecovered = redispatch.reduce((s, t) => s + (t.context?.recovery_value || 0), 0);

  // RTOs confirmed — cost saved vs wasted re-attempts
  const rtoValue = rtoConfirmed.reduce((s, t) => s + (t.cost_of_inaction || 0), 0);

  // Frozen shipments from supervisor actions
  const frozenTasks = all.filter(t =>
    t.context?.action === 'FREEZE_SHIPMENTS'
  );
  const attemptsEliminated = frozenTasks.reduce((s, t) =>
    s + (t.context?.count || 0), 0
  );

  // Repeat NDR rate: from ndr_ndrs
  let repeatNdrRate = null;
  const { data: ndrStats } = await supabase
    .from('ndr_ndrs')
    .select('attempt_number')
    .eq('hub_id', hub_id)
    .eq(wave_id ? 'wave_id' : 'hub_id', wave_id || hub_id);

  if (ndrStats?.length) {
    const repeats = ndrStats.filter(n => n.attempt_number > 1).length;
    repeatNdrRate = parseFloat((repeats / ndrStats.length * 100).toFixed(1));
  }

  return Response.json({
    hub_id,
    wave_id: wave_id || null,
    metrics: {
      same_day_recovery_rate:  recoveryRate,
      redispatch_confirmed:    redispatch.length,
      hold_confirmed:          hold.length,
      rto_confirmed:           rtoConfirmed.length,
      value_recovered:         Math.round(valueRecovered),
      rto_cost_avoided:        Math.round(rtoValue),
      attempts_eliminated:     attemptsEliminated,
      total_tasks:             all.length,
      actions_taken:           actioned.length,
      overrides:               overridden.length,
      repeat_ndr_rate_pct:     repeatNdrRate,
      currency:                hub_id === 'DSO' ? 'AED' : 'SAR',
    },
  });
}
