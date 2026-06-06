import { supabase } from '@/lib/supabase';

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const hub_id = searchParams.get('hub_id');
  const status = searchParams.get('status') || 'PENDING';

  let query = supabase.from('ndr_tasks').select('*').order('created_at', { ascending: false });
  if (hub_id) query = query.eq('hub_id', hub_id);
  if (status !== 'ALL') query = query.eq('status', status);

  const { data, error } = await query;
  if (error) return Response.json({ error: error.message }, { status: 500 });
  return Response.json({ tasks: data || [] });
}

export async function PATCH(req) {
  try {
    const { task_id, status, actioned_by, override_reason } = await req.json();
    if (!task_id || !status) return Response.json({ error: 'task_id and status required' }, { status: 400 });

    const update = {
      status,
      actioned_by: actioned_by || null,
      actioned_at: new Date().toISOString(),
    };
    if (override_reason) update.override_reason = override_reason;

    const { data, error } = await supabase
      .from('ndr_tasks')
      .update(update)
      .eq('id', task_id)
      .select()
      .single();

    if (error) return Response.json({ error: error.message }, { status: 500 });
    return Response.json({ task: data });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 500 });
  }
}
