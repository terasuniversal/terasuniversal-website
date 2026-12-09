#!/usr/bin/env bash
# SF-UX02 Phase C M-C0 concurrency (K-07, K-08). Two real sessions against the throwaway container, committed data.
# Run after run.sh (container left at the M-04 policy). Docker only, --network none, synthetic data.
#   bash supabase/tests/sfux02_c0/conc.sh [container] [evidence-dir]
set -u; export MSYS_NO_PATHCONV=1
C=${1:-c0dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_c0; MIG=supabase/migrations/20261210090000_sfux02_c0_opportunity_update_rls.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/conc.log"; }
: > "$OUT/conc.log"
PMD5="select md5(qual) from pg_policies where tablename='sales_opportunities' and policyname='sales_opportunities_update'"
log "policy at start: $(q -c "$PMD5")"

# Committed seed: personas and helpers from the suite (its checks run once more against M-04), plus K fixtures.
{ echo "begin; set local c0.stage = 'pre';"; cat $T/10_c0_suite.sql; echo "commit;"; } | q > /dev/null 2>&1 || { log "FAIL seed"; exit 1; }
q <<'SQL' > /dev/null
begin;
do $k$
declare v_lead uuid; v_opp uuid; v_q uuid; k text;
begin
  perform c0t.claims('SA');
  foreach k in array array['k7a', 'k7b', 'k8'] loop
    v_lead := public.create_internal_sales_lead('C0 ' || k, k || '@c0.invalid', null, 'C0 Sdn Bhd', 'WAH', null, null, null, null);
    v_opp := public.convert_lead_to_opportunity(v_lead, 'C0 Opp ' || k, current_date + 30, 1000);
    insert into c0t.ids values ('opp_' || k, v_opp);
    if k <> 'k8' then
      v_q := public.create_quotation_with_items(v_opp, '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
      perform public.mark_quotation_sent(v_q);
      insert into c0t.ids values ('q_' || k, v_q);
    end if;
  end loop;
  perform c0t.unclaim();
end $k$;
commit;
SQL

# K-08a: a Sales session holds a row lock on sales_opportunities for 20 s; M-C0 must give up after 15 s with nothing changed.
q > "$OUT/k8a_holder.txt" 2>&1 <<SQL &
select c0t.id('opp_k8') as k8 \gset
begin; select c0t.claims('SS'); set local role authenticated;
update public.sales_opportunities set stage = 'negotiation' where id = :'k8';
select pg_sleep(20); commit;
SQL
H=$!; sleep 2
S=$(date +%s); out=$(q -1 < $MIG 2>&1); E=$(( $(date +%s) - S ))
echo "$out" | grep -q 'lock timeout' && log "K-08a migration vs 20 s holder: aborted with lock timeout after ${E}s (55P03)" || log "K-08a: UNEXPECTED: $(echo "$out" | head -1) after ${E}s"
wait $H
log "K-08a policy after abort: $(q -c "$PMD5") (expected M-04 70527913…)"
# K-08b: holder for 5 s; M-C0 waits and then succeeds.
q > "$OUT/k8b_holder.txt" 2>&1 <<SQL &
select c0t.id('opp_k8') as k8 \gset
begin; select c0t.claims('SS'); set local role authenticated;
update public.sales_opportunities set stage = 'qualified' where id = :'k8';
select pg_sleep(5); commit;
SQL
H=$!; sleep 1
S=$(date +%s); out=$(q -1 < $MIG 2>&1); rc=$?; E=$(( $(date +%s) - S ))
[ $rc = 0 ] && log "K-08b migration vs 5 s holder: waited ${E}s then applied" || log "K-08b: UNEXPECTED rc=$rc: $(echo "$out" | head -1)"
wait $H
log "K-08b policy after apply: $(q -c "$PMD5") (expected M-C0 bdf40f1e…); holder update kept: $(q -c "select stage from public.sales_opportunities where id = c0t.id('opp_k8')")"

# K-07a (M-C0 live): Finance accepts and holds 4 s; Sales tries to set the same opportunity lost meanwhile.
q > "$OUT/k7a_fin.txt" 2>&1 <<SQL &
select c0t.id('q_k7a') as q \gset
begin; select c0t.claims('FT'); set local role authenticated;
select public.accept_quotation(:'q'); select pg_sleep(4); commit;
SQL
H=$!; sleep 1
out=$(q 2>&1 <<SQL
select c0t.id('opp_k7a') as o \gset
begin; select c0t.claims('SS'); set local role authenticated;
with u as (update public.sales_opportunities set stage = 'lost' where id = :'o' returning 1) select 'K7A_SALES_ROWS ' || count(*) from u;
commit;
SQL
)
wait $H
log "K-07a Sales lost during Finance accept: $(echo "$out" | grep -oE 'K7A_SALES_ROWS [0-9]+|ERROR:.*' | head -1); final stage $(q -c "select stage from public.sales_opportunities where id = c0t.id('opp_k7a')"); quotation $(q -c "select status from public.sales_quotations where id = c0t.id('q_k7a')"); finance session error: $(grep -c ERROR "$OUT/k7a_fin.txt")"

# K-07b (M-C0 live): Sales sets lost and holds 4 s; Finance tries to accept meanwhile.
q > "$OUT/k7b_sales.txt" 2>&1 <<SQL &
select c0t.id('opp_k7b') as o \gset
begin; select c0t.claims('SS'); set local role authenticated;
update public.sales_opportunities set stage = 'lost' where id = :'o'; select pg_sleep(4); commit;
SQL
H=$!; sleep 1
out=$(q 2>&1 <<SQL
select c0t.id('q_k7b') as q \gset
begin; select c0t.claims('FT'); set local role authenticated;
select public.accept_quotation(:'q');
commit;
SQL
)
wait $H
log "K-07b Finance accept during Sales lost: $(echo "$out" | grep -oE 'ERROR:.*' | head -1 | cut -c1-90); final stage $(q -c "select stage from public.sales_opportunities where id = c0t.id('opp_k7b')"); quotation $(q -c "select status from public.sales_quotations where id = c0t.id('q_k7b')")"
# Mixed-state check: no won opportunity without an accepted quotation, no accepted quotation on a non-won opportunity.
log "mixed states (won w/o accepted QT, accepted QT on non-won): $(q -c "select (select count(*) from public.sales_opportunities o where o.stage='won' and not exists (select 1 from public.sales_quotations s where s.opportunity_id=o.id and s.status='accepted')) || ',' || (select count(*) from public.sales_quotations s join public.sales_opportunities o on o.id=s.opportunity_id where s.status='accepted' and o.stage<>'won')")"
