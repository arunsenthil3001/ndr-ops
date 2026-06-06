import { supabase } from '@/lib/supabase';

export async function POST(req) {
  try {
    const { order_id, hub_id, action, actioned_by, task_id } = await req.json();
    if (!action) return Response.json({ error: 'action required' }, { status: 400 });

    const statusMap = {
      REOPEN_ROUTE:      'REATTEMPT',
      SCHEDULE_TOMORROW: 'HOLD',
      NO_ANSWER:         'PENDING',
      CANCEL:            'CONFIRMED',
    };

    const newStatus = statusMap[action];
    if (!newStatus) return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });

    let updated;
    if (task_id) {
      const { data, error } = await supabase
        .from('ndr_tasks')
        .update({ status: newStatus, actioned_by: actioned_by || null, actioned_at: new Date().toISOString() })
        .eq('id', task_id)
        .select()
        .single();
      if (error) return Response.json({ error: error.message }, { status: 500 });
      updated = data;
    } else if (order_id) {
      const { data, error } = await supabase
        .from('ndr_tasks')
        .update({ status: newStatus, actioned_by: actioned_by || null, actioned_at: new Date().toISOString() })
        .eq('entity_id', order_id)
        .eq('hub_id', hub_id)
        .select();
      if (error) return Response.json({ error: error.message }, { status: 500 });
      updated = data;
    }

    return Response.json({ action, new_status: newStatus, updated });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
