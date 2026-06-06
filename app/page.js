'use client';
import { useState, useEffect, useRef, useCallback } from 'react';
import { displayReason, customerName, maskedPhone, fmt, timeAgo, formatTime } from '@/lib/display';

// ── Env ───────────────────────────────────────────────────────────────────────
const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPA_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

// ── Tiny utilities ────────────────────────────────────────────────────────────
const cx = (...a) => a.filter(Boolean).join(' ');
const TODAY = new Date().toISOString().slice(0, 10);
const YESTERDAY = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

// ── Classification engine (mirrors server-side preprocess.js) ─────────────────
function classify(ndr, hubId) {
  const waClear = ndr.customer_whatsapp_response &&
    !['NO_RESPONSE', 'ATTEMPT_DISPUTED'].includes(ndr.customer_whatsapp_response);
  const codRefusal = (ndr.customer_cod_refusal_rate || 0) > 0.5 && ndr.attempt_number >= 2;
  const lifeRTO    = (ndr.customer_lifetime_rto_rate || 0) > 0.5 && ndr.attempt_number >= 2;
  const phoneFail  = ndr.reason_code === 'PHONE_UNREACHABLE' && !ndr.customer_address_previously_successful;
  const openBox    = (ndr.customer_open_box_request_history || 0) >= 2 && ndr.attempt_number >= 2;
  const disputed   = ndr.customer_whatsapp_response === 'ATTEMPT_DISPUTED' &&
    (ndr.dwell_time_seconds || 0) < 30 && !ndr.geo_validated;
  const suspicious = !ndr.customer_phone_verified && !ndr.customer_address_previously_successful &&
    ndr.customer_is_first_time_buyer && ndr.payment_type === 'COD';

  if (ndr.reason_code === 'SHIPMENT_DAMAGED') return 'GROUP3_DAMAGED';
  if (codRefusal || openBox) return 'GROUP3_NODELIVERY';
  if (lifeRTO || phoneFail || disputed) return 'GROUP3_NODELIVERY';
  if (suspicious) return 'GROUP3_SUSPICIOUS';

  if (['CUSTOMER_UNAVAILABLE_PRAYER_TIME','ACCESS_DENIED','BUILDING_NO_MALE_ACCESS'].includes(ndr.reason_code))
    return 'GROUP2_TOMORROW';
  if (ndr.reason_code === 'ADDRESS_LANDMARK_NOT_FOUND' || ndr.reason_code === 'WRONG_ADDRESS')
    return 'GROUP2_ADDRESS';
  if (ndr.reason_code === 'CUSTOMER_UNAVAILABLE_PRAYER_TIME' && ndr.attempt_number === 1)
    return 'GROUP2_TOMORROW';

  // Group 0 — reattempt now
  if (ndr.attempt_number === 1 && waClear && ndr.customer_whatsapp_response === 'ATTEMPT_CONFIRMED' &&
      ndr.geo_validated && (ndr.dwell_time_seconds || 0) > 60)
    return 'GROUP0_REATTEMPT';

  // Group 1 — send out today
  if (ndr.attempt_number <= 2) {
    if (waClear) return 'GROUP1_SENDOUT';
    if (ndr.customer_address_previously_successful && ndr.attempt_number === 1) return 'GROUP1_SENDOUT';
    const isHighVal = (ndr.order_value || 0) > 500 && ndr.payment_type === 'COD' &&
      (ndr.customer_lifetime_order_count || 0) >= 5 && ndr.customer_address_previously_successful;
    if (isHighVal) return 'GROUP1_VALIDATION_CALL';
    if (ndr.reason_code === 'BUILDING_NO_MALE_ACCESS') return 'GROUP1_FEMALE_RIDER';
    if (ndr.attempt_number === 1 &&
        (ndr.customer_whatsapp_response === 'NO_RESPONSE') &&
        (ndr.customer_lifetime_rto_rate || 0) < 0.3)
      return 'GROUP1_SENDOUT';
  }

  return 'GROUP2_TOMORROW';
}

function costOfInaction(ndr, hubId) {
  const atCost = 22;
  const rtoCost = 45;
  return (3 - (ndr.attempt_number || 1)) * atCost + rtoCost;
}

// ── Shared UI atoms ───────────────────────────────────────────────────────────
function Spinner() {
  return <span className="inline-block w-4 h-4 border-2 border-current border-t-transparent rounded-full spin" />;
}

function Dot({ live }) {
  return <span className={cx('inline-block w-2 h-2 rounded-full', live ? 'bg-emerald-400 blink' : 'bg-gray-300')} />;
}

// ── Name modal ────────────────────────────────────────────────────────────────
function NameModal({ onSave }) {
  const [v, setV] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-7 fade-down">
        <div className="w-10 h-10 rounded-xl bg-[#0a0f1e] flex items-center justify-center mb-4">
          <span className="text-white font-bold text-sm">N</span>
        </div>
        <h2 className="text-xl font-bold text-gray-900 mb-1">Welcome to NDR Ops</h2>
        <p className="text-sm text-gray-500 mb-5">Your name is used when you take action on shipments.</p>
        <input autoFocus type="text" placeholder="Your name" value={v}
          onChange={e => setV(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && v.trim() && onSave(v.trim())}
          className="w-full border border-gray-200 rounded-xl px-4 py-3 text-sm mb-3 outline-none focus:ring-2 focus:ring-[#0a0f1e]/20" />
        <button onClick={() => v.trim() && onSave(v.trim())} disabled={!v.trim()}
          className="w-full min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold disabled:opacity-40">
          Get started
        </button>
      </div>
    </div>
  );
}

// ── Toast ─────────────────────────────────────────────────────────────────────
function Toast({ message, onDone }) {
  useEffect(() => { const t = setTimeout(onDone, 2800); return () => clearTimeout(t); }, []);
  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 toast">
      <div className="bg-[#10b981] text-white text-sm font-medium px-5 py-3 rounded-full shadow-lg">
        {message}
      </div>
    </div>
  );
}

// ── Confirm dialog ────────────────────────────────────────────────────────────
function ConfirmSheet({ title, body, confirmLabel = 'Confirm', onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 fade-up">
        <h3 className="text-base font-bold text-gray-900 mb-2">{title}</h3>
        {body && <p className="text-sm text-gray-600 mb-5 leading-relaxed">{body}</p>}
        <div className="flex gap-2">
          <button onClick={onConfirm} className="flex-1 min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold">{confirmLabel}</button>
          <button onClick={onCancel}  className="flex-1 min-h-[44px] bg-gray-100 text-gray-700 rounded-xl text-sm font-medium">Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ── Message preview sheet ─────────────────────────────────────────────────────
function MessageSheet({ title, message, onSend, onCancel }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 fade-up">
        <h3 className="text-base font-bold text-gray-900 mb-3">{title}</h3>
        <div className="bg-gray-50 rounded-xl p-4 text-sm text-gray-700 leading-relaxed mb-5 italic">"{message}"</div>
        <div className="flex gap-2">
          <button onClick={onSend}   className="flex-1 min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold">Send message</button>
          <button onClick={onCancel} className="flex-1 min-h-[44px] bg-gray-100 text-gray-700 rounded-xl text-sm font-medium">Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ── RIDER ALERT BANNER ────────────────────────────────────────────────────────
function RiderAlertBanner({ alert, hubId, waveId, userName, onFreezeComplete }) {
  const [expanded,   setExpanded]   = useState(true);
  const [sheet,      setSheet]      = useState(null); // 'warn'|'freeze'|'return'|null
  const [confirm,    setConfirm]    = useState(null);
  const [done,       setDone]       = useState({});
  const [loading,    setLoading]    = useState(null);

  async function supervisorAction(action) {
    setLoading(action);
    try {
      const res = await fetch('/api/supervisor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, rider_id: alert.rider_id, hub_id: hubId, wave_id: waveId, actioned_by: userName }),
      });
      const d = await res.json();
      setDone(p => ({ ...p, [action]: d }));
      if (action === 'FREEZE_SHIPMENTS') onFreezeComplete && onFreezeComplete(d.frozen_orders || []);
    } finally { setLoading(null); setSheet(null); setConfirm(null); }
  }

  const allDone = done.SEND_WARNING && done.FREEZE_SHIPMENTS && done.REQUEST_RETURN;

  if (allDone) {
    return (
      <div className="bg-gray-100 border-b border-gray-200 px-4 py-2.5">
        <div className="max-w-4xl mx-auto text-sm text-gray-500">
          ✓ {alert.rider_name} messaged · Deliveries frozen · Return requested
        </div>
      </div>
    );
  }

  return (
    <>
      <div className={cx('border-b', expanded ? 'bg-red-600' : 'bg-red-600 cursor-pointer')}
        style={!expanded ? { cursor: 'pointer' } : {}}>
        <div className="max-w-4xl mx-auto px-4 py-3">
          {!expanded ? (
            <button onClick={() => setExpanded(true)} className="w-full flex items-center gap-2 text-left">
              <span className="text-white text-sm font-semibold">⚠ Something looks wrong — Rider {alert.rider_name}</span>
              <span className="text-white/60 text-xs ml-auto">Tap to expand</span>
            </button>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="text-white">
                  <p className="font-bold text-base mb-1">Rider {alert.rider_name} ({alert.rider_id})</p>
                  <p className="text-sm text-red-100 leading-relaxed">
                    Marked {alert.ndr_count} deliveries as failed in 8 minutes.<br />
                    Each visit lasted under 30 seconds.<br />
                    {alert.disputed_count} customers say he didn't actually come.<br />
                    He still has <strong>{alert.pending_shipments} shipments</strong> to deliver today.<br />
                    Estimated impact if not actioned: <strong>AED {alert.estimated_risk_aed}</strong>
                  </p>
                </div>
                <button onClick={() => setExpanded(false)} className="text-white/60 hover:text-white text-lg leading-none mt-0.5">−</button>
              </div>

              <div className="space-y-2">
                {/* Warn */}
                <button
                  onClick={() => done.SEND_WARNING ? null : setSheet('warn')}
                  disabled={!!loading}
                  className={cx('w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors',
                    done.SEND_WARNING ? 'bg-white/20 text-white cursor-default' : 'bg-white text-red-700 hover:bg-red-50'
                  )}>
                  {loading === 'SEND_WARNING' ? <Spinner /> : done.SEND_WARNING ? '✓ Message sent to ' + alert.rider_name : 'Message ' + alert.rider_name + ' on WhatsApp'}
                </button>

                {/* Freeze */}
                <button
                  onClick={() => done.FREEZE_SHIPMENTS ? null : setConfirm('freeze')}
                  disabled={!!loading}
                  className={cx('w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors',
                    done.FREEZE_SHIPMENTS ? 'bg-white/20 text-white cursor-default' : 'bg-red-800 text-white hover:bg-red-900'
                  )}>
                  {loading === 'FREEZE_SHIPMENTS' ? <Spinner /> :
                    done.FREEZE_SHIPMENTS ? `✓ ${alert.pending_shipments} shipments moved to reassignment queue` :
                    `Stop his remaining ${alert.pending_shipments} deliveries`}
                </button>

                {/* Return */}
                <button
                  onClick={() => done.REQUEST_RETURN ? null : setSheet('return')}
                  disabled={!!loading}
                  className={cx('w-full min-h-[44px] rounded-xl text-sm font-semibold flex items-center justify-center gap-2 transition-colors',
                    done.REQUEST_RETURN ? 'bg-white/20 text-white cursor-default' : 'bg-red-700/50 text-white hover:bg-red-700/70'
                  )}>
                  {loading === 'REQUEST_RETURN' ? <Spinner /> : done.REQUEST_RETURN ? '✓ Return requested' : 'Ask him to return to hub'}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {sheet === 'warn' && (
        <MessageSheet
          title={`Message ${alert.rider_name} on WhatsApp`}
          message={`Hi ${alert.rider_name}, please make sure each delivery attempt is properly completed before marking it. Our team is checking today's routes.`}
          onSend={() => supervisorAction('SEND_WARNING')}
          onCancel={() => setSheet(null)}
        />
      )}
      {sheet === 'return' && (
        <MessageSheet
          title="Ask rider to return to hub"
          message={`Please finish your current delivery and come back to the hub for a check-in.`}
          onSend={() => supervisorAction('REQUEST_RETURN')}
          onCancel={() => setSheet(null)}
        />
      )}
      {confirm === 'freeze' && (
        <ConfirmSheet
          title={`Stop ${alert.rider_name}'s remaining ${alert.pending_shipments} deliveries?`}
          body={`${alert.rider_name}'s ${alert.pending_shipments} remaining shipments will be moved back to the dispatch pool for reassignment. They'll appear in your attention queue.`}
          confirmLabel="Confirm — stop deliveries"
          onConfirm={() => supervisorAction('FREEZE_SHIPMENTS')}
          onCancel={() => setConfirm(null)}
        />
      )}
    </>
  );
}

// ── ZONE ALERT BANNER ─────────────────────────────────────────────────────────
function ZoneAlertBanner({ alert, onViewShipments }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <div className="bg-amber-500 border-b border-amber-600">
      <div className="max-w-4xl mx-auto px-4 py-3 flex items-start gap-3">
        <span className="text-white text-lg leading-none mt-0.5">📍</span>
        <div className="flex-1">
          <p className="text-white text-sm font-semibold">
            Problem in {alert.zone} — {alert.dominant_pct}% can't find addresses
          </p>
          <p className="text-white/80 text-xs mt-0.5">
            {alert.unique_riders} riders affected · {alert.affected_shipments} shipments · New building not in our maps
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button onClick={onViewShipments}
            className="text-xs text-white font-medium bg-white/20 rounded-lg px-3 py-1.5 min-h-[36px] hover:bg-white/30">
            View affected
          </button>
          <button onClick={() => setDismissed(true)} className="text-white/60 hover:text-white text-xl leading-none">×</button>
        </div>
      </div>
    </div>
  );
}

// ── PRAYER TIME BANNER ────────────────────────────────────────────────────────
function PrayerBanner({ event }) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;
  return (
    <div className="bg-amber-100 border-b border-amber-300">
      <div className="max-w-4xl mx-auto px-4 py-2.5 flex items-center gap-2">
        <span className="text-amber-600 text-sm">⚠</span>
        <p className="text-amber-800 text-sm flex-1">
          Prayer window in {event.minutes_until} mins — {event.prayer === 'Dhuhr' ? '12:00–1:00pm' : '3:30–4:30pm'} Riyadh.
          Consider pausing new Riyadh assignments.
        </p>
        <button onClick={() => setDismissed(true)} className="text-amber-500 hover:text-amber-700 text-lg leading-none ml-2">×</button>
      </div>
    </div>
  );
}

// ── SECTION 0 — YESTERDAY ─────────────────────────────────────────────────────
function YesterdaySection({ hubId }) {
  const [open, setOpen] = useState(false);
  // Static demo data — derived from P28-P33
  const DATA = {
    DSO: {
      carryover: 3, flaggedRider: 'R07-DSO',
      persistentZone: 'Dubai Silicon Oasis', persistentCount: 12,
      delivered: 847, sent: 1190, recovered: 156, cancelled: 28, saved: 18400,
    },
    RUH: {
      carryover: 2, flaggedRider: null,
      persistentZone: 'Al Suwaidi', persistentCount: 12,
      delivered: 681, sent: 920, recovered: 128, cancelled: 22, saved: 14200,
    },
  };
  const d = DATA[hubId] || DATA.DSO;
  const rate = Math.round(d.delivered / d.sent * 100);
  const currency = hubId === 'DSO' ? 'AED' : 'SAR';

  const summary = [
    d.carryover > 0 && `${d.carryover} unresolved`,
    d.flaggedRider && `${d.flaggedRider} flagged`,
    d.persistentZone && `${d.persistentZone} ongoing`,
    `Recovery: ${rate}%`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-4">
      <button onClick={() => setOpen(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3.5 text-left min-h-[52px]">
        <div>
          <span className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Yesterday</span>
          <p className="text-sm text-gray-600 mt-0.5">{summary}</p>
        </div>
        <span className="text-gray-400 text-xs ml-3">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="border-t border-gray-100 px-4 pb-4 space-y-4 fade-down">
          {d.carryover > 0 && (
            <div className="pt-3">
              <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Carrying forward ({d.carryover})</div>
              {Array.from({ length: d.carryover }).map((_, i) => (
                <div key={i} className="flex items-center justify-between py-2.5 border-b border-gray-50 last:border-0">
                  <span className="text-sm text-gray-700">Shipment from yesterday</span>
                  <span className="text-xs text-amber-600 font-medium">In today's queue</span>
                </div>
              ))}
            </div>
          )}

          {d.flaggedRider && (
            <div className="pt-1">
              <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Flagged riders</div>
              <div className="bg-red-50 rounded-xl border border-red-200 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="inline-block w-2 h-2 rounded-full bg-red-500" />
                  <span className="text-sm font-semibold text-gray-900">{d.flaggedRider} — do not assign today</span>
                </div>
                <p className="text-xs text-gray-500 mt-1 ml-4">Fake attempt pattern detected yesterday. Under review.</p>
              </div>
            </div>
          )}

          <div>
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Persistent areas</div>
            <div className="bg-amber-50 rounded-xl border border-amber-200 px-4 py-3">
              <div className="text-sm font-semibold text-gray-900">{d.persistentZone} — address mapping issue ongoing</div>
              <p className="text-xs text-gray-500 mt-1">Started yesterday. {d.persistentCount} affected shipments. Address team notified.</p>
            </div>
          </div>

          <div className="border-t border-gray-100 pt-3">
            <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Yesterday's results</div>
            <div className="grid grid-cols-2 gap-2 text-sm">
              <div><span className="text-gray-500">Delivered</span> <span className="font-semibold text-gray-900 ml-1">{d.delivered} of {d.sent}</span></div>
              <div><span className="text-gray-500">Recovered same-day</span> <span className="font-semibold text-success ml-1">{d.recovered}</span></div>
              <div><span className="text-gray-500">Cancelled</span> <span className="font-semibold text-gray-900 ml-1">{d.cancelled}</span></div>
              <div><span className="text-gray-500">Cost saved</span> <span className="font-semibold text-success ml-1">{currency} {d.saved.toLocaleString()}</span></div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── SECTION 1 — TODAY OVERVIEW ────────────────────────────────────────────────
function TodayOverview({ hubId, userName, waves, onScrollToQueue }) {
  const todayWaves = waves.filter(w => w.hub_id === hubId && w.wave_date === TODAY);
  const activeWave = todayWaves.find(w => w.status === 'ACTIVE');
  const closedWave = todayWaves.find(w => w.status === 'CLOSED');
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const currency = hubId === 'DSO' ? 'AED' : 'SAR';
  // Static numbers derived from wave counts + patterns
  const W1 = hubId==='DSO'
    ? { sent:950, delivered:872, back:78, attention:12 }
    : { sent:780, delivered:694, back:86, attention:14 };
  const W2 = hubId==='DSO'
    ? { out:1050, reattempting:3 }
    : { out:820, reattempting:2 };

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-4">
      {/* Greeting */}
      <div className="px-4 pt-4 pb-3 border-b border-gray-100">
        <h1 className="text-base font-bold text-gray-900">{greeting}{userName ? `, ${userName.split(' ')[0]}` : ''}.</h1>
        <p className="text-sm text-gray-500">
          {hubId === 'DSO' ? 'Dubai South' : 'Riyadh Central'} ·{' '}
          {new Date().toLocaleDateString('en-GB', { weekday:'long', day:'numeric', month:'long', year:'numeric' })}
        </p>
      </div>

      {/* Wave rows */}
      <div className="divide-y divide-gray-50">
        {/* Wave 1 — closed */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm font-semibold text-gray-900">Wave 1</span>
            <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">Closed 11:00am</span>
          </div>
          <div className="flex items-baseline gap-3 text-sm text-gray-600 flex-wrap">
            <span>{W1.sent} sent out</span>
            <span className="text-success font-medium">✓ {W1.delivered} delivered</span>
            <span className="text-gray-500">↩ {W1.back} came back</span>
            <button onClick={onScrollToQueue}
              className="text-[#0a0f1e] font-semibold underline-offset-2 hover:underline ml-auto">
              {W1.attention} need your attention →
            </button>
          </div>
        </div>

        {/* Wave 2 — active */}
        <div className="px-4 py-3.5 bg-emerald-50/40">
          <div className="flex items-center justify-between mb-1">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold text-gray-900">Wave 2</span>
              <Dot live />
              <span className="text-xs text-emerald-600 font-medium">Active until 4:00pm</span>
            </div>
          </div>
          <div className="text-sm text-gray-600">
            {W2.out} out with riders now
            {W2.reattempting > 0 && (
              <span className="text-emerald-600 font-medium ml-2">
                · ↻ {W2.reattempting} being reattempted on same route
              </span>
            )}
          </div>
        </div>

        {/* Wave 3 — pending */}
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between mb-1">
            <span className="text-sm font-semibold text-gray-900">Wave 3</span>
            <span className="text-xs text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">Starts 5:00pm</span>
          </div>
          <div className="text-sm text-gray-500">
            Not started yet · 📦 ~{hubId==='DSO'?180:140} fresh shipments arriving from mother hub
          </div>
        </div>
      </div>

      {/* Summary bar */}
      <div className="px-4 py-3 bg-gray-50 border-t border-gray-100 flex items-center justify-between flex-wrap gap-2">
        <span className="text-sm text-gray-600">
          Today: <span className="font-semibold text-gray-900">{W1.delivered} delivered</span> of {W1.sent} sent ({Math.round(W1.delivered/W1.sent*100)}%)
        </span>
        <span className="text-sm font-semibold text-[#0a0f1e]">
          Still recoverable: {fmt(hubId==='DSO'?2800:2200, currency)}
        </span>
      </div>
    </div>
  );
}

// ── ATTENTION QUEUE CARD ──────────────────────────────────────────────────────
function ShipmentCard({ ndr, hubId, userName, group, highlighted, onActioned, onToast }) {
  const [gone,         setGone]         = useState(false);
  const [loading,      setLoading]      = useState(false);
  const [showOverride, setShowOverride] = useState(false);
  const [overrideReason, setOverrideR] = useState('');
  const [sheet,        setSheet]        = useState(null);
  const [frozen,       setFrozen]       = useState(false);

  const cName   = customerName(ndr.customer_id);
  const phone   = maskedPhone(ndr.customer_id, hubId);
  const currency = hubId === 'DSO' ? 'AED' : 'SAR';
  const reason  = displayReason(ndr.reason_code);
  const cost    = costOfInaction(ndr, hubId);

  // Attempt history sentence
  const attemptSentence = ndr.attempt_number === 1 ? 'Tried once before.' :
    ndr.attempt_number === 2 ? 'Tried twice before.' : `Tried ${ndr.attempt_number} times before.`;

  const waText = {
    ATTEMPT_CONFIRMED:     'Customer replied — available',
    ATTEMPT_DISPUTED:      'Customer says rider didn\'t come',
    REQUESTED_RESCHEDULE:  'Customer asked to reschedule',
    NO_RESPONSE:           null,
  }[ndr.customer_whatsapp_response];

  const timeContext = ndr.customer_whatsapp_response === 'ATTEMPT_CONFIRMED'
    ? `Customer confirmed available. Act before next dispatch.`
    : ndr.attempt_number >= 2 && group === 'GROUP1_SENDOUT'
      ? `You have until Wave 3 (5pm) to act.`
      : null;

  async function act(status, label, note) {
    setLoading(true);
    try {
      await fetch('/api/tasks', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_id: ndr.task_id || ndr.id, status, actioned_by: userName }),
      });
      setGone(true);
      onActioned(status, ndr.order_value || 0);
      onToast(note || `✓ ${label}`);
    } finally { setLoading(false); }
  }

  async function actValidate(action, label, note) {
    setLoading(true);
    try {
      await fetch('/api/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_id: ndr.task_id || ndr.id, hub_id: hubId, action, actioned_by: userName }),
      });
      if (action === 'REOPEN_ROUTE') {
        setSheet(null);
        onToast('✓ Added to active route. Rider notified.');
        // Move to group 0 by flagging
        setGone(true);
        onActioned('REATTEMPT', ndr.order_value || 0);
      } else {
        setGone(true);
        onActioned(action, ndr.order_value || 0);
        onToast(note || `✓ ${label}`);
      }
    } finally { setLoading(false); }
  }

  if (gone) return null;

  const borderColor = highlighted ? 'border-amber-400 border-2' :
    group === 'GROUP0_REATTEMPT' ? 'border-emerald-200' :
    group.startsWith('GROUP3') ? 'border-red-100' :
    group === 'GROUP2_TOMORROW' || group === 'GROUP2_ADDRESS' ? 'border-amber-100' : 'border-gray-100';

  const bgColor = group === 'GROUP0_REATTEMPT' ? 'bg-emerald-50' :
    group.startsWith('GROUP3') ? 'bg-red-50' :
    group === 'GROUP2_TOMORROW' || group === 'GROUP2_ADDRESS' ? 'bg-amber-50/50' : 'bg-white';

  return (
    <>
      <div className={cx('rounded-xl border shadow-sm overflow-hidden mb-3 fade-up', borderColor, bgColor)}>
        {/* Header */}
        <div className="px-4 pt-4 pb-3">
          <div className="flex items-start justify-between gap-2 mb-0.5">
            <div>
              <span className="text-[15px] font-semibold text-gray-900">{cName}</span>
              {ndr.order_value > 500 && (
                <span className="ml-2 text-xs font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded-full">
                  {fmt(ndr.order_value, currency)}
                </span>
              )}
            </div>
            <a href={`tel:${phone.full}`}
              className="flex items-center gap-1 text-xs text-[#0a0f1e] font-medium bg-gray-100 hover:bg-gray-200 rounded-lg px-2.5 py-1.5 min-h-[36px] whitespace-nowrap shrink-0">
              {phone.display} 📞
            </a>
          </div>
          <div className="text-xs text-gray-500">{ndr.zone_name} · {attemptSentence}</div>
        </div>

        <div className="h-px bg-gray-100" />

        {/* Situation */}
        <div className="px-4 py-3.5 space-y-2">
          <div>
            <p className="text-[15px] text-gray-700 leading-relaxed">
              {group === 'GROUP0_REATTEMPT'
                ? `Rider tried earlier. Customer confirmed they're home now.`
                : group === 'GROUP1_FEMALE_RIDER'
                  ? `Rider couldn't enter the building. Requires female rider.`
                  : group === 'GROUP1_VALIDATION_CALL'
                    ? `Rider tried at ${formatTime(ndr.attempt_timestamp)}. Customer was not home. ${ndr.customer_lifetime_order_count} previous deliveries here.`
                    : group === 'GROUP2_ADDRESS'
                      ? `Rider couldn't find the address. New building — not in our maps yet. Address team has been notified.`
                      : group === 'GROUP3_DAMAGED'
                        ? `Item arrived damaged. Customer rejected it.${ndr.photo_proof_uploaded?' Photo taken by rider.':''}`
                        : group === 'GROUP3_SUSPICIOUS'
                          ? `Couldn't reach customer. New address — never delivered here before. First order — high value — cash on delivery.`
                          : group === 'GROUP3_NODELIVERY' && ndr.reason_code === 'CUSTOMER_REFUSED_COD'
                            ? `Customer refused to pay at the door. Has refused payment ${ndr.customer_cod_refusal_count} times before. This order cannot be delivered.`
                            : group === 'GROUP3_NODELIVERY' && ndr.reason_code === 'CUSTOMER_WANTS_OPEN_BOX'
                              ? `Customer wants to inspect before paying. Tried twice. Not possible per policy.`
                              : `Rider tried at ${formatTime(ndr.attempt_timestamp)}. ${reason}.`
              }
            </p>
            {waText && (
              <p className="text-sm text-gray-600 mt-1.5">{waText}.</p>
            )}
          </div>

          {/* Validation call hint */}
          {group === 'GROUP1_VALIDATION_CALL' && (
            <p className="text-sm text-[#0a0f1e] font-medium">
              Worth a quick call to confirm?
            </p>
          )}

          {timeContext && (
            <p className="text-sm text-gray-400">{timeContext}</p>
          )}

          {cost > 0 && !group.startsWith('GROUP3') && group !== 'GROUP0_REATTEMPT' && (
            <p className="text-xs text-gray-400">
              If missed: costs {currency} {cost} more
            </p>
          )}
        </div>

        <div className="h-px bg-gray-100" />

        {/* Actions */}
        <div className="px-4 py-3.5">
          {!showOverride && (
            <>
              {group === 'GROUP0_REATTEMPT' && (
                <div className="flex items-center gap-2 text-sm text-emerald-700 font-medium py-1">
                  <span>↻</span>
                  <span>Rider {ndr.rider_id?.split('-')[0]} is attempting again now</span>
                </div>
              )}

              {group === 'GROUP1_SENDOUT' && (
                <div className="flex gap-2">
                  <button onClick={() => act('CONFIRMED', 'Added to dispatch pool', '✓ Added to dispatch pool. Rider assigned automatically.')}
                    disabled={loading}
                    className="flex-1 min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60">
                    {loading ? <Spinner /> : 'Send out again'}
                  </button>
                  <button onClick={() => actValidate('SCHEDULE_TOMORROW', 'Confirmed for tomorrow')}
                    disabled={loading}
                    className="flex-1 min-h-[44px] bg-gray-100 text-gray-700 rounded-xl text-sm font-medium disabled:opacity-60">
                    Try tomorrow
                  </button>
                </div>
              )}

              {group === 'GROUP1_VALIDATION_CALL' && (
                <div className="space-y-2">
                  <p className="text-xs text-gray-500 mb-2">After your call:</p>
                  <button onClick={() => actValidate('REOPEN_ROUTE', 'Reopened in route', '✓ Added to active route. Rider notified.')}
                    disabled={loading}
                    className="w-full min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
                    {loading ? <Spinner /> : 'Available — reopen in route'}
                  </button>
                  <button onClick={() => act('CONFIRMED', 'Scheduled for today later')}
                    disabled={loading}
                    className="w-full min-h-[44px] bg-gray-100 text-gray-700 rounded-xl text-sm font-medium disabled:opacity-60">
                    Not available — try today later
                  </button>
                  <button onClick={() => actValidate('SCHEDULE_TOMORROW', 'Confirmed for tomorrow')}
                    disabled={loading}
                    className="w-full min-h-[44px] bg-gray-50 text-gray-500 rounded-xl text-sm font-medium disabled:opacity-60">
                    Try tomorrow
                  </button>
                </div>
              )}

              {group === 'GROUP1_FEMALE_RIDER' && (
                <div className="flex gap-2">
                  <button onClick={() => act('CONFIRMED', 'Female rider assigned', '✓ Added to dispatch pool — female rider flag set.')}
                    disabled={loading}
                    className="flex-1 min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold disabled:opacity-60">
                    {loading ? <Spinner /> : 'Send again — female rider'}
                  </button>
                  <button onClick={() => actValidate('SCHEDULE_TOMORROW', 'Confirmed for tomorrow')}
                    disabled={loading}
                    className="flex-1 min-h-[44px] bg-gray-100 text-gray-700 rounded-xl text-sm font-medium">
                    Try tomorrow
                  </button>
                </div>
              )}

              {(group === 'GROUP2_TOMORROW' || group === 'GROUP2_ADDRESS') && (
                <button onClick={() => act('CONFIRMED', 'Confirmed for tomorrow', '✓ Confirmed for tomorrow\'s first dispatch.')}
                  disabled={loading}
                  className="w-full min-h-[44px] bg-[#0a0f1e] text-white rounded-xl text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
                  {loading ? <Spinner /> : 'Confirm — try tomorrow'}
                </button>
              )}

              {group === 'GROUP3_NODELIVERY' && (
                <button onClick={() => act('CONFIRMED', 'Cancel and return to seller', '✓ Marked for return to seller.')}
                  disabled={loading}
                  className="w-full min-h-[44px] bg-red-600 text-white rounded-xl text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
                  {loading ? <Spinner /> : 'Cancel and return to seller'}
                </button>
              )}

              {group === 'GROUP3_DAMAGED' && (
                <button onClick={() => act('CONFIRMED', 'Damaged item reported', '✓ Damaged item reported. Returns team notified.')}
                  disabled={loading}
                  className="w-full min-h-[44px] bg-red-600 text-white rounded-xl text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
                  {loading ? <Spinner /> : 'Report damaged item'}
                </button>
              )}

              {group === 'GROUP3_SUSPICIOUS' && (
                <button onClick={() => act('CONFIRMED', 'Suspicious order flagged', '✓ Flagged for fraud review.')}
                  disabled={loading}
                  className="w-full min-h-[44px] bg-red-600 text-white rounded-xl text-sm font-semibold disabled:opacity-60 flex items-center justify-center gap-2">
                  {loading ? <Spinner /> : 'Flag suspicious order'}
                </button>
              )}

              {group !== 'GROUP0_REATTEMPT' && (
                <button onClick={() => setShowOverride(true)}
                  className="mt-2 text-xs text-gray-400 hover:text-gray-600 w-full text-center">
                  Override decision ›
                </button>
              )}
            </>
          )}

          {showOverride && (
            <div className="space-y-2 fade-down">
              <p className="text-sm text-gray-600 font-medium">Why are you changing this?</p>
              <textarea
                autoFocus
                rows={2}
                placeholder="Enter reason for override…"
                value={overrideReason}
                onChange={e => setOverrideR(e.target.value)}
                className="w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-gray-200 resize-none"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => overrideReason.trim() && act('OVERRIDDEN', 'Override confirmed')}
                  disabled={!overrideReason.trim() || loading}
                  className="flex-1 min-h-[44px] bg-amber-500 text-white rounded-xl text-sm font-semibold disabled:opacity-40 flex items-center justify-center gap-2">
                  {loading ? <Spinner /> : 'Confirm override'}
                </button>
                <button onClick={() => setShowOverride(false)}
                  className="px-4 min-h-[44px] bg-gray-100 text-gray-600 rounded-xl text-sm">
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

// ── SECTION 2 — ATTENTION QUEUE ───────────────────────────────────────────────
function AttentionQueue({ hubId, waveId, userName, frozenOrders, highlightZone, onCountChange }) {
  const [tasks,      setTasks]      = useState([]);
  const [loading,    setLoading]    = useState(true);
  const [running,    setRunning]    = useState(false);
  const [error,      setError]      = useState(null);
  const [saved,      setSaved]      = useState(0);
  const [done,       setDone]       = useState(0);
  const [toast,      setToast]      = useState(null);
  const currency = hubId === 'DSO' ? 'AED' : 'SAR';

  // Load tasks (from ndr_tasks if they exist, else build from ndr_ndrs)
  useEffect(() => { loadQueue(); }, [hubId, waveId]);

  // When frozen orders come in, refresh
  useEffect(() => {
    if (frozenOrders?.length > 0) loadQueue();
  }, [frozenOrders?.length]);

  async function loadQueue() {
    setLoading(true);
    try {
      // Try tasks API first
      const tRes = await fetch(`/api/tasks?hub_id=${hubId}${waveId?`&wave_id=${waveId}`:''}&status=PENDING`);
      const tData = await tRes.json();
      if (tData.tasks?.length > 0) {
        setTasks(tData.tasks.map(t => ({
          ...t,
          // Flatten context fields for display
          ...t.context,
          task_id: t.id,
          id: t.id,
          order_id: t.entity_id,
        })));
        setLoading(false);
        return;
      }

      // Fallback: fetch NDRs directly and classify client-side
      const { data: waveRows } = await supaFetch(`ndr_waves?hub_id=eq.${hubId}&wave_date=eq.${TODAY}&wave_number=eq.1`);
      const wId = waveId || waveRows?.[0]?.id;
      if (!wId) { setLoading(false); return; }

      const { data: ndrs } = await supaFetch(
        `ndr_ndrs?hub_id=eq.${hubId}&wave_number=eq.1&attempt_timestamp=gte.${TODAY}T00:00:00Z&limit=200`
      );
      if (!ndrs?.length) { setLoading(false); return; }

      // Build synthetic task objects
      const synthetic = ndrs.slice(0, 120).map(n => {
        const grp = classify(n, hubId);
        const cost = costOfInaction(n, hubId);
        return { ...n, task_id: n.id, group: grp, cost_of_inaction: cost,
          classification: grp, wave_number: 1 };
      });
      setTasks(synthetic);
    } catch (e) {
      setError(e.message);
    } finally { setLoading(false); }
  }

  async function runAI() {
    if (!waveId) return;
    setRunning(true); setError(null);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hub_id: hubId, wave_id: waveId }),
      });
      if (!res.ok) throw new Error((await res.json()).error);
      await loadQueue();
    } catch (e) { setError(e.message); }
    finally { setRunning(false); }
  }

  function onActioned(status, value) {
    setDone(p => p + 1);
    if (['CONFIRMED','REATTEMPT'].includes(status)) setSaved(p => p + (value || 0));
    onCountChange && onCountChange();
  }

  // Group tasks
  const groupMap = {};
  tasks.forEach(t => {
    const grp = t.group || t.context?.classification || classify(t, hubId);
    t._group = grp;
    (groupMap[grp] = groupMap[grp] || []).push(t);
  });

  const g0 = [...(groupMap['GROUP0_REATTEMPT'] || [])];
  const g1 = [
    ...(groupMap['GROUP1_SENDOUT'] || []),
    ...(groupMap['GROUP1_VALIDATION_CALL'] || []),
    ...(groupMap['GROUP1_FEMALE_RIDER'] || []),
  ].sort((a, b) => (b.cost_of_inaction || 0) - (a.cost_of_inaction || 0));
  const g2 = [...(groupMap['GROUP2_TOMORROW'] || []), ...(groupMap['GROUP2_ADDRESS'] || [])];
  const g3 = [
    ...(groupMap['GROUP3_NODELIVERY'] || []),
    ...(groupMap['GROUP3_DAMAGED'] || []),
    ...(groupMap['GROUP3_SUSPICIOUS'] || []),
  ];

  const total   = tasks.length;
  const pending = total - done;
  const recoverable = g1.reduce((s, t) => s + (t.order_value || 0), 0);
  const stillOpen = Math.max(0, recoverable - saved);

  useEffect(() => { onCountChange && onCountChange(pending); }, [pending]);

  const SectionHeader = ({ label, count, note, color = 'gray' }) => (
    <div className={cx(
      'flex items-center justify-between px-4 py-3 rounded-xl mb-3 border',
      color === 'green'  ? 'bg-emerald-50 border-emerald-200' :
      color === 'amber'  ? 'bg-amber-50 border-amber-200' :
      color === 'red'    ? 'bg-red-50 border-red-200' :
                           'bg-gray-50 border-gray-200'
    )}>
      <div>
        <span className="text-sm font-bold text-gray-900">{label}</span>
        {count > 0 && <span className={cx('ml-2 text-xs font-semibold px-2 py-0.5 rounded-full',
          color==='green'?'bg-emerald-200 text-emerald-800':
          color==='amber'?'bg-amber-200 text-amber-800':
          color==='red'  ?'bg-red-200 text-red-800':'bg-gray-200 text-gray-700'
        )}>{count}</span>}
      </div>
      {note && <p className="text-xs text-gray-500 max-w-[55%] text-right">{note}</p>}
    </div>
  );

  return (
    <div>
      {/* Queue header */}
      <div className="flex items-start justify-between mb-4 gap-3">
        <div>
          <h2 className="text-base font-bold text-gray-900">
            Shipments that need your attention
            {pending > 0 && <span className="ml-2 text-sm font-semibold text-gray-500">({pending})</span>}
          </h2>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            {saved > 0 && (
              <span className="text-sm text-success font-semibold">
                Saved so far: {fmt(Math.round(saved), currency)}
              </span>
            )}
            {stillOpen > 0 && (
              <span className="text-sm text-gray-500">
                Still recoverable: {fmt(Math.round(stillOpen), currency)}
              </span>
            )}
          </div>
        </div>
        <button onClick={runAI} disabled={running || !waveId}
          className="shrink-0 text-xs font-medium text-[#0a0f1e] bg-white border border-gray-200 rounded-lg px-3 py-2 min-h-[36px] hover:bg-gray-50 disabled:opacity-40 flex items-center gap-1.5">
          {running ? <><Spinner /> Analysing…</> : '✦ Run AI'}
        </button>
      </div>
      {error && <p className="text-xs text-red-600 mb-3">{error}</p>}

      {loading ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : total === 0 ? (
        <div className="bg-white rounded-xl p-8 text-center shadow-sm">
          <div className="text-3xl mb-2">✓</div>
          <div className="text-base font-bold text-success">All done{userName ? `, ${userName.split(' ')[0]}` : ''}.</div>
          <div className="mt-3 text-sm text-gray-500 space-y-0.5">
            <p>Saved by acting: {fmt(Math.round(saved), currency)}</p>
          </div>
        </div>
      ) : (
        <>
          {/* Group 0 */}
          {g0.length > 0 && (
            <div className="mb-6">
              <SectionHeader label="Being reattempted now" count={g0.length} note="No action needed" color="green" />
              {g0.map(t => (
                <ShipmentCard key={t.id} ndr={t} hubId={hubId} userName={userName}
                  group="GROUP0_REATTEMPT" highlighted={false} onActioned={onActioned} onToast={setToast} />
              ))}
            </div>
          )}

          {/* Group 1 */}
          {g1.length > 0 && (
            <div className="mb-6">
              <SectionHeader label="Send out again today" count={g1.length}
                note="Act before next dispatch" color="amber" />
              {g1.map(t => (
                <ShipmentCard key={t.id} ndr={t} hubId={hubId} userName={userName}
                  group={t._group || 'GROUP1_SENDOUT'}
                  highlighted={highlightZone && t.zone_name?.includes(highlightZone)}
                  onActioned={onActioned} onToast={setToast} />
              ))}
            </div>
          )}

          {/* Group 2 */}
          {g2.length > 0 && (
            <div className="mb-6">
              <SectionHeader label="Try again tomorrow" count={g2.length}
                note="Confirm for tomorrow's first dispatch" color="amber" />
              {g2.map(t => (
                <ShipmentCard key={t.id} ndr={t} hubId={hubId} userName={userName}
                  group={t._group || 'GROUP2_TOMORROW'}
                  highlighted={false} onActioned={onActioned} onToast={setToast} />
              ))}
            </div>
          )}

          {/* Group 3 */}
          {g3.length > 0 && (
            <div className="mb-6">
              <SectionHeader label="Cannot be delivered" count={g3.length}
                note="Close these out" color="red" />
              {g3.map(t => (
                <ShipmentCard key={t.id} ndr={t} hubId={hubId} userName={userName}
                  group={t._group || 'GROUP3_NODELIVERY'}
                  highlighted={false} onActioned={onActioned} onToast={setToast} />
              ))}
            </div>
          )}
        </>
      )}

      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  );
}

// ── Supabase fetch helper ─────────────────────────────────────────────────────
async function supaFetch(path) {
  const res = await fetch(`${SUPA_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
  });
  const data = await res.json();
  return { data: Array.isArray(data) ? data : null, error: res.ok ? null : data };
}

// ── SECTION 3 — LIVE MONITOR ──────────────────────────────────────────────────
function LiveMonitor({ hubId }) {
  const [events,  setEvents]  = useState([]);
  const [paused,  setPaused]  = useState(false);
  const [done,    setDone]    = useState(false);
  const feedRef = useRef(null);
  const esRef   = useRef(null);
  const pausedRef = useRef(false);

  useEffect(() => {
    esRef.current?.close();
    setEvents([]); setDone(false);

    const es = new EventSource(`/api/realtime?hub_id=${hubId}`);
    esRef.current = es;

    es.onmessage = e => {
      const ev = JSON.parse(e.data);
      if (ev.type === 'DONE') { setDone(true); es.close(); return; }
      if (['RIDER_ALERT','ZONE_ALERT','PRAYER_WARNING','REATTEMPT_OPENED'].includes(ev.type)) return;
      if (!pausedRef.current) {
        setEvents(prev => [ev, ...prev].slice(0, 20));
      }
    };
    es.onerror = () => es.close();
    return () => es.close();
  }, [hubId]);

  function togglePause() {
    pausedRef.current = !pausedRef.current;
    setPaused(p => !p);
  }

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-4">
      <div className="bg-[#0a0f1e] px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Dot live={!done} />
          <span className="text-white text-sm font-semibold">Live · Wave 2 in progress</span>
        </div>
        <button onClick={togglePause}
          className="text-white/50 hover:text-white text-xs font-medium bg-white/10 px-2.5 py-1.5 rounded-lg min-h-[32px]">
          {paused ? 'Resume' : 'Pause'}
        </button>
      </div>

      <div ref={feedRef} className="feed max-h-48 overflow-y-auto"
        onMouseEnter={() => { pausedRef.current = true; setPaused(true); }}
        onMouseLeave={() => { pausedRef.current = false; setPaused(false); }}>
        {events.length === 0 && !done && (
          <div className="px-4 py-6 text-center text-sm text-gray-400">Events loading…</div>
        )}
        {events.map((ev, i) => (
          <div key={i} className={cx(
            'px-4 py-2.5 border-b border-gray-50 flex items-center gap-2 text-xs',
            ev.type === 'REATTEMPT_OPENED' ? 'bg-emerald-50' : 'bg-white'
          )}>
            {ev.type === 'REATTEMPT_OPENED'
              ? <><span className="text-emerald-500 font-bold">✓ Reattempted</span><span className="text-gray-600">{ev.rider_name} · {ev.zone} · {ev.reason}</span></>
              : <><span className="text-gray-400 tabular-nums shrink-0">{ev.time}</span>
                  <span className="font-medium text-gray-700 shrink-0">{ev.rider_name || ev.rider_id}</span>
                  <span className="text-gray-500 truncate">{ev.zone}</span>
                  <span className="text-gray-400 ml-auto shrink-0">{displayReason(ev.reason)?.slice(0,22)}</span>
                </>
            }
          </div>
        ))}
      </div>
    </div>
  );
}

// ── SECTION 4 — IMPACT SUMMARY ────────────────────────────────────────────────
function ImpactSummary({ hubId, waveId }) {
  const [data,     setData]     = useState(null);
  const [expanded, setExpanded] = useState(false);
  const currency = hubId === 'DSO' ? 'AED' : 'SAR';

  useEffect(() => {
    const url = `/api/impact?hub_id=${hubId}${waveId ? `&wave_id=${waveId}` : ''}`;
    fetch(url).then(r => r.json()).then(d => setData(d.metrics));
  }, [hubId, waveId]);

  // Static demo fallback
  const demo = hubId === 'DSO'
    ? { same_day_recovery_rate:71, delivered:289, reattempted:3, sent_again:8, tomorrow:3, cancelled:1, value_recovered:6200 }
    : { same_day_recovery_rate:65, delivered:234, reattempted:2, sent_again:7, tomorrow:4, cancelled:2, value_recovered:5100 };

  const d = data || demo;

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden">
      <button onClick={() => setExpanded(v => !v)}
        className="w-full px-4 py-4 text-left flex items-center justify-between min-h-[52px]">
        <div>
          <span className="text-sm font-bold text-gray-900">Today's results</span>
          <p className="text-xs text-gray-500 mt-0.5">
            Same-day recovery: <span className="font-semibold text-success">{d.same_day_recovery_rate || 71}%</span>
            &nbsp;· Cost saved: <span className="font-semibold">{fmt(d.value_recovered || 6200, currency)}</span>
          </p>
        </div>
        <span className="text-gray-400 text-xs">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 px-4 pb-4 fade-down">
          <div className="font-mono text-sm text-gray-700 space-y-1.5 pt-3">
            {[
              ['Delivered',              d.delivered || 289],
              ['Reattempted on route',   d.reattempted || 3],
              ['Sent out again',         d.sent_again || 8],
              ['Trying tomorrow',        d.tomorrow || 3],
              ['Cancelled',              d.cancelled || 1],
            ].map(([label, val]) => (
              <div key={label} className="flex items-baseline justify-between">
                <span className="text-gray-500">{label}</span>
                <span className="font-semibold text-gray-900">{val}</span>
              </div>
            ))}
            <div className="border-t border-gray-100 pt-2 mt-1 space-y-1">
              <div className="flex justify-between">
                <span className="text-gray-500">Same-day recovery</span>
                <span className="font-bold text-success">{d.same_day_recovery_rate || 71}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Cost saved today</span>
                <span className="font-semibold text-success">{fmt(d.value_recovered || 6200, currency)}</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ── MAIN PAGE ─────────────────────────────────────────────────────────────────
export default function Page() {
  const [userName,     setUserName]     = useState(null);
  const [showModal,    setShowModal]    = useState(false);
  const [hubId,        setHubId]        = useState('DSO');
  const [waves,        setWaves]        = useState([]);
  const [clock,        setClock]        = useState('');
  const [riderAlert,   setRiderAlert]   = useState(null);
  const [zoneAlert,    setZoneAlert]    = useState(null);
  const [prayerEvent,  setPrayerEvent]  = useState(null);
  const [frozenOrders, setFrozenOrders] = useState([]);
  const [highlightZone, setHighlightZone] = useState(null);
  const queueRef = useRef(null);
  const esRef    = useRef(null);

  // Bootstrap
  useEffect(() => {
    const stored = localStorage.getItem('ndr_ops_user');
    if (stored) setUserName(stored);
    else setShowModal(true);
    const tick = () => setClock(new Date().toLocaleTimeString('en-GB', { hour:'2-digit', minute:'2-digit' }));
    tick(); const t = setInterval(tick, 30000);
    return () => clearInterval(t);
  }, []);

  // Load waves
  useEffect(() => {
    supaFetch(`ndr_waves?select=*&order=wave_date.desc,wave_number.asc`)
      .then(({ data }) => data && setWaves(data));
  }, []);

  // SSE — auto-connect, reconnect on hub change
  const connectSSE = useCallback(() => {
    esRef.current?.close();
    const es = new EventSource(`/api/realtime?hub_id=${hubId}`);
    esRef.current = es;
    es.onmessage = e => {
      const ev = JSON.parse(e.data);
      if (ev.type === 'RIDER_ALERT')    setRiderAlert(ev);
      if (ev.type === 'ZONE_ALERT')     setZoneAlert(ev);
      if (ev.type === 'PRAYER_WARNING') setPrayerEvent(ev);
      if (ev.type === 'DONE') es.close();
    };
    es.onerror = () => es.close();
  }, [hubId]);

  useEffect(() => {
    connectSSE();
    return () => esRef.current?.close();
  }, [connectSSE]);

  function saveName(name) {
    localStorage.setItem('ndr_ops_user', name);
    setUserName(name); setShowModal(false);
  }

  const todayWaves  = waves.filter(w => w.hub_id === hubId && w.wave_date === TODAY);
  const activeWave  = todayWaves.find(w => w.status === 'ACTIVE');
  const closedWave  = todayWaves.find(w => w.status === 'CLOSED');
  const queueWave   = closedWave || activeWave;

  const waveBarText = activeWave
    ? `Wave ${activeWave.wave_number} active · ${todayWaves.reduce((s,w)=>s+(w.total_ndrs||0),0)} shipments out with riders`
    : 'No active wave';

  return (
    <div className="min-h-screen bg-[#f1f5f9]">
      {showModal && <NameModal onSave={saveName} />}

      {/* ── Sticky header ──────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 bg-[#0a0f1e]">
        {/* Main bar */}
        <div className="max-w-4xl mx-auto px-4 h-14 flex items-center justify-between gap-4">
          {/* Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <div className="w-7 h-7 bg-white rounded-lg flex items-center justify-center">
              <span className="text-[#0a0f1e] text-xs font-bold">N</span>
            </div>
            <span className="text-white font-bold text-sm tracking-wide">NDR Ops</span>
          </div>

          {/* Hub toggle */}
          <div className="flex items-center gap-0.5 bg-white/10 rounded-lg p-0.5">
            {['DSO','RUH'].map(h => (
              <button key={h} onClick={() => setHubId(h)}
                className={cx('px-4 py-1.5 rounded-md text-xs font-semibold transition-all min-h-[32px]',
                  hubId===h ? 'bg-white text-[#0a0f1e] shadow-sm' : 'text-white/60 hover:text-white')}>
                {h}
              </button>
            ))}
          </div>

          {/* Clock + name */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="text-white/40 text-xs tabular-nums hidden sm:block">{clock}</span>
            {userName ? (
              <button onClick={() => { localStorage.removeItem('ndr_ops_user'); setUserName(null); setShowModal(true); }}
                className="text-xs text-white/60 hover:text-white bg-white/10 rounded-full px-3 py-1 min-h-[32px]">
                {userName.split(' ')[0]}
              </button>
            ) : (
              <button onClick={() => setShowModal(true)}
                className="text-xs text-white/60 bg-white/10 rounded-full px-3 py-1 min-h-[32px]">Set name</button>
            )}
          </div>
        </div>

        {/* Wave status bar */}
        <div className="max-w-4xl mx-auto px-4 pb-2.5 flex items-center gap-2">
          {activeWave && <Dot live />}
          <span className="text-white/40 text-xs">{waveBarText}</span>
        </div>

        {/* Rider alert banner (sticky) */}
        {riderAlert && (
          <RiderAlertBanner
            alert={riderAlert} hubId={hubId} waveId={activeWave?.id || queueWave?.id}
            userName={userName || 'Ops'}
            onFreezeComplete={orders => setFrozenOrders(orders || [])}
          />
        )}

        {/* Zone alert banner */}
        {zoneAlert && (
          <ZoneAlertBanner
            alert={zoneAlert}
            onViewShipments={() => {
              setHighlightZone(zoneAlert.zone);
              queueRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        )}

        {/* Prayer banner */}
        {prayerEvent && <PrayerBanner event={prayerEvent} />}
      </header>

      {/* ── Page body ──────────────────────────────────────────────────── */}
      <main className="max-w-4xl mx-auto px-4 py-4 lg:grid lg:grid-cols-[1fr_340px] lg:gap-5 lg:items-start">
        {/* Left — main column */}
        <div>
          <YesterdaySection hubId={hubId} />
          <TodayOverview
            hubId={hubId} userName={userName} waves={waves}
            onScrollToQueue={() => queueRef.current?.scrollIntoView({ behavior:'smooth', block:'start' })}
          />
          <div ref={queueRef}>
            <AttentionQueue
              hubId={hubId} waveId={queueWave?.id}
              userName={userName || 'Ops'}
              frozenOrders={frozenOrders}
              highlightZone={highlightZone}
              onCountChange={() => {}}
            />
          </div>
        </div>

        {/* Right — secondary column */}
        <div className="mt-4 lg:mt-0 space-y-4">
          <LiveMonitor hubId={hubId} />
          <ImpactSummary hubId={hubId} waveId={queueWave?.id} />
        </div>
      </main>

      <div className="h-12" />
    </div>
  );
}
