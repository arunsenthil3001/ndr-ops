import { supabase }                                         from '@/lib/supabase';
import { detectFakeAttempts, detectZoneAnomalies,
         classifyNdrs, buildLlmSummary }                   from '@/lib/preprocess';
import Groq                                                 from 'groq-sdk';

export const maxDuration = 60;

const SYSTEM_PROMPT = `You are an ops intelligence system for noon's last-mile delivery in GCC.
You receive pre-processed NDR signals from rule-based analysis.
Your job: explain WHY patterns exist, distinguish systemic from random noise, reason about ambiguous cases, rank actions by recovery value.
Be specific — name rider IDs, zone names, order IDs, amounts. Do not say "a rider" or "some zones."
Context:
- COD is significant in GCC — failed COD = lost cash today, not just delayed delivery
- Prayer times (Dhuhr ~12:10–12:50pm, Asr ~3:30pm) cause legitimate unavailability in KSA — do NOT treat as fraud
- Once an order is placed, delivery is a promise
- Reader is a hub manager who needs to act, not analyse
- Same-day recovery = NDRs from this wave delivered in the next wave — this is the north star

Return ONLY valid JSON, no markdown fences, matching this exact schema:
{
  "hub": string,
  "wave_number": number,
  "summary": string,
  "same_day_recovery_potential": {"count": number, "value": number, "currency": string},
  "zone_findings": [{"zone": string, "finding": string, "severity": "HIGH|MEDIUM|LOW", "root_cause": string, "is_systemic": boolean, "action": string}],
  "rider_findings": [{"rider_id": string, "finding": string, "confidence": "HIGH|MEDIUM|LOW", "evidence": string, "pending_shipments": number, "estimated_risk_aed": number, "bench_immediately": boolean}],
  "ndrs": [{"order_id": string, "customer_id": string, "classification": "REDISPATCH|HOLD|RTO", "reason_code": string, "confidence": "HIGH|MEDIUM|LOW", "evidence": string, "cost_of_inaction": number, "recovery_value": number, "rider_suggestion": string}],
  "action_list": [{"priority": number, "action": string, "deadline": string, "impact": string, "owner": "supervisor|phone_team|ops_manager|address_team"}]
}`;

export async function POST(req) {
  try {
    const { hub_id, wave_id } = await req.json();
    if (!hub_id || !wave_id) return Response.json({ error: 'hub_id and wave_id required' }, { status: 400 });

    // Fetch wave
    const { data: wave, error: waveErr } = await supabase
      .from('ndr_waves').select('*').eq('id', wave_id).single();
    if (waveErr) return Response.json({ error: `Wave not found: ${waveErr.message}` }, { status: 404 });

    // Fetch NDRs
    const { data: ndrs, error: ndrErr } = await supabase
      .from('ndr_ndrs').select('*')
      .eq('hub_id', hub_id).eq('wave_number', wave.wave_number);
    if (ndrErr) return Response.json({ error: ndrErr.message }, { status: 500 });
    if (!ndrs?.length) return Response.json({ error: 'No NDRs for this wave' }, { status: 404 });

    // ── Rule-based pre-processing ────────────────────────────────────────
    const fakeAttempts   = detectFakeAttempts(ndrs);
    const zoneAnomalies  = detectZoneAnomalies(ndrs);
    const classified     = classifyNdrs(ndrs, hub_id);
    const llmInput       = buildLlmSummary(hub_id, wave.wave_number, ndrs, fakeAttempts, zoneAnomalies, classified);

    // ── LLM call ─────────────────────────────────────────────────────────
    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
    const completion = await groq.chat.completions.create({
      model:       'llama-3.3-70b-versatile',
      temperature: 0.2,
      max_tokens:  4096,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user',   content: JSON.stringify(llmInput, null, 2) },
      ],
    });

    const raw     = completion.choices[0].message.content.trim();
    const cleaned = raw.replace(/^```json?\n?/, '').replace(/\n?```$/, '').trim();
    const llmResult = JSON.parse(cleaned);

    // ── Merge LLM NDR findings with rule-based classifications ───────────
    // Rule-based classification is authoritative; LLM adds evidence text
    const llmNdrMap = {};
    (llmResult.ndrs || []).forEach(n => { llmNdrMap[n.order_id] = n; });

    const mergedNdrs = classified.map(c => ({
      ...c,
      llm_evidence: llmNdrMap[c.order_id]?.evidence || c.evidence,
      rider_suggestion: llmNdrMap[c.order_id]?.rider_suggestion || '',
    }));

    // ── Save brief ───────────────────────────────────────────────────────
    const briefId = crypto.randomUUID();
    await supabase.from('ndr_briefs').insert({
      id:                    briefId,
      hub_id,
      wave_id,
      summary:               llmResult.summary,
      zone_bleeding:         llmResult.zone_findings,
      rider_fraud:           llmResult.rider_findings,
      customer_elimination:  { ndrs: llmResult.ndrs },
      total_records_analysed: ndrs.length,
    });

    // ── Save per-NDR tasks ───────────────────────────────────────────────
    const urgencyMap = { REDISPATCH: 'HIGH', HOLD: 'MEDIUM', RTO: 'HIGH' };
    const actionMap  = { REDISPATCH: 'CONFIRM_RESCHEDULE', HOLD: 'CONFIRM_RESCHEDULE', RTO: 'CONFIRM_RTO' };

    const tasks = mergedNdrs.map(c => ({
      id:          crypto.randomUUID(),
      brief_id:    briefId,
      hub_id,
      wave_id,
      action_type: actionMap[c.classification],
      entity_type: 'order',
      entity_id:   c.order_id,
      context: {
        customer_id:   c.customer_id,
        zone_name:     c.zone_name,
        rider_id:      c.rider_id,
        classification: c.classification,
        confidence:    c.confidence,
        evidence:      c.llm_evidence || c.evidence,
        rider_suggestion: c.rider_suggestion,
        reason_code:   c.reason_code,
        attempt_number: c.attempt_number,
        payment_type:  c.payment_type,
        order_value:   c.order_value,
        currency:      c.currency,
        geo_validated: c.geo_validated,
        dwell_seconds: c.dwell_seconds,
        wa_response:   c.wa_response,
        recovery_value: c.recovery_value,
      },
      urgency:          urgencyMap[c.classification],
      cost_of_inaction: c.cost_of_inaction,
      deadline:         new Date(Date.now() + 2 * 3600000).toISOString(),
      status:           'PENDING',
    }));

    // Insert in batches of 200
    for (let i = 0; i < tasks.length; i += 200) {
      await supabase.from('ndr_tasks').insert(tasks.slice(i, i + 200));
    }

    // Mark wave intelligence_run_at
    await supabase.from('ndr_waves')
      .update({ intelligence_run_at: new Date().toISOString() })
      .eq('id', wave_id);

    return Response.json({
      brief_id:    briefId,
      brief:       { ...llmResult, total_records_analysed: ndrs.length },
      tasks_count: tasks.length,
      summary: {
        REDISPATCH: classified.filter(c => c.classification === 'REDISPATCH').length,
        HOLD:       classified.filter(c => c.classification === 'HOLD').length,
        RTO:        classified.filter(c => c.classification === 'RTO').length,
      },
      preprocessed: { fakeAttempts, zoneAnomalies },
    });

  } catch (err) {
    console.error('Intelligence error:', err);
    return Response.json({ error: err.message }, { status: 500 });
  }
}
