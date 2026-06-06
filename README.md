# NDR Ops

AI-powered last-mile delivery operations intelligence for **noon** — GCC's leading ecommerce platform operating across UAE, KSA, Egypt and Kuwait.

## The Problem

When a delivery fails, an NDR (Non-Delivery Report) is created. Ops teams receive hundreds of NDRs per wave with no easy way to distinguish fraud, systemic failures, and legitimate exceptions. The result: riders making hopeless re-attempts, lost COD revenue, and missed same-day recovery windows.

## Two Operating Horizons

**Real-time (during wave) — supervisor facing**
Anomalies detected as they happen. Fake attempt clusters trigger at NDR #4. Prayer time windows surfaced before assignments go out. No waiting for the wave to close.

**Inter-wave (between waves) — hub manager facing**
After each wave closes, the AI analyses all NDRs, pre-processes them with rule-based flags, then calls Groq LLaMA for prescriptive intelligence. The output is a decision queue — not a report — with actions that must be confirmed before the next wave dispatches.

## North Star Metric

**Same-day recovery rate** — orders that failed in Wave 1 and were successfully delivered in Wave 2 or Wave 3.

## Where the LLM Does Real Work vs Rule-Based Pre-processing

The system is deliberately two-stage:

**Rule-based (fast, deterministic):**
- Fake attempt scoring: NDR timing gaps + dwell time + disputed WhatsApp responses
- Zone anomaly detection: today rate vs 30-day baseline
- High-value COD filtering: order value + payment type + attempt count
- Customer elimination: COD refusal history, RTO rate, address success history

**LLM (Groq LLaMA-3.3-70b):**
- Synthesises all pre-processed signals into human-readable findings
- Distinguishes systemic failures from random noise
- Recognises context (prayer times, market-specific COD behaviour)
- Generates a prioritised action list with named owners and deadlines
- Sets a same-day recovery target for the next wave

## Seeded Patterns

| Pattern | Description | Records |
|---------|-------------|---------|
| P1 | Rider fraud — R07-DSO, 23 NDRs in 10 min, dwell 15–35s | 23 |
| P2 | Zone mapping failure — Al Suwaidi, RUH, 41% NDR rate vs 14% baseline | 60 |
| P3 | Prayer time cluster — RUH Wave 2, 12:05–12:55pm (LEGITIMATE) | 34 |
| P4 | High-value COD at risk — DSO Wave 2, AED 800–2,400, attempt 2 | 11 |
| P5 | Customer elimination — do-not-attempt + hold-retry | 27 |

## Supabase Schema

- `ndr_ndrs` — core NDR dataset (2,000 records seeded)
- `ndr_waves` — wave metadata, dispatch/close times, status
- `ndr_briefs` — LLM intelligence output, stored per wave run
- `ndr_tasks` — decision queue items, actioned by hub managers
- `ndr_outcomes` — same-day recovery tracking

## Running Locally

```bash
git clone https://github.com/arunsenthil/ndr-ops
cd ndr-ops
npm install
cp .env.example .env.local
# Fill in your keys in .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

To populate the database:
```bash
node scripts/generate-and-import.js
```

## Environment Variables

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SECRET_KEY=
GROQ_API_KEY=
```

Get a free Groq API key at [console.groq.com](https://console.groq.com)

## Deploying to Vercel

```bash
npx vercel --prod
```

Add all four environment variables in the Vercel dashboard under Project Settings → Environment Variables.

## Production Extension Path

> Replace CSV import with live rider app event stream. Add Supabase auth to map hub managers to their hubs. Wire real-time monitor to webhook from rider app.

- **Live data**: Replace `generate-and-import.js` with a webhook listener from the rider mobile app. NDR events stream in as they're filed.
- **Auth**: Add Supabase Auth + RLS policies. Hub managers see only their hub's data. Supervisors get read-only across hubs.
- **Push alerts**: Supabase Realtime subscriptions replace SSE simulation. Critical alerts push to Slack/WhatsApp.
- **Outcome tracking**: After Wave 2, automatically mark Wave 1 NDRs as RECOVERED/RTO based on delivery scan events.
- **Analytics**: Layer a BI view on `ndr_outcomes` for weekly recovery rate trends, rider performance, zone health.

---

Built by **Arun BS** — [LinkedIn](https://linkedin.com/in/arunbs) · [Financial OS](https://financialos.in)
