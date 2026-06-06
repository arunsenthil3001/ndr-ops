import { supabase }       from '@/lib/supabase';
import { WA_TEMPLATES }  from '@/lib/constants';

export async function POST(req) {
  try {
    const { action, rider_id, hub_id, actioned_by, wave_id } = await req.json();
    if (!action || !rider_id || !hub_id) {
      return Response.json({ error: 'action, rider_id, hub_id required' }, { status: 400 });
    }

    let responsePayload = {};

    if (action === 'SEND_WARNING') {
      const message = WA_TEMPLATES.WARNING;
      await supabase.from('ndr_tasks').insert({
        id:          crypto.randomUUID(),
        hub_id,
        wave_id:     wave_id || null,
        action_type: 'CONFIRM_ESCALATION',
        entity_type: 'rider',
        entity_id:   rider_id,
        context: { action: 'SEND_WARNING', message, actioned_by },
        urgency:     'HIGH',
        status:      'CONFIRMED',
        actioned_by: actioned_by || null,
        actioned_at: new Date().toISOString(),
      });
      responsePayload = {
        logged: true,
        wa_message: message,
        rider_id,
        note: 'Message text generated. Existing comms system sends this via WhatsApp Business API.',
      };

    } else if (action === 'FREEZE_SHIPMENTS') {
      // Find pending NDRs for this rider to get order IDs
      const { data: riderNdrs } = await supabase
        .from('ndr_ndrs').select('order_id, order_value, zone_name')
        .eq('rider_id', rider_id).eq('hub_id', hub_id)
        .limit(30);

      const frozenOrders = (riderNdrs || []).map(r => r.order_id);

      await supabase.from('ndr_tasks').insert({
        id:          crypto.randomUUID(),
        hub_id,
        wave_id:     wave_id || null,
        action_type: 'CONFIRM_ESCALATION',
        entity_type: 'rider',
        entity_id:   rider_id,
        context: { action: 'FREEZE_SHIPMENTS', frozen_order_ids: frozenOrders, count: frozenOrders.length },
        urgency:     'CRITICAL',
        status:      'CONFIRMED',
        actioned_by: actioned_by || null,
        actioned_at: new Date().toISOString(),
      });
      responsePayload = {
        logged:        true,
        frozen_orders: frozenOrders,
        count:         frozenOrders.length,
        note:          'These orders have been flagged for reassignment. LM portal should remove from rider manifest.',
      };

    } else if (action === 'REQUEST_RETURN') {
      const message = WA_TEMPLATES.RETURN;
      await supabase.from('ndr_tasks').insert({
        id:          crypto.randomUUID(),
        hub_id,
        wave_id:     wave_id || null,
        action_type: 'CONFIRM_ESCALATION',
        entity_type: 'rider',
        entity_id:   rider_id,
        context: { action: 'REQUEST_RETURN', message, actioned_by },
        urgency:     'CRITICAL',
        status:      'CONFIRMED',
        actioned_by: actioned_by || null,
        actioned_at: new Date().toISOString(),
      });
      responsePayload = {
        logged:     true,
        wa_message: message,
        rider_id,
        note:       'Return request logged. Existing comms system sends this via WhatsApp Business API.',
      };

    } else {
      return Response.json({ error: `Unknown action: ${action}` }, { status: 400 });
    }

    return Response.json({ action, rider_id, hub_id, ...responsePayload });
  } catch (err) {
    console.error('Supervisor action error:', err);
    return Response.json({ error: err.message }, { status: 500 });
  }
}
