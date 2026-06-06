-- NDR Ops — Supabase Migration
-- noon GCC last-mile delivery operations intelligence

-- ── 1. ndr_ndrs (core dataset) ─────────────────────────────────────────────
create table if not exists ndr_ndrs (
  id                                    uuid primary key default gen_random_uuid(),
  hub_id                                text,
  hub_city                              text,
  wave_number                           integer,
  zone_name                             text,
  postcode                              text,
  order_id                              text,
  order_value                           numeric,
  currency                              text,
  payment_type                          text,
  cod_amount                            numeric,
  product_category                      text,
  attempt_number                        integer,
  attempt_timestamp                     timestamptz,
  delivery_sla                          text,
  customer_id                           text,
  customer_address_raw                  text,
  customer_phone_verified               boolean,
  customer_language                     text,
  customer_lifetime_order_count         integer,
  customer_lifetime_successful_delivery_count integer,
  customer_lifetime_rto_count           integer,
  customer_lifetime_rto_rate            numeric,
  customer_cod_order_count              integer,
  customer_cod_refusal_count            integer,
  customer_cod_refusal_rate             numeric,
  customer_last_successful_delivery_days_ago integer,
  customer_whatsapp_engagement_rate     numeric,
  customer_account_age_days             integer,
  customer_address_previously_successful boolean,
  customer_is_first_time_buyer          boolean,
  customer_open_box_request_history     integer,
  customer_prepaid_order_count          integer,
  rider_id                              text,
  rider_geo_lat                         numeric,
  rider_geo_lng                         numeric,
  geo_validated                         boolean,
  dwell_time_seconds                    integer,
  reason_code                           text,
  reason_code_geo_gated                 boolean,
  photo_proof_uploaded                  boolean,
  customer_whatsapp_response            text,
  customer_whatsapp_response_timestamp  timestamptz,
  rider_30day_ndr_rate                  numeric,
  rider_today_ndr_count                 integer,
  rider_today_total_attempts            integer,
  zone_today_ndr_rate                   numeric,
  zone_baseline_ndr_rate_30day          numeric,
  created_at                            timestamptz default now()
);

alter table ndr_ndrs disable row level security;

-- ── 2. ndr_waves ───────────────────────────────────────────────────────────
create table if not exists ndr_waves (
  id                   uuid primary key default gen_random_uuid(),
  hub_id               text,
  wave_number          integer,
  wave_date            date,
  dispatch_time        timestamptz,
  close_time           timestamptz,
  status               text,
  total_orders         integer,
  total_ndrs           integer,
  intelligence_run_at  timestamptz,
  created_at           timestamptz default now()
);

alter table ndr_waves disable row level security;

-- ── 3. ndr_briefs ──────────────────────────────────────────────────────────
create table if not exists ndr_briefs (
  id                      uuid primary key default gen_random_uuid(),
  hub_id                  text,
  wave_id                 uuid references ndr_waves(id),
  summary                 text,
  zone_bleeding           jsonb,
  rider_fraud             jsonb,
  customer_elimination    jsonb,
  total_records_analysed  integer,
  created_at              timestamptz default now()
);

alter table ndr_briefs disable row level security;

-- ── 4. ndr_tasks ───────────────────────────────────────────────────────────
create table if not exists ndr_tasks (
  id             uuid primary key default gen_random_uuid(),
  brief_id       uuid references ndr_briefs(id),
  hub_id         text,
  wave_id        uuid references ndr_waves(id),
  action_type    text,
  entity_type    text,
  entity_id      text,
  context        jsonb,
  urgency        text,
  deadline       timestamptz,
  status         text default 'PENDING',
  actioned_by    text,
  actioned_at    timestamptz,
  override_reason text,
  created_at     timestamptz default now()
);

alter table ndr_tasks disable row level security;

-- ── 5. ndr_outcomes ────────────────────────────────────────────────────────
create table if not exists ndr_outcomes (
  id              uuid primary key default gen_random_uuid(),
  task_id         uuid references ndr_tasks(id),
  hub_id          text,
  wave_id         uuid references ndr_waves(id),
  check_wave_id   uuid references ndr_waves(id),
  outcome         text,
  outcome_detail  jsonb,
  created_at      timestamptz default now()
);

alter table ndr_outcomes disable row level security;
