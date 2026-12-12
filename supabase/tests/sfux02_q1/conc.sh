#!/usr/bin/env bash
# SF-UX02 Q1 two-session tests (T-12 duplicate race, T-12b same request key, T-25 real 42501 path). Real sessions
# against the throwaway container with committed synthetic data, so run it once, after run.sh (which leaves the
# container at the pre-Q1 state). Docker only, --network none.
#   bash supabase/tests/sfux02_q1/conc.sh [container] [evidence-dir]
set -u; export MSYS_NO_PATHCONV=1
C=${1:-q1dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_q1; M=supabase/migrations
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/conc.log"; }
: > "$OUT/conc.log"
[ "$(q -c "select count(*) from pg_namespace where nspname='q1t'")" = 0 ] || { log "FAIL container already holds committed q1t data; use a fresh container"; exit 1; }
for f in $M/20261212090000_sfux02_q1a_intake_channel.sql $M/20261212100000_sfux02_q1b_convert_core_extract.sql \
         $M/20261212110000_sfux02_q1c_finance_quotation_intake.sql $M/20261212120000_sfux02_q1d_report_intake_channel.sql; do
  q -1 < $f > /dev/null 2>&1 || { log "FAIL apply $f"; exit 1; }
done
{ echo "begin;"; cat $T/10_seed.sql; echo "commit;"; } | q > /dev/null 2>&1 || { log "FAIL seed"; exit 1; }
log "Q1 applied and seed committed: $(q -c "select count(*) from q1t.persona") personas"
ITEMS=$(q -c "select q1t.items()")
# intake <persona> <customer json> <title> <request id> <sleep seconds before commit>
intake(){ cat <<SQL
\set VERBOSITY verbose
begin; select q1t.claims('$1'); set local role authenticated;
select 'RESULT ' || public.create_finance_quotation_intake('$2'::jsonb, '$3', '{"valid_until":"2099-12-31"}'::jsonb, '$ITEMS'::jsonb, '$4'::uuid, null)::text;
select pg_sleep($5); commit;
SQL
}
leads(){ q -c "select count(*) from public.sales_internal_lead_sources where contact_name = '$1'"; }

# T-12a: two Finance users race for the same new customer under two spellings; the second waits for the first's
# advisory lock, then sees its open opportunity.
intake FT '{"company_name":"T12 Same Sdn Bhd","contact_name":"Q1 T12 One","email":"t12a@q1.invalid"}' 'T12 one' "$(q -c 'select gen_random_uuid()')" 4 | q > "$OUT/t12a_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); intake F2 '{"company_name":"t12 same sdn. bhd.","contact_name":"Q1 T12 Two","email":"t12b@q1.invalid"}' 'T12 two' "$(q -c 'select gen_random_uuid()')" 0 | q > "$OUT/t12a_second.txt" 2>&1; E=$(( $(date +%s) - S ))
wait $H
log "T-12a first: $(grep -oE '^RESULT|ERROR:.*' "$OUT/t12a_first.txt" | head -1 | cut -c1-60); second (waited ${E}s): $(grep -oE 'ERROR: +[0-9A-Z]{5}: [a-z_]+' "$OUT/t12a_second.txt" | head -1)"
log "T-12a open opportunities for 't12 same': $(q -c "select count(*) from public.sales_opportunities where app.normalize_company_name(company_name) = 't12 same' and stage not in ('won','lost','cancelled','archived')"); second lead rows: $(leads 'Q1 T12 Two')"
grep -q 'P0001: open_opportunity_exists' "$OUT/t12a_second.txt" && [ "$(leads 'Q1 T12 Two')" = 0 ] && [ $E -ge 2 ] && log "CHECK PASS T-12a race -> one opportunity, second refused after waiting" || log "CHECK FAIL T-12a race"

# T-12b: the same request key from two sessions at once -> one lead, one quotation, both get the same result.
R=$(q -c 'select gen_random_uuid()')
CUST='{"company_name":"T12B Solo Sdn Bhd","contact_name":"Q1 T12B","phone":"+60-1-121212"}'
intake FT "$CUST" 'T12B' "$R" 4 | q > "$OUT/t12b_first.txt" 2>&1 &
H=$!; sleep 1
intake FT "$CUST" 'T12B' "$R" 0 | q > "$OUT/t12b_second.txt" 2>&1
wait $H
A1=$(grep -oE 'RESULT .*' "$OUT/t12b_first.txt"); A2=$(grep -oE 'RESULT .*' "$OUT/t12b_second.txt")
log "T-12b first: $([ -n "$A1" ] && echo result || grep -m1 ERROR "$OUT/t12b_first.txt"); second: $([ -n "$A2" ] && echo result || grep -m1 ERROR "$OUT/t12b_second.txt"); same result: $([ -n "$A1" ] && [ "$A1" = "$A2" ] && echo yes || echo NO); leads: $(leads 'Q1 T12B')"
[ -n "$A1" ] && [ "$A1" = "$A2" ] && [ "$(leads 'Q1 T12B')" = 1 ] && log "CHECK PASS T-12b same key concurrently -> one lead, same quotation" || log "CHECK FAIL T-12b"

# T-25 (real path, QC-6): session B holds the intake's name lock, demotes the caller to trainer and commits. Session A
# passed the intake gate before the demotion, waits on the lock, and then reaches the real lead core, whose editor
# gate raises 42501. The intake must pass it through as forbidden (not invalid_input) and leave no rows.
FT=$(q -c "select uid from q1t.persona where code = 'FT'")
q > "$OUT/t25_b.txt" 2>&1 <<SQL &
begin; select pg_advisory_xact_lock(712001, hashtext('name:t25 real'));
select pg_sleep(3);
set local session_replication_role = replica;
update public.profiles set role = 'trainer' where id = '$FT';
commit;
SQL
H=$!; sleep 1
intake FT '{"company_name":"T25 Real Sdn Bhd","contact_name":"Q1 T25","email":"t25@q1.invalid"}' 'T25' "$(q -c 'select gen_random_uuid()')" 0 | q > "$OUT/t25_a.txt" 2>&1
wait $H
log "T-25 session A: $(grep -oE 'ERROR: +[0-9A-Z]{5}: [a-z_:]+' "$OUT/t25_a.txt" | head -1); context: $(grep -oE 'create_internal_sales_lead_unguarded' "$OUT/t25_a.txt" | head -1)"
log "T-25 rows left: leads $(leads 'Q1 T25'), opportunities $(q -c "select count(*) from public.sales_opportunities where company_name = 'T25 Real Sdn Bhd'")"
grep -q 'ERROR: *42501: forbidden' "$OUT/t25_a.txt" && grep -q 'create_internal_sales_lead_unguarded' "$OUT/t25_a.txt" && [ "$(leads 'Q1 T25')" = 0 ] \
  && log "CHECK PASS T-25 real 42501 from the lead core stays forbidden, no rows" || log "CHECK FAIL T-25 real path"
q -c "set session_replication_role = replica; update public.profiles set role = 'editor' where id = '$FT';" > /dev/null
log "FT role restored: $(q -c "select role from public.profiles where id = '$FT'")"
