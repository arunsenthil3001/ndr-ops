'use client';
import { useState, useEffect, useRef, useCallback } from 'react';

// ─── Constants ────────────────────────────────────────────────────────────────
const SUPA_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SUPA_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

const URGENCY = {
  CRITICAL: { ring: 'ring-1 ring-red-200',   bg: 'bg-red-50',    badge: 'bg-red-100 text-red-700',    dot: 'bg-red-500' },
  HIGH:     { ring: 'ring-1 ring-amber-200', bg: 'bg-amber-50',  badge: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' },
  MEDIUM:   { ring: 'ring-1 ring-blue-200',  bg: 'bg-blue-50',   badge: 'bg-blue-100 text-blue-700',   dot: 'bg-blue-400' },
};

const CLASS_COLOR = {
  REDISPATCH: 'bg-green-100 text-green-700',
  HOLD:       'bg-amber-100 text-amber-700',
  RTO:        'bg-red-100 text-red-700',
};

const CLASS_URGENCY = { REDISPATCH: 'HIGH', HOLD: 'MEDIUM', RTO: 'HIGH' };

const ACTION_LABEL = { REDISPATCH: 'Confirm Redispatch', HOLD: 'Confirm Hold', RTO: 'Confirm RTO' };

// ─── Tiny helpers ────────────────────────────────────────────────────────────
function cls(...args) { return args.filter(Boolean).join(' '); }
function fmt(n, currency) { return `${currency} ${Number(n || 0).toLocaleString('en', { maximumFractionDigits: 0 })}`; }

function Dot({ on, className = '' }) {
  return <span className={cls('inline-block w-2 h-2 rounded-full', on ? 'bg-green-400 blink' : 'bg-gray-300', className)} />;
}

function Spinner({ size = 4 }) {
  return (
    <span className={cls(`inline-block w-${size} h-${size}`, 'border-2 border-current border-t-transparent rounded-full animate-spin')} />
  );
}

function Badge({ label, color = 'bg-gray-100 text-gray-600' }) {
  return <span className={cls('inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold', color)}>{label}</span>;
}

function EvidenceTag({ icon, label, ok }) {
  return (
    <span className={cls(
      'inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium',
      ok === true  ? 'bg-green-50 text-green-700' :
      ok === false ? 'bg-red-50 text-red-600' :
                     'bg-gray-100 text-gray-600'
    )}>
      {icon && <span>{icon}</span>}
      {label}
    </span>
  );
}

// ─── Name Modal ───────────────────────────────────────────────────────────────
function NameModal({ onSave }) {
  const [name, setName] = useState('');
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-6 fade-in">
        <div className="w-10 h-10 bg-navy rounded-xl flex items-center justify-center mb-4">
          <span className="text-white font-bold text-sm">N</span>
        </div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">Welcome to NDR Ops</h2>
        <p className="text-sm text-gray-500 mb-5">
          Your name will attribute actions in the decision queue.
        </p>
        <input
          autoFocus
          type="text"
          placeholder="Your name"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && name.trim() && onSave(name.trim())}
          className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm mb-3 outline-none focus:ring-2 focus:ring-navy/30"
        />
        <button
          onClick={() => name.trim() && onSave(name.trim())}
          disabled={!name.trim()}
          className="w-full min-h-[44px] bg-navy text-white rounded-lg text-sm font-semibold disabled:opacity-40"
        >
          Get started
        </button>
      </div>
    </div>
  );
}

// ─── Confirm Dialog ──────────────────────────────────────────────────────────
function ConfirmDialog({ message, onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-5 fade-in">
        <p className="text-sm text-gray-800 mb-4">{message}</p>
        <div className="flex gap-2">
          <button onClick={onConfirm} className="flex-1 min-h-[44px] bg-gray-900 text-white rounded-lg text-sm font-semibold">Confirm</button>
          <button onClick={onCancel}  className="flex-1 min-h-[44px] bg-gray-100 text-gray-700 rounded-lg text-sm font-medium">Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ─── Impact Summary ───────────────────────────────────────────────────────────
function ImpactSummary({ hubId, waveId, refresh }) {
  const [data, setData]       = useState(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const url = `/api/impact?hub_id=${hubId}${waveId ? `&wave_id=${waveId}` : ''}`;
    fetch(url).then(r => r.json()).then(d => setData(d.metrics));
  }, [hubId, waveId, refresh]);

  if (!data || data.total_tasks === 0) return null;

  const summary = [
    data.actions_taken > 0 && `${data.actions_taken} actions taken`,
    data.value_recovered > 0 && `${data.currency} ${data.value_recovered.toLocaleString()} recovered`,
    data.same_day_recovery_rate > 0 && `Recovery rate: ${data.same_day_recovery_rate}% ↑`,
  ].filter(Boolean).join(' · ');

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-4">
      <button
        onClick={() => setExpanded(v => !v)}
        className="w-full flex items-center justify-between px-4 py-3 min-h-[52px] text-left"
      >
        <div>
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Wave 1</span>
          <p className="text-sm text-gray-700 mt-0.5">{summary || 'No actions taken yet'}</p>
        </div>
        <span className="text-gray-400 text-xs ml-2">{expanded ? '▲' : '▼'}</span>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 px-4 pb-4 pt-3 grid grid-cols-2 gap-3 fade-in">
          {[
            { label: 'Recovery rate',       value: `${data.same_day_recovery_rate}%`,          color: 'text-success' },
            { label: 'Value recovered',      value: fmt(data.value_recovered, data.currency),    color: 'text-success' },
            { label: 'RTOs confirmed',       value: `${data.rto_confirmed}`,                    color: 'text-red-600' },
            { label: 'Cost avoided',         value: fmt(data.rto_cost_avoided, data.currency),  color: 'text-gray-900' },
            { label: 'Attempts eliminated',  value: `${data.attempts_eliminated}`,              color: 'text-gray-900' },
            { label: 'Overrides',            value: `${data.overrides}`,                        color: 'text-gray-900' },
          ].map(m => (
            <div key={m.label} className="bg-gray-50 rounded-lg p-3">
              <div className={cls('text-xl font-bold', m.color)}>{m.value}</div>
              <div className="text-xs text-gray-500 mt-0.5">{m.label}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── Real-time Monitor ────────────────────────────────────────────────────────
function RealtimeMonitor({ hubId, waveId, userName }) {
  const [events,       setEvents]       = useState([]);
  const [streaming,    setStreaming]     = useState(false);
  const [alert,        setAlert]         = useState(null);
  const [zoneAlert,    setZoneAlert]     = useState(null);
  const [prayerBanner, setPrayerBanner] = useState(null);
  const [confirm,      setConfirm]       = useState(null);
  const [actioned,     setActioned]      = useState({});
  const feedRef = useRef(null);
  const esRef   = useRef(null);

  const startStream = useCallback(() => {
    if (esRef.current) esRef.current.close();
    setEvents([]); setAlert(null); setZoneAlert(null);
    setPrayerBanner(null); setActioned({});
    setStreaming(true);

    const es = new EventSource(`/api/realtime?hub_id=${hubId}`);
    esRef.current = es;

    es.onmessage = e => {
      const ev = JSON.parse(e.data);
      if (ev.type === 'DONE') { setStreaming(false); es.close(); return; }
      if (ev.type === 'ALERT')         setAlert(ev);
      else if (ev.type === 'ZONE_ALERT')    setZoneAlert(ev);
      else if (ev.type === 'PRAYER_WARNING') setPrayerBanner(ev);
      setEvents(prev => [ev, ...prev].slice(0, 40));
      // Auto-scroll to top of feed
      if (feedRef.current) feedRef.current.scrollTop = 0;
    };
    es.onerror = () => { setStreaming(false); es.close(); };
  }, [hubId]);

  useEffect(() => () => esRef.current?.close(), []);

  async function supervisorAction(action) {
    setConfirm(null);
    const res = await fetch('/api/supervisor', {
      method:  'POST',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ action, rider_id: alert?.rider_id, hub_id: hubId, wave_id: waveId, actioned_by: userName }),
    });
    const d = await res.json();
    setActioned(prev => ({ ...prev, [action]: d }));
  }

  const LABEL = {
    SEND_WARNING:      'Send WhatsApp warning',
    FREEZE_SHIPMENTS:  'Freeze pending shipments',
    REQUEST_RETURN:    'Request return to hub',
  };

  const CONFIRM_MSG = {
    SEND_WARNING:      `Send WhatsApp warning to ${alert?.rider_id}? The existing comms system will dispatch the message.`,
    FREEZE_SHIPMENTS:  `Freeze all pending shipments for ${alert?.rider_id}? Orders will be flagged for reassignment in the LM portal.`,
    REQUEST_RETURN:    `Request ${alert?.rider_id} to return to hub? A WhatsApp message will be prepared for dispatch.`,
  };

  function eventRowColor(ev) {
    if (ev.type === 'ALERT')          return 'text-red-700 bg-red-50';
    if (ev.type === 'ZONE_ALERT')     return 'text-amber-700 bg-amber-50';
    if (ev.type === 'PRAYER_WARNING') return 'text-blue-700 bg-blue-50';
    return 'text-gray-600 bg-white border-b border-gray-50';
  }

  function eventText(ev) {
    if (ev.type === 'ALERT')
      return `🚨 ALERT — ${ev.rider_id} · ${ev.ndr_count} NDRs in 8 min · avg dwell ${ev.avg_dwell}s`;
    if (ev.type === 'ZONE_ALERT')
      return `⚠ Zone — ${ev.zone} · ${(ev.today_rate * 100).toFixed(0)}% NDR vs ${(ev.baseline_rate * 100).toFixed(0)}% baseline`;
    if (ev.type === 'PRAYER_WARNING')
      return ev.message;
    return `${ev.time} · ${ev.rider_id} · ${ev.zone} · ${ev.reason}`;
  }

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-4">
      {/* Header */}
      <div className="bg-navy px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Dot on={streaming} />
          <span className="text-white text-sm font-semibold">Live Monitor</span>
          {streaming && <span className="text-white/50 text-xs">streaming…</span>}
        </div>
        <button
          onClick={startStream}
          disabled={streaming}
          className="flex items-center gap-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 text-white px-3 py-1.5 rounded-lg disabled:opacity-50 min-h-[36px] transition-colors"
        >
          {streaming ? <><Spinner size={3} /> Live</> : '▶ Run simulation'}
        </button>
      </div>

      {/* Prayer banner */}
      {prayerBanner && (
        <div className="bg-amber-50 border-b border-amber-200 px-4 py-2.5 flex items-center gap-2 fade-in">
          <span className="text-amber-600 text-sm">⚠</span>
          <p className="text-xs text-amber-800 font-medium">{prayerBanner.message}</p>
        </div>
      )}

      {/* CRITICAL alert */}
      {alert && (
        <div className="m-3 rounded-xl border-2 border-red-400 bg-red-50 p-4 pulse-red fade-in">
          <div className="flex items-start gap-2 mb-3">
            <span className="text-red-500 text-base leading-none mt-0.5">🚨</span>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-bold text-red-800">Fake attempt pattern — {alert.rider_id}</p>
              <p className="text-xs text-red-700 mt-0.5">
                {alert.ndr_count} NDRs in 8 mins · avg dwell {alert.avg_dwell}s · {alert.disputed} customer disputes
              </p>
              <p className="text-xs text-red-600 mt-1 font-medium">
                {alert.pending_shipments} shipments pending · Estimated risk: AED {alert.estimated_risk_aed}
              </p>
            </div>
          </div>

          <div className="space-y-2">
            {['SEND_WARNING', 'FREEZE_SHIPMENTS', 'REQUEST_RETURN'].map(act => (
              <button
                key={act}
                onClick={() => actioned[act] ? null : setConfirm(act)}
                className={cls(
                  'w-full min-h-[44px] rounded-lg text-sm font-medium flex items-center justify-center gap-2 transition-colors',
                  actioned[act]
                    ? 'bg-green-100 text-green-700'
                    : 'bg-white border border-red-200 text-red-700 hover:bg-red-100'
                )}
              >
                {actioned[act] ? `✓ Done — ${LABEL[act]}` : LABEL[act]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Zone alert */}
      {zoneAlert && (
        <div className="mx-3 mb-3 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 fade-in">
          <p className="text-xs font-bold text-amber-800">⚠ {zoneAlert.zone} — Zone mapping failure</p>
          <p className="text-xs text-amber-700 mt-0.5">
            {(zoneAlert.today_rate * 100).toFixed(0)}% NDR vs {(zoneAlert.baseline_rate * 100).toFixed(0)}% baseline · {zoneAlert.dominant_pct}% {zoneAlert.dominant_reason} · {zoneAlert.unique_riders} riders
          </p>
          {zoneAlert.is_systemic && (
            <Badge label="Systemic — escalate to address team" color="bg-amber-200 text-amber-900 mt-1.5" />
          )}
        </div>
      )}

      {/* Event feed */}
      <div ref={feedRef} className="feed-scroll max-h-56 overflow-y-auto">
        {events.length === 0 && !streaming && (
          <div className="px-4 py-8 text-center text-sm text-gray-400">
            Press <strong>Run simulation</strong> to replay the live wave feed
          </div>
        )}
        {events.filter(ev => ev.type === 'NDR').map((ev, i) => (
          <div key={i} className={cls('px-4 py-2 text-xs flex items-center gap-2', eventRowColor(ev))}>
            <span className="text-gray-400 shrink-0 tabular-nums">{ev.time}</span>
            <span className="font-medium shrink-0">{ev.rider_id}</span>
            <span className="text-gray-500 truncate">{ev.zone}</span>
            <span className="ml-auto shrink-0 text-gray-400">{ev.dwell}s dwell</span>
          </div>
        ))}
      </div>

      {/* Confirm dialog */}
      {confirm && (
        <ConfirmDialog
          message={CONFIRM_MSG[confirm]}
          onConfirm={() => supervisorAction(confirm)}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

// ─── NDR Task Card ────────────────────────────────────────────────────────────
function TaskCard({ task, userName, onActioned }) {
  const [gone,         setGone]         = useState(false);
  const [showOverride, setShowOverride] = useState(false);
  const [reason,       setReason]       = useState('');
  const [loading,      setLoading]      = useState(false);

  const ctx         = task.context || {};
  const classif     = ctx.classification || 'HOLD';
  const urgencyKey  = CLASS_URGENCY[classif] || 'MEDIUM';
  const urg         = URGENCY[urgencyKey];

  async function act(status, overrideReason) {
    setLoading(true);
    await fetch('/api/tasks', {
      method:  'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body:    JSON.stringify({ task_id: task.id, status, actioned_by: userName, override_reason: overrideReason }),
    });
    setLoading(false);
    setGone(true);
    onActioned(status, ctx.recovery_value || 0);
  }

  if (gone) return null;

  return (
    <div className={cls('rounded-xl border bg-white mb-3 overflow-hidden fade-in', urg.ring)}>
      {/* Top row */}
      <div className={cls('flex items-center justify-between px-4 py-3', urg.bg)}>
        <div className="flex items-center gap-2 flex-wrap">
          <Badge label={urgencyKey} color={urg.badge} />
          <Badge label={classif} color={CLASS_COLOR[classif]} />
        </div>
        <div className="text-right">
          <div className="text-sm font-bold text-gray-900">{fmt(ctx.order_value, ctx.currency || 'AED')}</div>
          <div className="text-xs text-gray-500">{task.entity_id}</div>
        </div>
      </div>

      <div className="px-4 pb-4 pt-3 space-y-2.5">
        {/* Customer + reason */}
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-xs text-gray-500">Customer</div>
            <div className="text-sm font-semibold text-gray-900">{ctx.customer_id}</div>
          </div>
          <div className="text-right">
            <div className="text-xs text-gray-500">Reason</div>
            <div className="text-xs font-medium text-gray-700">{ctx.reason_code?.replace(/_/g,' ')}</div>
          </div>
        </div>

        {/* Evidence tags */}
        <div className="flex flex-wrap gap-1.5">
          <EvidenceTag icon="📍" label={ctx.geo_validated ? 'Geo ✓' : 'Geo ✗'} ok={ctx.geo_validated} />
          {ctx.dwell_seconds != null && (
            <EvidenceTag label={`Dwell ${ctx.dwell_seconds}s`} ok={ctx.dwell_seconds > 60} />
          )}
          <EvidenceTag label={`Attempt ${ctx.attempt_number}`} ok={ctx.attempt_number === 1} />
          {ctx.wa_response && (
            <EvidenceTag
              label={`WA: ${ctx.wa_response.replace(/_/g,' ')}`}
              ok={ctx.wa_response !== 'NO_RESPONSE' && ctx.wa_response !== 'ATTEMPT_DISPUTED'}
            />
          )}
          {ctx.payment_type && (
            <EvidenceTag label={ctx.payment_type} ok={ctx.payment_type === 'PREPAID'} />
          )}
        </div>

        {/* AI finding */}
        {ctx.evidence && (
          <p className="text-xs text-gray-600 italic leading-relaxed">{ctx.evidence}</p>
        )}
        {ctx.rider_suggestion && (
          <p className="text-xs text-blue-600 font-medium">→ {ctx.rider_suggestion}</p>
        )}

        {/* Cost row */}
        <div className="flex items-center justify-between pt-0.5">
          <span className="text-xs text-gray-500">
            Zone: <span className="font-medium text-gray-700">{ctx.zone_name}</span>
          </span>
          {task.cost_of_inaction > 0 && (
            <span className="text-xs text-red-600 font-medium">
              Cost if missed: {ctx.currency || 'AED'} {task.cost_of_inaction}
            </span>
          )}
        </div>

        {/* Actions */}
        {!showOverride ? (
          <div className="flex gap-2 pt-1">
            <button
              onClick={() => act('CONFIRMED')}
              disabled={loading}
              className="flex-1 min-h-[44px] bg-gray-900 text-white rounded-lg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {loading ? <Spinner /> : ACTION_LABEL[classif]}
            </button>
            <button
              onClick={() => setShowOverride(true)}
              className="px-4 min-h-[44px] bg-gray-100 text-gray-600 rounded-lg text-sm font-medium hover:bg-gray-200"
            >
              Override
            </button>
          </div>
        ) : (
          <div className="space-y-2 pt-1 fade-in">
            <input
              autoFocus
              type="text"
              placeholder="Reason for override…"
              value={reason}
              onChange={e => setReason(e.target.value)}
              className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-amber-300"
            />
            <div className="flex gap-2">
              <button
                onClick={() => reason.trim() && act('OVERRIDDEN', reason)}
                disabled={!reason.trim() || loading}
                className="flex-1 min-h-[44px] bg-amber-500 text-white rounded-lg text-sm font-semibold disabled:opacity-40"
              >
                Confirm Override
              </button>
              <button
                onClick={() => setShowOverride(false)}
                className="px-4 min-h-[44px] bg-gray-100 text-gray-600 rounded-lg text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Decision Queue ───────────────────────────────────────────────────────────
function DecisionQueue({ hubId, waveId, userName }) {
  const [tasks,       setTasks]       = useState([]);
  const [totals,      setTotals]      = useState(null);
  const [tab,         setTab]         = useState('ALL');
  const [loading,     setLoading]     = useState(false);
  const [running,     setRunning]     = useState(false); // intelligence in progress
  const [briefSummary, setBriefSummary] = useState(null);
  const [error,       setError]       = useState(null);
  const [done,        setDone]        = useState(0);   // confirmed count
  const [recovered,   setRecovered]   = useState(0);  // value AUD recovered

  async function loadTasks(wId) {
    setLoading(true);
    const url = `/api/tasks?hub_id=${hubId}&status=ALL${wId ? `&wave_id=${wId}` : ''}`;
    const d   = await fetch(url).then(r => r.json());
    setTasks(d.tasks || []);
    setTotals(d.totals || null);
    setLoading(false);
  }

  async function runIntelligence() {
    if (!waveId) return;
    setRunning(true); setError(null); setBriefSummary(null);
    try {
      const res = await fetch('/api/intelligence', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ hub_id: hubId, wave_id: waveId }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Intelligence run failed');
      setBriefSummary({
        summary:     d.brief.summary,
        recovery:    d.brief.same_day_recovery_potential,
        counts:      d.summary,
        ndrsAnalysed: d.brief.total_records_analysed,
        actionList:  d.brief.action_list || [],
      });
      await loadTasks(waveId);
    } catch (e) {
      setError(e.message);
    } finally {
      setRunning(false);
    }
  }

  useEffect(() => {
    if (waveId) loadTasks(waveId);
  }, [waveId, hubId]);

  function onActioned(status, value) {
    if (status === 'CONFIRMED') {
      setDone(p => p + 1);
      setRecovered(p => p + (value || 0));
    }
  }

  const currency = hubId === 'DSO' ? 'AED' : 'SAR';
  const pending  = tasks.filter(t => t.status === 'PENDING');
  const shown    = tab === 'ALL' ? pending : pending.filter(t => t.context?.classification === tab);
  const remaining = pending.length - done;

  return (
    <div className="mb-4">
      {/* Run Intelligence button */}
      {tasks.length === 0 && (
        <div className="bg-white rounded-xl shadow-sm p-4 mb-4">
          <p className="text-sm text-gray-700 mb-3">
            Run AI analysis on Wave 1 NDRs to populate the decision queue.
          </p>
          <button
            onClick={runIntelligence}
            disabled={running || !waveId}
            className="w-full min-h-[44px] bg-navy text-white rounded-lg text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {running ? <><Spinner /> Analysing NDRs…</> : '▶ Run AI analysis'}
          </button>
          {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
        </div>
      )}

      {/* Brief summary */}
      {briefSummary && (
        <div className="bg-gray-100 rounded-xl border border-gray-200 p-4 mb-4 fade-in">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">AI Intelligence Summary</div>
          <p className="text-sm text-gray-800 leading-relaxed mb-3">{briefSummary.summary}</p>
          <div className="grid grid-cols-3 gap-2 mb-3">
            {[
              { label: 'NDRs analysed',   value: briefSummary.ndrsAnalysed },
              { label: 'Recovery potential', value: briefSummary.recovery ? fmt(briefSummary.recovery.value, currency) : '—' },
              { label: 'Actions needed',   value: briefSummary.counts ? Object.values(briefSummary.counts).reduce((s,v)=>s+v,0) : tasks.length },
            ].map(m => (
              <div key={m.label} className="bg-white rounded-lg p-2.5 text-center">
                <div className="text-base font-bold text-gray-900">{m.value}</div>
                <div className="text-xs text-gray-500 leading-tight mt-0.5">{m.label}</div>
              </div>
            ))}
          </div>
          {briefSummary.actionList.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-gray-600 mb-1">Priority actions</div>
              {briefSummary.actionList.slice(0, 5).map((a, i) => (
                <div key={i} className="flex items-start gap-2 bg-white rounded-lg px-3 py-2">
                  <span className="text-xs font-bold text-gray-400 shrink-0 w-4">{a.priority}.</span>
                  <div>
                    <p className="text-xs font-medium text-gray-800">{a.action}</p>
                    <p className="text-xs text-gray-500">{a.deadline} · {a.owner}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Queue header */}
      {tasks.length > 0 && (
        <>
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="text-sm font-semibold text-gray-900">Decision Queue</div>
              {totals && (
                <div className="text-xs text-gray-500 mt-0.5">
                  Wave 1 · {tasks.length} NDRs ·{' '}
                  {fmt(totals.recovery_value, currency)} recoverable ·{' '}
                  {remaining > 0 ? `${remaining} actions remaining` : 'All done'}
                </div>
              )}
            </div>
            <button
              onClick={runIntelligence}
              disabled={running}
              className="text-xs text-navy font-medium hover:underline disabled:opacity-40"
            >
              {running ? <Spinner size={3} /> : 'Re-run AI'}
            </button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 mb-3 bg-gray-100 rounded-lg p-1">
            {['ALL','REDISPATCH','HOLD','RTO'].map(t => {
              const count = t === 'ALL'
                ? pending.length
                : pending.filter(tk => tk.context?.classification === t).length;
              return (
                <button
                  key={t}
                  onClick={() => setTab(t)}
                  className={cls(
                    'flex-1 min-h-[36px] rounded-md text-xs font-semibold transition-colors',
                    tab === t ? 'bg-white shadow-sm text-gray-900' : 'text-gray-500 hover:text-gray-700'
                  )}
                >
                  {t === 'ALL' ? 'All' : t.charAt(0) + t.slice(1).toLowerCase()} ({count})
                </button>
              );
            })}
          </div>

          {/* Empty state */}
          {remaining <= 0 && done > 0 && (
            <div className="bg-white rounded-xl p-6 text-center fade-in">
              <div className="text-3xl mb-2">✓</div>
              <div className="text-sm font-bold text-success">All actions complete</div>
              <div className="text-xs text-gray-500 mt-1">
                Wave 1 recovery: {currency} {Math.round(recovered).toLocaleString()} confirmed ·{' '}
                {done} orders back in dispatch pool
              </div>
            </div>
          )}

          {/* Task cards */}
          {loading ? (
            <div className="flex justify-center py-8"><Spinner size={6} /></div>
          ) : (
            shown
              .sort((a, b) => (b.cost_of_inaction || 0) - (a.cost_of_inaction || 0))
              .map(task => (
                <TaskCard
                  key={task.id}
                  task={task}
                  userName={userName}
                  onActioned={onActioned}
                />
              ))
          )}
        </>
      )}
    </div>
  );
}

// ─── Zone Intelligence ────────────────────────────────────────────────────────
const ZONE_DATA = {
  DSO: [
    { zone: 'Dubai Silicon Oasis', severity: 'HIGH',   today: 0.41, baseline: 0.13, finding: '3.2× baseline NDR rate', root_cause: 'Postcode mapping gaps in DSO-2xx range — landmark names outdated in routing system', action: 'Escalate to address team — refresh pincode map before Wave 2 dispatch' },
    { zone: 'Al Barsha',           severity: 'MEDIUM', today: 0.24, baseline: 0.15, finding: '1.6× baseline NDR rate', root_cause: 'New residential complex (BAR-341) not yet in routing DB', action: 'Manually reroute 3 affected orders to verified landmarks' },
    { zone: 'JVC',                 severity: null,     today: 0.13, baseline: 0.14 },
    { zone: 'Discovery Gardens',   severity: null,     today: 0.11, baseline: 0.12 },
    { zone: 'International City',  severity: null,     today: 0.16, baseline: 0.15 },
  ],
  RUH: [
    { zone: 'Al Suwaidi', severity: 'HIGH',   today: 0.41, baseline: 0.14, finding: '2.9× baseline — 78% ADDRESS_LANDMARK_NOT_FOUND', root_cause: '6 riders failing same postcodes SUW-3xx — landmark refs missing from routing system', action: 'Escalate to address team now — add 4 landmark refs, reroute 12 orders to Wave 2' },
    { zone: 'Al Olaya',   severity: 'MEDIUM', today: 0.22, baseline: 0.13, finding: '1.7× baseline NDR rate', root_cause: 'Dhuhr prayer window (34 UNAVAILABLE) — legitimate cluster, not fraud', action: 'Reschedule 34 prayer-time NDRs to post-1pm window for Wave 2' },
    { zone: 'Al Malaz',   severity: null,     today: 0.14, baseline: 0.14 },
    { zone: 'Al Rawdah',  severity: null,     today: 0.12, baseline: 0.13 },
    { zone: 'Diplomatic Quarter', severity: null, today: 0.10, baseline: 0.11 },
  ],
};

function ZoneIntelligence({ hubId }) {
  const zones     = ZONE_DATA[hubId] || [];
  const anomalous = zones.filter(z => z.severity);
  const healthy   = zones.filter(z => !z.severity);

  const SEV_COLOR = {
    HIGH:   { badge: 'bg-red-100 text-red-700',    border: 'border-red-200',   bg: 'bg-red-50/50' },
    MEDIUM: { badge: 'bg-amber-100 text-amber-700', border: 'border-amber-200', bg: 'bg-amber-50/50' },
  };

  return (
    <div>
      <div className="text-sm font-semibold text-gray-900 mb-3">Zone Intelligence</div>
      {anomalous.map((z, i) => {
        const sc = SEV_COLOR[z.severity];
        return (
          <div key={i} className={cls('bg-white rounded-xl border mb-3 overflow-hidden', sc.border)}>
            <div className={cls('flex items-center justify-between px-4 py-3', sc.bg)}>
              <div className="flex items-center gap-2">
                <Badge label={z.severity} color={sc.badge} />
                <span className="text-sm font-semibold text-gray-900">{z.zone}</span>
              </div>
              <span className="text-xs text-gray-500 tabular-nums">
                {(z.today * 100).toFixed(0)}% <span className="text-gray-400">vs {(z.baseline * 100).toFixed(0)}%</span>
              </span>
            </div>
            <div className="px-4 py-3 space-y-1.5">
              <p className="text-xs text-gray-700 font-medium">{z.finding}</p>
              <p className="text-xs text-gray-500">
                <span className="font-medium text-gray-600">Root cause: </span>{z.root_cause}
              </p>
              <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs text-gray-700 mt-2">
                <span className="font-semibold">Action: </span>{z.action}
              </div>
            </div>
          </div>
        );
      })}

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-50">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Healthy zones</span>
        </div>
        {healthy.map((z, i) => (
          <div key={i} className={cls('flex items-center justify-between px-4 py-2.5', i < healthy.length - 1 && 'border-b border-gray-50')}>
            <span className="text-sm text-gray-700">{z.zone}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400 tabular-nums">{(z.today * 100).toFixed(0)}% NDR</span>
              <span className="w-2 h-2 rounded-full bg-green-400 inline-block" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────
export default function Page() {
  const [userName,    setUserName]    = useState(null);
  const [showModal,   setShowModal]   = useState(false);
  const [hubId,       setHubId]       = useState('DSO');
  const [waves,       setWaves]       = useState([]);
  const [impactRefresh, setImpactRefresh] = useState(0);
  const [clock,       setClock]       = useState('');

  // Bootstrap
  useEffect(() => {
    const stored = localStorage.getItem('ndr_ops_user');
    if (stored) setUserName(stored);
    else setShowModal(true);

    // Load waves from Supabase public API
    fetch(`${SUPA_URL}/rest/v1/ndr_waves?select=*&order=wave_number.asc`, {
      headers: { apikey: SUPA_KEY, Authorization: `Bearer ${SUPA_KEY}` },
    }).then(r => r.json()).then(d => Array.isArray(d) && setWaves(d));

    const tick = () => setClock(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    tick();
    const t = setInterval(tick, 30000);
    return () => clearInterval(t);
  }, []);

  function saveName(name) {
    localStorage.setItem('ndr_ops_user', name);
    setUserName(name);
    setShowModal(false);
  }

  const hubWaves  = waves.filter(w => w.hub_id === hubId);
  const activeW   = hubWaves.find(w => w.status === 'ACTIVE');
  const closedW   = hubWaves.find(w => w.status === 'CLOSED');
  const waveForQueue = closedW || activeW;

  const waveBarText = activeW
    ? `Wave ${activeW.wave_number} — Active · ${hubWaves.reduce((s, w) => s + (w.total_ndrs || 0), 0)} NDRs analysed · Next: Wave 3`
    : closedW
      ? `Wave ${closedW.wave_number} closed · Run AI analysis to populate queue`
      : 'No active wave';

  const currency = hubId === 'DSO' ? 'AED' : 'SAR';

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-page)' }}>
      {showModal && <NameModal onSave={saveName} />}

      {/* ── Sticky header ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-40 bg-navy shadow-lg">
        <div className="max-w-4xl mx-auto px-4">
          {/* Main row */}
          <div className="flex items-center justify-between h-14 gap-3">
            {/* Wordmark */}
            <div className="flex items-center gap-2.5 shrink-0">
              <div className="w-7 h-7 bg-white rounded-md flex items-center justify-center">
                <span className="text-navy text-xs font-bold">N</span>
              </div>
              <span className="text-white font-bold text-sm tracking-wide">NDR Ops</span>
            </div>

            {/* Hub toggle */}
            <div className="flex items-center gap-1 bg-white/10 rounded-lg p-0.5">
              {['DSO', 'RUH'].map(h => (
                <button
                  key={h}
                  onClick={() => setHubId(h)}
                  className={cls(
                    'px-4 py-1.5 rounded-md text-xs font-semibold transition-all min-h-[32px]',
                    hubId === h ? 'bg-white text-navy shadow-sm' : 'text-white/60 hover:text-white'
                  )}
                >
                  {h}
                </button>
              ))}
            </div>

            {/* Name pill + clock */}
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-white/40 text-xs tabular-nums hidden sm:block">{clock}</span>
              {userName ? (
                <button
                  onClick={() => { localStorage.removeItem('ndr_ops_user'); setUserName(null); setShowModal(true); }}
                  className="text-xs text-white/60 hover:text-white bg-white/10 rounded-full px-3 py-1 min-h-[32px]"
                >
                  {userName.split(' ')[0]}
                </button>
              ) : (
                <button
                  onClick={() => setShowModal(true)}
                  className="text-xs text-white/60 bg-white/10 rounded-full px-3 py-1 min-h-[32px]"
                >
                  Set name
                </button>
              )}
            </div>
          </div>

          {/* Wave status bar */}
          <div className="flex items-center gap-2 pb-2.5">
            {activeW && <Dot on />}
            <span className="text-white/50 text-xs">{waveBarText}</span>
          </div>
        </div>
      </header>

      {/* ── Page content ──────────────────────────────────────────────── */}
      <main className="max-w-4xl mx-auto px-4 py-4 lg:grid lg:grid-cols-[1fr_380px] lg:gap-4 lg:items-start">
        {/* Left column (main) */}
        <div>
          <ImpactSummary hubId={hubId} waveId={waveForQueue?.id} refresh={impactRefresh} />
          <RealtimeMonitor hubId={hubId} waveId={activeW?.id || closedW?.id} userName={userName || 'Ops'} />
          <DecisionQueue   hubId={hubId} waveId={waveForQueue?.id} userName={userName || 'Ops'} />
        </div>

        {/* Right column (zone intelligence) */}
        <div className="mt-4 lg:mt-0">
          <ZoneIntelligence hubId={hubId} />
        </div>
      </main>

      <div className="h-8" />
    </div>
  );
}
