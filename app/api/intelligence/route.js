import { supabase } from '@/lib/supabase';
import Groq from 'groq-sdk';

export const maxDuration = 60;

// ── Rule-based pre-processing ──────────────────────────────────────────────

function detectFakeAttempts(ndrs) {
  const byRider = {};
  ndrs.forEach(n => {
    if (!byRider[n.rider_id]) byRider[n.rider_id] = [];
    byRider[n.rider_id].push(n);
  });

  return Object.entries(byRider).map(([rider_id, records]) => {
    records.sort((a, b) => new Date(a.attempt_timestamp) - new Date(b.attempt_timestamp));
    const disputed = records.filter(r => r.customer_whatsapp_response === 'ATTEMPT_DISPUTED').length;
    const avgDwell = records.reduce((s, r) => s + (r.dwell_time_seconds || 0), 0) / records.length;
    const shortDwells = records.filter(r => r.dwell_time_seconds < 60).length;

    // Time gap between consecutive NDRs
    let minGapMin = Infinity;
    for (let i = 1; i < records.length; i++) {
      const gap = (new Date(records[i].attempt_timestamp) - new Date(records[i-1].attempt_timestamp)) / 60000;
      if (gap < minGapMin) minGapMin = gap;
    }

    const riderRate30 = records[0].rider_30day_ndr_rate || 0;
    const todayNdrs = records[0].rider_today_ndr_count || records.length;
    const todayTotal = records[0].rider_today_total_attempts || Math.max(todayNdrs, 1);
    const todayRate = todayTotal > 0 ? todayNdrs / todayTotal : 0;

    let confidence = 'LOW';
    if (records.length >= 4 && minGapMin < 3 && avgDwell < 60 && disputed > 0) confidence = 'HIGH';
    else if (avgDwell < 60 && todayRate > riderRate30 * 2) confidence = 'MEDIUM';

    if (confidence === 'LOW') return null;

    return {
      rider_id,
      ndr_count: records.length,
      avg_dwell: Math.round(avgDwell),
      disputed_count: disputed,
      time_gap_min: minGapMin === Infinity ? null : parseFloat(minGapMin.toFixed(1)),
      today_rate: parseFloat(todayRate.toFixed(2)),
      baseline_rate: riderRate30,
      confidence,
    };
  }).filter(Boolean);
}

function detectZoneAnomalies(ndrs) {
  const byZone = {};
  ndrs.forEach(n => {
    if (!byZone[n.zone_name]) byZone[n.zone_name] = [];
    byZone[n.zone_name].push(n);
  });

  return Object.entries(byZone).map(([zone_name, records]) => {
    const todayRate = records[0].zone_today_ndr_rate || 0;
    const baseline = records[0].zone_baseline_ndr_rate_30day || 0;
    if (todayRate <= baseline * 1.5) return null;

    const reasonCounts = {};
    records.forEach(r => { reasonCounts[r.reason_code] = (reasonCounts[r.reason_code] || 0) + 1; });
    const dominantReason = Object.entries(reasonCounts).sort((a,b) => b[1]-a[1])[0]?.[0];

    return {
      zone_name,
      today_rate: todayRate,
      baseline_rate: baseline,
      dominant_reason_code: dominantReason,
      record_count: records.length,
      uplift: parseFloat((todayRate / baseline).toFixed(2)),
    };
  }).filter(Boolean);
}

function detectHighValueCOD(ndrs) {
  return ndrs
    .filter(r => r.order_value > 500 && r.payment_type === 'COD' && r.attempt_number >= 2 && r.customer_whatsapp_response === 'NO_RESPONSE')
    .map(r => ({
      order_id: r.order_id,
      order_value: r.order_value,
      currency: r.currency,
      attempt_number: r.attempt_number,
      reason_code: r.reason_code,
      customer_id: r.customer_id,
    }));
}

function detectCustomerElimination(ndrs) {
  const do_not_attempt = [];
  const hold_and_retry = [];

  ndrs.forEach(r => {
    // Do-not-attempt criteria
    const codRefused = r.customer_cod_refusal_count >= 2 && r.attempt_number >= 2;
    const highRTO = r.customer_lifetime_rto_rate > 0.5 && r.attempt_number >= 2;
    const phoneNeverSucceeded = r.reason_code === 'PHONE_UNREACHABLE' && r.customer_address_previously_successful === false && r.attempt_number >= 2;
    const openBoxAbuse = r.customer_open_box_request_history >= 2 && r.attempt_number >= 2 && r.reason_code === 'CUSTOMER_WANTS_OPEN_BOX';

    if (codRefused || highRTO || phoneNeverSucceeded || openBoxAbuse) {
      const reason = codRefused ? `COD refusal rate ${r.customer_cod_refusal_rate}` :
                     highRTO ? `lifetime RTO rate ${r.customer_lifetime_rto_rate}` :
                     phoneNeverSucceeded ? 'phone unreachable + address never succeeded' :
                     `open-box abuse (${r.customer_open_box_request_history} requests)`;
      do_not_attempt.push({
        customer_id: r.customer_id,
        order_id: r.order_id,
        reason,
        order_value: r.order_value,
        currency: r.currency,
      });
      return;
    }

    // Hold-retry criteria
    if (r.attempt_number === 1 && r.customer_whatsapp_response === 'NO_RESPONSE' && r.customer_lifetime_rto_rate < 0.3) {
      hold_and_retry.push({
        customer_id: r.customer_id,
        order_id: r.order_id,
        reason: 'First attempt, unresponsive, low RTO history',
        retry_condition: r.reason_code === 'CUSTOMER_UNAVAILABLE_PRAYER_TIME' ? 'Retry post 1:00pm' : 'Retry with confirmed window',
      });
    }
  });

  const riderHoursSaved = (do_not_attempt.length * 0.4);
  const costAvoided = do_not_attempt.reduce((s, r) => s + (r.order_value || 0), 0) * 0.02;

  return {
    do_not_attempt: do_not_attempt.slice(0, 20),
    hold_and_retry: hold_and_retry.slice(0, 15),
    rider_hours_saved: parseFloat(riderHoursSaved.toFixed(1)),
    cost_avoided: parseFloat(costAvoided.toFixed(2)),
  };
}

// ── LLM call ───────────────────────────────────────────────────────────────

async function runGroqIntelligence(hub_id, wave_number, ndrs, preprocessed) {
  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

  const summary = {
    hub: hub_id,
    wave: wave_number,
    total_ndrs: ndrs.length,
    payment_split: {
      COD: ndrs.filter(r => r.payment_type === 'COD').length,
      PREPAID: ndrs.filter(r => r.payment_type === 'PREPAID').length,
    },
    reason_breakdown: (() => {
      const counts = {};
      ndrs.forEach(r => { counts[r.reason_code] = (counts[r.reason_code] || 0) + 1; });
      return Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,8).map(([k,v])=>({reason:k,count:v}));
    })(),
    fake_attempt_flags: preprocessed.fakeAttempts,
    zone_anomalies: preprocessed.zoneAnomalies,
    high_value_cod: preprocessed.highValueCOD.slice(0, 5),
    customer_elimination: {
      do_not_attempt_count: preprocessed.customerElimination.do_not_attempt.length,
      hold_retry_count: preprocessed.customerElimination.hold_and_retry.length,
      sample_dna: preprocessed.customerElimination.do_not_attempt.slice(0, 5),
      sample_hold: preprocessed.customerElimination.hold_and_retry.slice(0, 5),
    },
  };

  const waveTime = wave_number === 1 ? '8:00am–11:00am' : wave_number === 2 ? '1:00pm–4:00pm' : '5:00pm–8:00pm';
  const nextWave = wave_number === 1 ? 'Wave 2 at 1:00pm' : wave_number === 2 ? 'Wave 3 at 5:00pm' : 'tomorrow Wave 1';
  const market = hub_id === 'DSO' ? 'Dubai, UAE (AED, Arabic+English)' : 'Riyadh, KSA (SAR, Arabic, prayer windows apply)';

  const prompt = `You are the operations intelligence system for noon, a GCC ecommerce company.
Market: ${market}. Wave ${wave_number} (${waveTime}) just closed. Next dispatch: ${nextWave}.

Core principle: "Once an order is placed, delivery is a promise." Same-day recovery is the north star.
COD is significant — failed COD means cash lost today, not just a delayed delivery.
In KSA, Dhuhr prayer (~12:10–12:50pm) causes legitimate unavailability — do NOT treat as fraud.

Pre-processed data (rule-based, verified):
${JSON.stringify(summary, null, 2)}

Return ONLY valid JSON matching this exact schema — no markdown, no explanation:
{
  "hub": string,
  "wave_number": number,
  "wave_period": string,
  "summary": string (2-3 sentences, prescriptive, names specific IDs and numbers),
  "same_day_recovery_target": number (percentage, 0-100),
  "zone_bleeding": [{ "zone": string, "finding": string, "severity": "HIGH|MEDIUM|LOW", "root_cause": string, "action": string }],
  "rider_fraud": [{ "rider_id": string, "finding": string, "confidence": "HIGH|MEDIUM|LOW", "evidence": string, "action": string, "bench_immediately": boolean }],
  "customer_elimination": {
    "do_not_attempt": [{ "customer_id": string, "order_id": string, "reason": string, "order_value": number, "currency": string }],
    "hold_and_retry": [{ "customer_id": string, "order_id": string, "reason": string, "retry_condition": string }],
    "rider_hours_saved": number,
    "cost_avoided": number
  },
  "action_list": [{ "priority": number, "action": string, "deadline": string, "impact": string, "owner": "supervisor|phone_team|ops_manager|address_team" }]
}

Rules:
- Name specific rider IDs, customer IDs, zone names — never say "a rider" or "some customers"
- Be prescriptive (BENCH R07-DSO NOW), not descriptive (there appears to be an issue)
- Distinguish P3 prayer-time cluster as LEGITIMATE — reschedule post-1pm, do NOT flag as fraud
- action_list must have 4-8 items sorted by priority (1=most urgent)
- same_day_recovery_target: realistic % of these NDRs recoverable in next wave`;

  const completion = await groq.chat.completions.create({
    model: 'llama-3.3-70b-versatile',
    messages: [{ role: 'user', content: prompt }],
    temperature: 0.2,
    max_tokens: 4000,
  });

  const raw = completion.choices[0].message.content.trim();
  // Strip markdown fences if present
  const cleaned = raw.replace(/^```json?\n?/, '').replace(/\n?```$/, '').trim();
  return JSON.parse(cleaned);
}

// ── Task auto-generation ───────────────────────────────────────────────────

async function generateTasks(brief, wave_id, hub_id) {
  const tasks = [];
  const now = new Date();

  // Rider fraud → CONFIRM_ESCALATION CRITICAL
  (brief.rider_fraud || []).forEach(r => {
    tasks.push({
      id: crypto.randomUUID(),
      brief_id: brief.id,
      hub_id,
      wave_id,
      action_type: 'CONFIRM_ESCALATION',
      entity_type: 'rider',
      entity_id: r.rider_id,
      context: { finding: r.finding, evidence: r.evidence, confidence: r.confidence, bench_immediately: r.bench_immediately },
      urgency: 'CRITICAL',
      deadline: new Date(now.getTime() + 30 * 60000).toISOString(),
      status: 'PENDING',
    });
  });

  // Zone bleeding HIGH → CONFIRM_ESCALATION HIGH
  (brief.zone_bleeding || []).filter(z => z.severity === 'HIGH').forEach(z => {
    tasks.push({
      id: crypto.randomUUID(),
      brief_id: brief.id,
      hub_id,
      wave_id,
      action_type: 'CONFIRM_ESCALATION',
      entity_type: 'zone',
      entity_id: z.zone,
      context: { finding: z.finding, root_cause: z.root_cause, action: z.action },
      urgency: 'HIGH',
      deadline: new Date(now.getTime() + 60 * 60000).toISOString(),
      status: 'PENDING',
    });
  });

  // Do-not-attempt → CONFIRM_RTO HIGH
  (brief.customer_elimination?.do_not_attempt || []).forEach(c => {
    tasks.push({
      id: crypto.randomUUID(),
      brief_id: brief.id,
      hub_id,
      wave_id,
      action_type: 'CONFIRM_RTO',
      entity_type: 'customer',
      entity_id: c.customer_id,
      context: { order_id: c.order_id, reason: c.reason, order_value: c.order_value, currency: c.currency },
      urgency: 'HIGH',
      deadline: new Date(now.getTime() + 90 * 60000).toISOString(),
      status: 'PENDING',
    });
  });

  // Hold-retry → CONFIRM_RESCHEDULE MEDIUM
  (brief.customer_elimination?.hold_and_retry || []).forEach(c => {
    tasks.push({
      id: crypto.randomUUID(),
      brief_id: brief.id,
      hub_id,
      wave_id,
      action_type: 'CONFIRM_RESCHEDULE',
      entity_type: 'customer',
      entity_id: c.customer_id,
      context: { order_id: c.order_id, reason: c.reason, retry_condition: c.retry_condition },
      urgency: 'MEDIUM',
      deadline: new Date(now.getTime() + 120 * 60000).toISOString(),
      status: 'PENDING',
    });
  });

  // High value COD → CONFIRM_RETENTION CRITICAL
  const hvCod = brief._high_value_cod || [];
  hvCod.slice(0, 8).forEach(c => {
    tasks.push({
      id: crypto.randomUUID(),
      brief_id: brief.id,
      hub_id,
      wave_id,
      action_type: 'CONFIRM_RETENTION',
      entity_type: 'order',
      entity_id: c.order_id,
      context: { customer_id: c.customer_id, order_value: c.order_value, currency: c.currency, attempt_number: c.attempt_number, reason_code: c.reason_code },
      urgency: 'CRITICAL',
      deadline: new Date(now.getTime() + 45 * 60000).toISOString(),
      status: 'PENDING',
    });
  });

  if (tasks.length === 0) return [];

  const { error } = await supabase.from('ndr_tasks').insert(tasks);
  if (error) console.error('Task insert error:', error.message);
  return tasks;
}

// ── POST /api/intelligence ─────────────────────────────────────────────────

export async function POST(req) {
  try {
    const { hub_id, wave_id } = await req.json();
    if (!hub_id || !wave_id) return Response.json({ error: 'hub_id and wave_id required' }, { status: 400 });

    // Get wave info
    const { data: wave, error: waveErr } = await supabase
      .from('ndr_waves')
      .select('*')
      .eq('id', wave_id)
      .single();
    if (waveErr) return Response.json({ error: waveErr.message }, { status: 404 });

    // Fetch NDRs for this hub + wave
    const { data: ndrs, error: ndrErr } = await supabase
      .from('ndr_ndrs')
      .select('*')
      .eq('hub_id', hub_id)
      .eq('wave_number', wave.wave_number);
    if (ndrErr) return Response.json({ error: ndrErr.message }, { status: 500 });
    if (!ndrs?.length) return Response.json({ error: 'No NDRs found for this wave' }, { status: 404 });

    // Rule-based pre-processing
    const preprocessed = {
      fakeAttempts: detectFakeAttempts(ndrs),
      zoneAnomalies: detectZoneAnomalies(ndrs),
      highValueCOD: detectHighValueCOD(ndrs),
      customerElimination: detectCustomerElimination(ndrs),
    };

    // LLM intelligence
    const llmResult = await runGroqIntelligence(hub_id, wave.wave_number, ndrs, preprocessed);

    // Save brief
    const briefId = crypto.randomUUID();
    const briefRecord = {
      id: briefId,
      hub_id,
      wave_id,
      summary: llmResult.summary,
      zone_bleeding: llmResult.zone_bleeding,
      rider_fraud: llmResult.rider_fraud,
      customer_elimination: llmResult.customer_elimination,
      total_records_analysed: ndrs.length,
    };
    const { error: briefErr } = await supabase.from('ndr_briefs').insert(briefRecord);
    if (briefErr) console.error('Brief insert error:', briefErr.message);

    // Update wave intelligence_run_at
    await supabase.from('ndr_waves').update({ intelligence_run_at: new Date().toISOString() }).eq('id', wave_id);

    // Auto-generate tasks
    const briefWithId = { ...llmResult, id: briefId, _high_value_cod: preprocessed.highValueCOD };
    const tasks = await generateTasks(briefWithId, wave_id, hub_id);

    return Response.json({
      brief: { ...briefRecord, ...llmResult },
      tasks,
      preprocessed,
      meta: { ndrs_analysed: ndrs.length, tasks_generated: tasks.length },
    });

  } catch (err) {
    console.error('Intelligence API error:', err);
    return Response.json({ error: err.message }, { status: 500 });
  }
}
