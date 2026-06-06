import { supabase } from '@/lib/supabase';

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id  = searchParams.get('hub_id');
  const wave_id = searchParams.get('wave_id');
  const status  = searchParams.get('status') || 'PENDING';
  const classification = searchParams.get('classification'); // REDISPATCH|HOLD|RTO

  let q = supabase.from('ndr_tasks').select('*');
  if (hub_id)  q = q.eq('hub_id', hub_id);
  if (wave_id) q = q.eq('wave_id', wave_id);
  if (status !== 'ALL') q = q.eq('status', status);
  if (classification) q = q.eq('context->>classification', classification);

  q = q.order('cost_of_inaction', { ascending: false });

  const { data, error } = await q;
  if (error) return Response.json({ error: error.message }, { status: 500 });

  const tasks = data || [];

  // Running totals
  const totals = {
    pending:  tasks.filter(t => t.status === 'PENDING').length,
    total:    tasks.length,
    redispatch: tasks.filter(t => t.context?.classification === 'REDISPATCH').length,
    hold:     tasks.filter(t => t.context?.classification === 'HOLD').length,
    rto:      tasks.filter(t => t.context?.classification === 'RTO').length,
    recovery_value: tasks
      .filter(t => t.context?.classification === 'REDISPATCH')
      .reduce((s, t) => s + (t.context?.recovery_value || 0), 0),
  };

  return Response.json({ tasks, totals });
}

export async function PATCH(req) {
  try {
    const { task_id, status, actioned_by, override_reason } = await req.json();
    if (!task_id || !status) return Response.json({ error: 'task_id and status required' }, { status: 400 });

    const update = {
      status,
      actioned_by:  actioned_by || null,
      actioned_at:  new Date().toISOString(),
      ...(override_reason ? { override_reason } : {}),
    };

    const { data, error } = await supabase
      .from('ndr_tasks').update(update).eq('id', task_id).select().single();
    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ task: data });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
