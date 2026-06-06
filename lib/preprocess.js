import { ATTEMPT_COST, RTO_COST } from './constants';

// ── Fake attempt scoring ──────────────────────────────────────────────────
export function detectFakeAttempts(ndrs) {
  const byRider = {};
  ndrs.forEach(n => {
    (byRider[n.rider_id] = byRider[n.rider_id] || []).push(n);
  });

  return Object.entries(byRider).flatMap(([rider_id, recs]) => {
    recs.sort((a, b) => new Date(a.attempt_timestamp) - new Date(b.attempt_timestamp));

    const disputed = recs.filter(r => r.customer_whatsapp_response === 'ATTEMPT_DISPUTED').length;
    const avgDwell = recs.reduce((s, r) => s + (r.dwell_time_seconds || 0), 0) / recs.length;

    // Minimum time gap between consecutive NDRs (minutes)
    const gaps = [];
    for (let i = 1; i < recs.length; i++) {
      gaps.push(
        (new Date(recs[i].attempt_timestamp) - new Date(recs[i - 1].attempt_timestamp)) / 60000
      );
    }
    const minGap = gaps.length ? Math.min(...gaps) : Infinity;

    const riderRate30 = recs[0].rider_30day_ndr_rate || 0;
    const todayNdrs   = recs[0].rider_today_ndr_count || recs.length;
    const todayTotal  = recs[0].rider_today_total_attempts || Math.max(todayNdrs, 1);
    const todayRate   = todayTotal > 0 ? todayNdrs / todayTotal : 0;

    let confidence = null;
    if (recs.length >= 3 && minGap < 3 && avgDwell < 60 && disputed > 0) confidence = 'HIGH';
    else if (avgDwell < 60 && todayRate > riderRate30 * 2) confidence = 'MEDIUM';
    if (!confidence) return [];

    // Pending shipments: rough proxy = today_total_attempts - today_ndrs
    const pendingShipments = Math.max(0, todayTotal - todayNdrs);
    const estimatedRiskAed = pendingShipments * (avgDwell < 40 ? 25 : 15);

    return [{
      rider_id,
      ndr_count:          recs.length,
      avg_dwell:          Math.round(avgDwell),
      disputed_count:     disputed,
      time_gaps:          gaps.map(g => parseFloat(g.toFixed(1))),
      today_rate:         parseFloat(todayRate.toFixed(2)),
      baseline_rate:      riderRate30,
      confidence,
      pending_shipments_count: pendingShipments,
      estimated_risk_aed:     Math.round(estimatedRiskAed),
    }];
  });
}

// ── Zone anomaly detection ─────────────────────────────────────────────────
export function detectZoneAnomalies(ndrs) {
  const byZone = {};
  ndrs.forEach(n => {
    (byZone[n.zone_name] = byZone[n.zone_name] || []).push(n);
  });

  return Object.entries(byZone).flatMap(([zone_name, recs]) => {
    const todayRate = recs[0].zone_today_ndr_rate || 0;
    const baseline  = recs[0].zone_baseline_ndr_rate_30day || 0;
    if (todayRate <= baseline * 1.5) return [];

    const reasonCounts = {};
    recs.forEach(r => { reasonCounts[r.reason_code] = (reasonCounts[r.reason_code] || 0) + 1; });
    const dominant = Object.entries(reasonCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
    const dominantPct = Math.round((reasonCounts[dominant] || 0) / recs.length * 100);
    const riderSet = new Set(recs.map(r => r.rider_id));

    // Systemic = multiple riders, same reason, same zone
    const isSystemic = riderSet.size >= 3 && dominantPct >= 60;

    return [{
      zone_name,
      today_rate:           todayRate,
      baseline_rate:        baseline,
      uplift:               parseFloat((todayRate / baseline).toFixed(2)),
      dominant_reason_code: dominant,
      dominant_pct:         dominantPct,
      record_count:         recs.length,
      unique_riders:        riderSet.size,
      is_systemic:          isSystemic,
    }];
  });
}

// ── Per-NDR classification ─────────────────────────────────────────────────
export function classifyNdrs(ndrs, hubId) {
  const attemptCost = ATTEMPT_COST[hubId] || 22;
  const rtoCost     = RTO_COST[hubId]     || 45;

  return ndrs.map(r => {
    let classification = 'HOLD';
    let confidence     = 'MEDIUM';
    let evidence       = '';

    const waClear = r.customer_whatsapp_response &&
                    r.customer_whatsapp_response !== 'NO_RESPONSE' &&
                    r.customer_whatsapp_response !== 'ATTEMPT_DISPUTED';

    // ── RTO signals ───
    const codRefusalRTO = (r.customer_cod_refusal_rate || 0) > 0.5 && r.attempt_number >= 2;
    const lifeRTO       = (r.customer_lifetime_rto_rate || 0) > 0.5 && r.attempt_number >= 2;
    const phoneFail     = r.reason_code === 'PHONE_UNREACHABLE' &&
                         r.customer_address_previously_successful === false;
    const openBoxAbuse  = (r.customer_open_box_request_history || 0) >= 2 &&
                          r.attempt_number >= 2;
    const disputed      = r.customer_whatsapp_response === 'ATTEMPT_DISPUTED' &&
                         (r.dwell_time_seconds || 0) < 30 &&
                         r.geo_validated === false;

    if (codRefusalRTO || lifeRTO || phoneFail || openBoxAbuse || disputed) {
      classification = 'RTO';
      confidence     = 'HIGH';
      evidence = codRefusalRTO ? `COD refusal rate ${r.customer_cod_refusal_rate}` :
                 lifeRTO       ? `lifetime RTO rate ${r.customer_lifetime_rto_rate}` :
                 phoneFail     ? 'phone unreachable + address never succeeded' :
                 openBoxAbuse  ? `open-box abuse (${r.customer_open_box_request_history} requests)` :
                                 'disputed attempt, dwell <30s, geo not validated';

    // ── HOLD signals ───
    } else if (
      ['CUSTOMER_UNAVAILABLE_PRAYER_TIME','ACCESS_DENIED','BUILDING_NO_MALE_ACCESS'].includes(r.reason_code) ||
      (r.attempt_number === 1 && r.customer_whatsapp_response === 'NO_RESPONSE')
    ) {
      classification = 'HOLD';
      confidence     = r.reason_code === 'CUSTOMER_UNAVAILABLE_PRAYER_TIME' ? 'HIGH' : 'MEDIUM';
      evidence = r.reason_code === 'CUSTOMER_UNAVAILABLE_PRAYER_TIME'
        ? 'Prayer time — reschedule post-1pm'
        : r.reason_code === 'ACCESS_DENIED'
          ? 'Access denied — needs coordination'
          : r.attempt_number === 1
            ? '1st attempt, no WA response — give benefit of doubt'
            : 'Building access restriction';

    // ── REDISPATCH signals ───
    } else if (
      (r.geo_validated && (r.dwell_time_seconds || 0) > 60 && r.attempt_number < 3 && waClear) ||
      (r.customer_address_previously_successful && r.attempt_number === 1)
    ) {
      classification = 'REDISPATCH';
      confidence     = waClear ? 'HIGH' : 'MEDIUM';
      evidence = waClear
        ? `Geo ✓ · dwell ${r.dwell_time_seconds}s · WA: ${r.customer_whatsapp_response}`
        : `Address previously successful · attempt ${r.attempt_number}`;
    } else {
      // default HOLD
      evidence = `Attempt ${r.attempt_number} · ${r.reason_code}`;
    }

    const costOfInaction = (3 - r.attempt_number) * attemptCost + rtoCost;

    return {
      order_id:         r.order_id,
      customer_id:      r.customer_id,
      hub_id:           r.hub_id,
      zone_name:        r.zone_name,
      rider_id:         r.rider_id,
      classification,
      confidence,
      evidence,
      reason_code:      r.reason_code,
      attempt_number:   r.attempt_number,
      payment_type:     r.payment_type,
      order_value:      r.order_value,
      currency:         r.currency,
      cost_of_inaction: costOfInaction,
      recovery_value:   r.order_value,
      geo_validated:    r.geo_validated,
      dwell_seconds:    r.dwell_time_seconds,
      wa_response:      r.customer_whatsapp_response,
      // Keep a reference to original ID for task creation
      ndr_id:           r.id,
    };
  });
}

// ── Build LLM input summary (~800-1200 tokens) ────────────────────────────
export function buildLlmSummary(hubId, waveNumber, ndrs, fakeAttempts, zoneAnomalies, classified) {
  const total = ndrs.length;
  const reasonCounts = {};
  ndrs.forEach(r => { reasonCounts[r.reason_code] = (reasonCounts[r.reason_code] || 0) + 1; });
  const topReasons = Object.entries(reasonCounts)
    .sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([k, v]) => `${k}: ${v}`);

  const rto        = classified.filter(c => c.classification === 'RTO');
  const redispatch = classified.filter(c => c.classification === 'REDISPATCH');
  const hold       = classified.filter(c => c.classification === 'HOLD');

  const totalRecoveryValue = redispatch.reduce((s, c) => s + (c.recovery_value || 0), 0);

  return {
    hub: hubId,
    wave_number: waveNumber,
    total_ndrs: total,
    classification_summary: {
      REDISPATCH: redispatch.length,
      HOLD: hold.length,
      RTO: rto.length,
    },
    total_recovery_value: Math.round(totalRecoveryValue),
    currency: hubId === 'DSO' ? 'AED' : 'SAR',
    top_reason_codes: topReasons,
    payment_split: {
      COD: ndrs.filter(r => r.payment_type === 'COD').length,
      PREPAID: ndrs.filter(r => r.payment_type === 'PREPAID').length,
    },
    rider_fraud_flags: fakeAttempts,
    zone_anomalies: zoneAnomalies,
    rto_sample: rto.slice(0, 8).map(c => ({
      order_id: c.order_id, customer_id: c.customer_id,
      evidence: c.evidence, order_value: c.order_value,
      cost_of_inaction: c.cost_of_inaction,
    })),
    high_value_redispatch: redispatch
      .filter(c => c.order_value > 300)
      .sort((a, b) => b.order_value - a.order_value)
      .slice(0, 5)
      .map(c => ({
        order_id: c.order_id, customer_id: c.customer_id,
        order_value: c.order_value, evidence: c.evidence,
      })),
  };
}
