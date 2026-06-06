# NDR Ops — noon Last-Mile Intelligence

Internal ops intelligence tool for noon's last-mile delivery operations across UAE, KSA, Egypt and Kuwait. Gives hub managers a decision queue after each dispatch and supervisors a real-time alert feed during the delivery window.

## The Problem

noon's last-mile operations run 3 dispatch waves per day. When a delivery fails, an NDR (Non-Delivery Report) is created. With hundreds of NDRs per wave and no pattern detection, hub managers waste hours manually triaging: some orders are genuinely recoverable today, some are fraud, some need address fixes, some should be RTOed. Without clear signal, the default is "retry everything" — wasting rider time and losing the same-day window.

## System Boundary

**We own:**
- Real-time anomaly detection during the delivery window
- Post-scan NDR classification (redispatch / hold / RTO)
- Hub manager decision queue
- Structured output consumed by LM portal + rider app team
- Wave-level impact tracking

**We do NOT own:**
- Dispatch creation → LM portal
- Rider assignment → LM portal
- Customer WhatsApp comms → existing comms system
- Rider app UI → rider app team

## Two Operating Horizons

**Real-time (during wave) — supervisor on floor, mobile**
Anomaly detection fires during the delivery window. Fake attempt clusters trigger at NDR #4 from a single rider. Prayer time windows surfaced 15 minutes before Riyadh assignments. Zone mapping failures caught as they emerge, not after the wave closes.

**Inter-wave (between waves) — hub manager, desktop/tablet**
After each wave closes, the AI analyses all NDRs, pre-processes them with rule-based classification, then calls the LLM for pattern explanation and action prioritisation. Output is a decision queue sorted by cost-of-inaction — the hub manager confirms or overrides each classification before the next wave dispatches.

## North Star Metric

**Same-day recovery rate** — NDRs from one dispatch that are successfully delivered in the next dispatch. Tracked in the Impact Summary at the top of every session.

## Where LLM Does Real Work vs Rule-Based

**Rule-based (fast, deterministic, no LLM cost):**
- Fake attempt scoring: NDR timing gaps + dwell time + disputed WhatsApp responses
- Zone anomaly detection: today rate vs 30-day baseline (flag if >1.5×)
- Per-NDR classification: REDISPATCH / HOLD / RTO based on geo validation, dwell time, WA response, attempt history, customer RTO rate
- Cost of inaction per NDR: (3 - attempt_number) × AED 22 + AED 45 RTO cost

**LLM (Groq LLaMA-3.3-70b — ~800-1200 tokens input, never raw rows):**
- Explains *why* patterns exist (systemic vs random, prayer time vs fraud)
- Reasons about ambiguous cases with market context (COD significance, GCC prayer windows)
- Ranks actions by recovery value with specific deadlines and owners
- Generates rider-level suggestions per order
- Distinguishes address infrastructure failures from rider behaviour failures

## Supabase Schema

| Table | Purpose |
|-------|---------|
| `ndr_ndrs` | Core NDR dataset — 2,000 seeded records, 47 fields per row |
| `ndr_waves` | Wave metadata — dispatch/close times, status, intelligence_run_at |
| `ndr_briefs` | LLM intelligence output, one per wave run |
| `ndr_tasks` | Decision queue items — one per NDR, actioned by hub managers |
| `ndr_outcomes` | Same-day recovery tracking |

## Running Locally

```bash
git clone https://github.com/arunsenthil3001/ndr-ops
cd ndr-ops
npm install
cp .env.example .env.local
# Fill in .env.local — Supabase keys from project settings,
# Groq key from console.groq.com (free tier available)
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

## How to Deploy to Vercel

```bash
npx vercel --prod
```

Add environment variables in Vercel Dashboard → Project Settings → Environment Variables. All four keys are required; GROQ_API_KEY gates the intelligence API.

## Production Extension Path

> Replace Supabase NDR import with live WMS webhook. Add Supabase auth for hub manager login. Connect supervisor actions to WhatsApp Business API. Feed LM portal via structured API output.

- **Live data**: Replace `scripts/generate-and-import.js` with a webhook listener from the WMS/rider app. NDRs arrive as scan events in real time.
- **Auth**: Add Supabase Auth + RLS. Hub managers see only their hub. Supervisors get cross-hub read access.
- **WhatsApp delivery**: Wire `/api/supervisor` responses to WhatsApp Business API — the message templates are already generated, just need a sender.
- **LM portal integration**: `/api/tasks?status=CONFIRMED` becomes a pull endpoint for the LM portal to pick up redispatch confirmations and RTO instructions.
- **Outcome tracking**: After Wave 2 scan events arrive, auto-match against Wave 1 task confirmations to compute actual same-day recovery rate.

---

Built by **Arun BS** · [LinkedIn](https://linkedin.com/in/arunbs) · [Financial OS](https://financialos.in)
