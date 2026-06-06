'use client';
import { useState, useEffect, useRef, useCallback } from 'react';

// ── Design tokens ──────────────────────────────────────────────────────────
const URGENCY_COLORS = {
  CRITICAL: { bg: 'bg-red-50', border: 'border-red-200', badge: 'bg-red-100 text-red-700', dot: 'bg-red-500' },
  HIGH:     { bg: 'bg-amber-50', border: 'border-amber-200', badge: 'bg-amber-100 text-amber-700', dot: 'bg-amber-500' },
  MEDIUM:   { bg: 'bg-blue-50', border: 'border-blue-200', badge: 'bg-blue-100 text-blue-700', dot: 'bg-blue-400' },
};

const ACTION_LABELS = {
  CONFIRM_ESCALATION: 'ESCALATE',
  CONFIRM_RTO:        'CONFIRM RTO',
  CONFIRM_RESCHEDULE: 'RESCHEDULE',
  CONFIRM_RETENTION:  'CALL CUSTOMER',
  CONFIRM_REASSIGN:   'REASSIGN',
};

// ── Utility components ─────────────────────────────────────────────────────

function Badge({ urgency }) {
  const c = URGENCY_COLORS[urgency] || URGENCY_COLORS.MEDIUM;
  return <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-semibold ${c.badge}`}>
    <span className={`w-1.5 h-1.5 rounded-full ${c.dot}`} />
    {urgency}
  </span>;
}

function Spinner() {
  return <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin inline-block" />;
}

// ── Name Modal ─────────────────────────────────────────────────────────────

function NameModal({ onSave }) {
  const [name, setName] = useState('');
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-50 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl p-6 w-full max-w-sm shadow-2xl slide-in">
        <div className="w-10 h-10 bg-navy rounded-xl flex items-center justify-center mb-4">
          <span className="text-white text-lg font-bold">N</span>
        </div>
        <h2 className="text-lg font-bold text-gray-900 mb-1">Welcome to NDR Ops</h2>
        <p className="text-sm text-gray-500 mb-4">Your name will be used to attribute actions in the decision queue.</p>
        <input
          autoFocus
          type="text"
          placeholder="Your name"
          value={name}
          onChange={e => setName(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && name.trim() && onSave(name.trim())}
          className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm mb-3 focus:outline-none focus:ring-2 focus:ring-navy"
        />
        <button
          onClick={() => name.trim() && onSave(name.trim())}
          disabled={!name.trim()}
          className="w-full bg-navy text-white rounded-lg py-2.5 text-sm font-medium disabled:opacity-40 min-h-[44px]"
        >
          Get started
        </button>
      </div>
    </div>
  );
}

// ── Recovery Tracker ───────────────────────────────────────────────────────

function RecoveryTracker({ hubId }) {
  const [outcomes, setOutcomes] = useState(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    fetch(`/api/outcomes?hub_id=${hubId}`)
      .then(r => r.json())
      .then(d => setOutcomes(d.demo_outcomes));
  }, [hubId]);

  if (!outcomes) return null;
  const o = outcomes;

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-3">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center justify-between p-4 min-h-[56px]"
      >
        <div className="flex items-center gap-3">
          <span className="text-success text-lg">↑</span>
          <div className="text-left">
            <div className="text-sm font-semibold text-gray-900">Same-day recovery</div>
            <div className="text-xs text-gray-500">{o.wave2_check_summary}</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-2xl font-bold text-success">{o.same_day_recovery_rate}%</span>
          <span className="text-gray-400 text-xs">{expanded ? '▲' : '▼'}</span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-gray-100 px-4 pb-4 space-y-3 slide-in">
          {o.interventions.map((iv, i) => (
            <div key={i} className="flex items-start gap-3 pt-3">
              <span className={`mt-0.5 px-1.5 py-0.5 text-xs rounded font-medium ${iv.outcome === 'RECOVERED' || iv.outcome === 'RESOLVED' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
                {iv.outcome}
              </span>
              <div>
                <div className="text-xs font-semibold text-gray-800">{iv.entity}</div>
                <div className="text-xs text-gray-600 mt-0.5">{iv.detail}</div>
                <div className="text-xs font-medium text-success mt-1">{iv.impact_metric}</div>
              </div>
            </div>
          ))}

          <div className="border-t border-gray-100 pt-3">
            <div className="text-xs font-semibold text-gray-700 mb-2">Zone recovery rates</div>
            {o.zone_recovery.map((z, i) => (
              <div key={i} className="flex items-center justify-between text-xs py-1">
                <span className="text-gray-600">{z.zone}</span>
                <div className="flex items-center gap-2">
                  <span className="text-gray-400">{z.wave1_ndrs} NDRs →</span>
                  <span className="font-semibold text-gray-900">{z.wave2_recovered} recovered</span>
                  <span className="text-success font-bold">{z.rate}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Live Monitor ───────────────────────────────────────────────────────────

function LiveMonitor({ hubId, waves }) {
  const [events, setEvents] = useState([]);
  const [streaming, setStreaming] = useState(false);
  const [criticalAlert, setCriticalAlert] = useState(null);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const feedRef = useRef(null);
  const esRef = useRef(null);

  const startStream = useCallback(() => {
    if (esRef.current) esRef.current.close();
    setEvents([]);
    setCriticalAlert(null);
    setAlertDismissed(false);
    setStreaming(true);

    const es = new EventSource(`/api/realtime?hub_id=${hubId}`);
    esRef.current = es;

    es.onmessage = (e) => {
      const data = JSON.parse(e.data);
      if (data.type === 'done') { setStreaming(false); es.close(); return; }
      setEvents(prev => [data, ...prev].slice(0, 30));
      if (data.level === 'CRITICAL') setCriticalAlert(data);
    };
    es.onerror = () => { setStreaming(false); es.close(); };
  }, [hubId]);

  useEffect(() => {
    return () => { if (esRef.current) esRef.current.close(); };
  }, []);

  const activeWave = waves.find(w => w.hub_id === hubId && w.status === 'ACTIVE');

  return (
    <div className="bg-white rounded-xl shadow-sm overflow-hidden mb-3">
      <div className="flex items-center justify-between p-4 border-b border-gray-100">
        <div>
          <div className="text-sm font-semibold text-gray-900">Live Monitor</div>
          <div className="text-xs text-gray-500">
            {activeWave
              ? `Wave ${activeWave.wave_number} active until ${new Date(activeWave.close_time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
              : 'No active wave'}
          </div>
        </div>
        <button
          onClick={startStream}
          disabled={streaming}
          className="flex items-center gap-2 bg-navy text-white text-xs px-3 py-2 rounded-lg font-medium disabled:opacity-60 min-h-[36px]"
        >
          {streaming ? <><Spinner /> Streaming</> : '▶ Run simulation'}
        </button>
      </div>

      {criticalAlert && !alertDismissed && (
        <div className="mx-4 mt-4 bg-red-50 border-2 border-red-400 rounded-xl p-4 pulse-red slide-in">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-red-700 mb-1">{criticalAlert.message}</div>
              <div className="text-xs text-red-600">
                Rider: {criticalAlert.rider_id} · Zone: {criticalAlert.zone} · {criticalAlert.time}
              </div>
            </div>
            <button onClick={() => setAlertDismissed(true)} className="text-red-400 text-lg leading-none">×</button>
          </div>
          <div className="flex gap-2 mt-3">
            <button
              onClick={() => setAlertDismissed(true)}
              className="flex-1 bg-red-600 text-white text-sm font-semibold py-2 rounded-lg min-h-[44px]"
            >
              BENCH NOW
            </button>
            <button
              onClick={() => setAlertDismissed(true)}
              className="flex-1 bg-white border border-red-300 text-red-600 text-sm font-medium py-2 rounded-lg min-h-[44px]"
            >
              INVESTIGATE FIRST
            </button>
          </div>
        </div>
      )}

      <div ref={feedRef} className="p-4 space-y-2 max-h-64 overflow-y-auto">
        {events.length === 0 && !streaming && (
          <div className="text-center py-6 text-sm text-gray-400">
            Press Run simulation to replay the Wave 1 live feed
          </div>
        )}
        {events.map((ev, i) => (
          <div key={i} className={`text-xs rounded-lg px-3 py-2 slide-in ${
            ev.level === 'CRITICAL' ? 'bg-red-50 text-red-700 font-medium' :
            ev.level === 'WARN'     ? 'bg-amber-50 text-amber-700 font-medium' :
            ev.level === 'INFO'     ? 'bg-blue-50 text-blue-700 font-medium' :
            'bg-gray-50 text-gray-600'}`}>
            <span className="text-gray-400 mr-1.5">{ev.time}</span>
            {ev.message}
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Task Card ──────────────────────────────────────────────────────────────

function TaskCard({ task, userName, onAction, onOverride }) {
  const [dismissed, setDismissed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [showOverride, setShowOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const c = URGENCY_COLORS[task.urgency] || URGENCY_COLORS.MEDIUM;

  async function handleAction(status, reason) {
    setLoading(true);
    await fetch('/api/tasks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task_id: task.id, status, actioned_by: userName, override_reason: reason }),
    });
    setLoading(false);
    setDismissed(true);
    onAction();
  }

  if (dismissed) return null;

  const ctx = task.context || {};
  const deadline = task.deadline ? new Date(task.deadline).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : null;

  const finding = ctx.finding || ctx.reason || ctx.root_cause || '';
  const evidence = ctx.evidence
    || (ctx.order_value ? `${ctx.currency} ${ctx.order_value}` : '')
    || ctx.retry_condition || '';

  return (
    <div className={`rounded-xl border ${c.border} ${c.bg} p-4 mb-3 slide-in`}>
      <div className="flex items-start justify-between gap-2 mb-2">
        <Badge urgency={task.urgency} />
        {deadline && (
          <span className="text-xs text-gray-500 shrink-0">Before {deadline}</span>
        )}
      </div>

      <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-0.5">
        {task.entity_type} · {task.action_type.replace('CONFIRM_', '')}
      </div>
      <div className="text-sm font-bold text-gray-900 mb-1">{task.entity_id}</div>

      {finding && <p className="text-xs text-gray-700 mb-1">{finding}</p>}
      {evidence && <p className="text-xs text-gray-500 font-medium">{evidence}</p>}
      {ctx.order_id && <p className="text-xs text-gray-400 mt-0.5">Order: {ctx.order_id}</p>}

      {!showOverride ? (
        <div className="flex gap-2 mt-3">
          <button
            onClick={() => handleAction('CONFIRMED')}
            disabled={loading}
            className="flex-1 bg-gray-900 text-white text-sm font-medium py-2 rounded-lg min-h-[44px] flex items-center justify-center gap-1.5"
          >
            {loading ? <Spinner /> : ACTION_LABELS[task.action_type] || task.action_type}
          </button>
          <button
            onClick={() => setShowOverride(true)}
            className="px-3 bg-white border border-gray-200 text-gray-600 text-sm rounded-lg min-h-[44px]"
          >
            OVERRIDE
          </button>
        </div>
      ) : (
        <div className="mt-3 space-y-2 slide-in">
          <input
            autoFocus
            type="text"
            placeholder="Reason for override..."
            value={overrideReason}
            onChange={e => setOverrideReason(e.target.value)}
            className="w-full border border-gray-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-gray-300"
          />
          <div className="flex gap-2">
            <button
              onClick={() => overrideReason.trim() && handleAction('OVERRIDDEN', overrideReason)}
              disabled={!overrideReason.trim() || loading}
              className="flex-1 bg-amber-500 text-white text-sm font-medium py-2 rounded-lg min-h-[44px] disabled:opacity-40"
            >
              Confirm Override
            </button>
            <button
              onClick={() => setShowOverride(false)}
              className="px-3 bg-white border border-gray-200 text-gray-600 text-sm rounded-lg min-h-[44px]"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Inter-wave Intelligence ────────────────────────────────────────────────

function IntelligencePanel({ hubId, waves, userName }) {
  const [loading, setLoading] = useState(false);
  const [brief, setBrief] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [tasksDone, setTasksDone] = useState(0);
  const [error, setError] = useState(null);
  const [activeWaveId, setActiveWaveId] = useState('');

  const hubWaves = waves.filter(w => w.hub_id === hubId);

  async function loadTasks(waveId) {
    const res = await fetch(`/api/tasks?hub_id=${hubId}&status=PENDING`);
    const d = await res.json();
    setTasks(d.tasks || []);
  }

  async function runIntelligence() {
    if (!activeWaveId) return;
    setLoading(true);
    setError(null);
    setBrief(null);
    setTasks([]);
    setTasksDone(0);
    try {
      const res = await fetch('/api/intelligence', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hub_id: hubId, wave_id: activeWaveId }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Intelligence run failed');
      setBrief(d.brief);
      setTasks(d.tasks || []);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  function handleTaskAction() {
    setTasksDone(p => p + 1);
  }

  const remaining = tasks.filter(t => t.status === 'PENDING').length - tasksDone;
  const total = tasks.length;

  return (
    <div className="mb-3">
      <div className="bg-white rounded-xl shadow-sm p-4 mb-3">
        <div className="text-sm font-semibold text-gray-900 mb-3">Inter-wave Intelligence</div>
        <div className="flex gap-2">
          <select
            value={activeWaveId}
            onChange={e => setActiveWaveId(e.target.value)}
            className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-navy min-h-[44px]"
          >
            <option value="">Select wave to analyse</option>
            {hubWaves.map(w => (
              <option key={w.id} value={w.id}>
                Wave {w.wave_number} — {w.status}
                {w.intelligence_run_at ? ' ✓' : ''}
              </option>
            ))}
          </select>
          <button
            onClick={runIntelligence}
            disabled={loading || !activeWaveId}
            className="bg-navy text-white text-sm px-4 rounded-lg font-medium disabled:opacity-50 min-h-[44px] flex items-center gap-2"
          >
            {loading ? <><Spinner /> Analysing…</> : 'Run AI'}
          </button>
        </div>
        {error && <p className="text-xs text-red-600 mt-2">{error}</p>}
      </div>

      {brief && (
        <div className="bg-gray-50 rounded-xl border border-gray-200 p-4 mb-3 slide-in">
          <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Intelligence Summary</div>
          <p className="text-sm text-gray-800 leading-relaxed mb-3">{brief.summary}</p>
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="bg-white rounded-lg p-2">
              <div className="text-lg font-bold text-gray-900">{brief.total_records_analysed}</div>
              <div className="text-xs text-gray-500">NDRs analysed</div>
            </div>
            <div className="bg-white rounded-lg p-2">
              <div className="text-lg font-bold text-amber-600">{total}</div>
              <div className="text-xs text-gray-500">Actions needed</div>
            </div>
            <div className="bg-white rounded-lg p-2">
              <div className="text-lg font-bold text-success">{brief.same_day_recovery_target || '—'}%</div>
              <div className="text-xs text-gray-500">Recovery target</div>
            </div>
          </div>
        </div>
      )}

      {tasks.length > 0 && (
        <div className="mb-3">
          <div className="flex items-center justify-between mb-3">
            <div className="text-sm font-semibold text-white">Decision Queue</div>
            <div className="text-xs text-gray-400">
              {Math.max(0, remaining)} action{remaining !== 1 ? 's' : ''} remaining
            </div>
          </div>

          {remaining <= 0 ? (
            <div className="bg-white rounded-xl p-6 text-center slide-in">
              <div className="text-2xl mb-2">✓</div>
              <div className="text-sm font-semibold text-success">All actions complete.</div>
              <div className="text-xs text-gray-500 mt-1">Wave dispatch is clear.</div>
            </div>
          ) : (
            tasks
              .sort((a, b) => {
                const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2 };
                return (order[a.urgency] ?? 3) - (order[b.urgency] ?? 3);
              })
              .map(task => (
                <TaskCard
                  key={task.id}
                  task={task}
                  userName={userName}
                  onAction={handleTaskAction}
                />
              ))
          )}
        </div>
      )}
    </div>
  );
}

// ── Zone Intelligence ──────────────────────────────────────────────────────

function ZoneIntelligence({ hubId }) {
  const ZONE_DATA = {
    DSO: [
      { zone: 'Dubai Silicon Oasis', severity: 'HIGH',   today: 0.41, baseline: 0.13, finding: 'NDR rate 3.2× baseline', root_cause: 'Postcode mapping gaps in DSO-2xx range — landmark names outdated', action: 'Escalate to address team for pincode refresh before Wave 2' },
      { zone: 'Al Barsha',           severity: 'MEDIUM', today: 0.24, baseline: 0.15, finding: 'NDR rate 1.6× baseline', root_cause: 'New building complex (BAR-341) not in routing DB', action: 'Manually reroute 3 orders to verified landmarks' },
      { zone: 'JVC',                 severity: null,     today: 0.13, baseline: 0.14, finding: null, root_cause: null, action: null },
      { zone: 'Discovery Gardens',   severity: null,     today: 0.11, baseline: 0.12, finding: null, root_cause: null, action: null },
      { zone: 'International City',  severity: null,     today: 0.16, baseline: 0.15, finding: null, root_cause: null, action: null },
    ],
    RUH: [
      { zone: 'Al Suwaidi', severity: 'HIGH',   today: 0.41, baseline: 0.14, finding: 'NDR rate 2.9× baseline — 78% ADDRESS_LANDMARK_NOT_FOUND', root_cause: '6 riders failing same postcodes SUW-3xx — landmark references missing from routing system', action: 'Escalate to address team immediately — add 4 landmark refs, reroute 12 orders' },
      { zone: 'Al Olaya',   severity: 'MEDIUM', today: 0.22, baseline: 0.13, finding: 'NDR rate 1.7× baseline', root_cause: 'Dhuhr prayer window causing 34 UNAVAILABLE — legitimate cluster', action: 'Reschedule 34 prayer-time NDRs to post-1pm window in Wave 2' },
      { zone: 'Al Malaz',   severity: null,     today: 0.14, baseline: 0.14, finding: null, root_cause: null, action: null },
      { zone: 'Al Rawdah',  severity: null,     today: 0.12, baseline: 0.13, finding: null, root_cause: null, action: null },
      { zone: 'Diplomatic Quarter', severity: null, today: 0.10, baseline: 0.11, finding: null, root_cause: null, action: null },
    ],
  };

  const zones = ZONE_DATA[hubId] || [];
  const anomalous = zones.filter(z => z.severity);
  const healthy = zones.filter(z => !z.severity);

  return (
    <div className="mb-3">
      <div className="text-sm font-semibold text-white mb-3">Zone Intelligence</div>

      {anomalous.map((z, i) => {
        const c = z.severity === 'HIGH' ? URGENCY_COLORS.HIGH : URGENCY_COLORS.MEDIUM;
        return (
          <div key={i} className={`bg-white rounded-xl border ${c.border} p-4 mb-3`}>
            <div className="flex items-center justify-between mb-2">
              <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${c.badge}`}>{z.severity}</span>
              <span className="text-xs text-gray-500">
                {(z.today * 100).toFixed(0)}% NDR vs {(z.baseline * 100).toFixed(0)}% baseline
              </span>
            </div>
            <div className="text-sm font-bold text-gray-900 mb-1">{z.zone}</div>
            <p className="text-xs text-gray-700 mb-1">{z.finding}</p>
            <p className="text-xs text-gray-500 mb-2"><span className="font-medium text-gray-700">Root cause:</span> {z.root_cause}</p>
            <div className="bg-gray-50 rounded-lg p-2.5 text-xs text-gray-700">
              <span className="font-medium">Action:</span> {z.action}
            </div>
          </div>
        );
      })}

      <div className="bg-white rounded-xl p-3">
        <div className="text-xs font-semibold text-gray-500 mb-2">Healthy zones</div>
        {healthy.map((z, i) => (
          <div key={i} className="flex items-center justify-between py-1.5 border-b border-gray-50 last:border-0">
            <span className="text-sm text-gray-700">{z.zone}</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400">{(z.today * 100).toFixed(0)}% NDR</span>
              <span className="w-1.5 h-1.5 rounded-full bg-green-400" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main Page ──────────────────────────────────────────────────────────────

export default function Page() {
  const [userName, setUserName] = useState(null);
  const [showNameModal, setShowNameModal] = useState(false);
  const [hubId, setHubId] = useState('DSO');
  const [waves, setWaves] = useState([]);
  const [currentTime, setCurrentTime] = useState('');

  useEffect(() => {
    const stored = localStorage.getItem('ndr_ops_user');
    if (stored) setUserName(stored);
    else setShowNameModal(true);
  }, []);

  useEffect(() => {
    fetch(`/api/outcomes?hub_id=DSO`); // prime cache
    fetchWaves();
    const t = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    }, 30000);
    setCurrentTime(new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }));
    return () => clearInterval(t);
  }, []);

  async function fetchWaves() {
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/ndr_waves?select=*&order=wave_number.asc`, {
      headers: {
        apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY}`,
      },
    });
    const d = await res.json();
    setWaves(Array.isArray(d) ? d : []);
  }

  function saveName(name) {
    localStorage.setItem('ndr_ops_user', name);
    setUserName(name);
    setShowNameModal(false);
  }

  const activeWave = waves.find(w => w.hub_id === hubId && w.status === 'ACTIVE');
  const waveLabel = activeWave
    ? `Wave ${activeWave.wave_number} — Active until ${new Date(activeWave.close_time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
    : 'No active wave';

  return (
    <div className="min-h-screen bg-navy">
      {showNameModal && <NameModal onSave={saveName} />}

      {/* Sticky Header */}
      <header className="sticky top-0 z-40 bg-navy border-b border-white/10">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 bg-white rounded-lg flex items-center justify-center">
              <span className="text-navy text-xs font-bold">N</span>
            </div>
            <span className="text-white font-bold text-sm tracking-wide">NDR Ops</span>
          </div>

          <div className="flex items-center gap-2">
            {/* Hub toggle */}
            <div className="flex bg-white/10 rounded-lg p-0.5">
              {['DSO', 'RUH'].map(h => (
                <button
                  key={h}
                  onClick={() => setHubId(h)}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all min-h-[32px] ${hubId === h ? 'bg-white text-navy' : 'text-white/70 hover:text-white'}`}
                >
                  {h}
                </button>
              ))}
            </div>

            {/* Name pill */}
            {userName && (
              <button
                onClick={() => { localStorage.removeItem('ndr_ops_user'); setUserName(null); setShowNameModal(true); }}
                className="text-xs text-white/60 hover:text-white bg-white/10 rounded-full px-2.5 py-1 min-h-[32px]"
              >
                {userName.split(' ')[0]}
              </button>
            )}
          </div>
        </div>

        {/* Wave indicator sub-bar */}
        <div className="max-w-md mx-auto px-4 pb-2">
          <div className="flex items-center gap-2">
            {activeWave && <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />}
            <span className="text-xs text-white/50">{waveLabel}</span>
            <span className="text-xs text-white/30 ml-auto">{currentTime}</span>
          </div>
        </div>
      </header>

      {/* Page content */}
      <main className="max-w-md mx-auto px-4 py-4 lg:max-w-4xl">
        <RecoveryTracker hubId={hubId} />
        <LiveMonitor hubId={hubId} waves={waves} />
        <IntelligencePanel hubId={hubId} waves={waves} userName={userName || 'Ops'} />
        <ZoneIntelligence hubId={hubId} />
        <div className="h-8" />
      </main>
    </div>
  );
}
