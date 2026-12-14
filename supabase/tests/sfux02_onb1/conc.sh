#!/usr/bin/env bash
# SF-UX02 ONB-1 two-session tests (T5 duplicate race, T14 ONB-1 create vs q1c intake). Real sessions against the
# throwaway container with committed synthetic data, so run it once, after run.sh (which leaves the container at the
# pre-ONB-1 state). Docker only, --network none.
#   bash supabase/tests/sfux02_onb1/conc.sh [container] [evidence-dir]
set -u; export MSYS_NO_PATHCONV=1
C=${1:-onb1dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_onb1; M=supabase/migrations
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/conc.log"; }
: > "$OUT/conc.log"
[ "$(q -c "select count(*) from pg_namespace where nspname='o1t'")" = 0 ] || { log "FAIL container already holds committed o1t data; use a fresh container"; exit 1; }
for f in $M/20261213090000_sfux02_onb1a_link_opportunity_company.sql $M/20261213100000_sfux02_onb1b_create_company_and_link.sql; do
  q -1 < $f > /dev/null 2>&1 || { log "FAIL apply $f"; exit 1; }
done
{ echo "begin;"; cat $T/10_seed.sql; echo "commit;"; } | q > /dev/null 2>&1 || { log "FAIL seed"; exit 1; }
log "ONB-1 applied and seed committed: $(q -c "select count(*) from o1t.persona") personas"
ITEMS=$(q -c "select o1t.items()")
oid(){ q -c "select o1t.id('$1')"; }
# mk <persona> <opportunity key> <company json> <sleep before commit> [extra setting]
mk(){ cat <<SQL
\set VERBOSITY verbose
begin; select o1t.claims('$1'); set local role authenticated; ${5:-}
select 'RESULT ' || public.create_company_and_link_opportunity('$(oid $2)'::uuid, '$3'::jsonb)::text;
select pg_sleep($4); commit;
SQL
}
# intake <persona> <customer json> <title> <sleep before commit>
intake(){ cat <<SQL
\set VERBOSITY verbose
begin; select o1t.claims('$1'); set local role authenticated;
select 'RESULT ' || public.create_finance_quotation_intake('$2'::jsonb, '$3', '{"valid_until":"2099-12-31"}'::jsonb, '$ITEMS'::jsonb, gen_random_uuid(), null)::text;
select pg_sleep($4); commit;
SQL
}
companies(){ q -c "select count(*) from public.companies where deleted_at is null and app.normalize_company_name(company_name) = '$1'"; }
err(){ grep -oE 'ERROR: +[0-9A-Z]{5}: [a-z_0-9]+' "$1" | head -1; }

# T5a: two admins race to create the same company under two spellings; the second waits for the first's name lock,
# then sees the committed company and is refused.
mk AD won_a '{"company_name":"T5 Race Sdn Bhd"}' 4 | q > "$OUT/t5a_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); mk AD won_b '{"company_name":"t5 race sdn. bhd."}' 0 | q > "$OUT/t5a_second.txt" 2>&1; E=$(( $(date +%s) - S ))
wait $H
log "T5a first: $(grep -c '^RESULT' "$OUT/t5a_first.txt") result; second (waited ${E}s): $(err "$OUT/t5a_second.txt"); companies 't5 race': $(companies 't5 race'); won_b linked: $(q -c "select company_id is not null from public.sales_opportunities where id = '$(oid won_b)'")"
grep -q '^RESULT' "$OUT/t5a_first.txt" && grep -q 'P0001: onb1_duplicate_name' "$OUT/t5a_second.txt" && [ "$(companies 't5 race')" = 1 ] && [ $E -ge 2 ] \
  && log "CHECK PASS T5a race -> one company, second refused after waiting" || log "CHECK FAIL T5a race"

# T5b: while the first holds the name lock, a second caller with a short lock_timeout gets 55P03 (same lock key), no rows.
mk AD won_c '{"company_name":"T5B Hold Sdn Bhd"}' 4 | q > "$OUT/t5b_first.txt" 2>&1 &
H=$!; sleep 1
mk AD neg '{"company_name":"T5B HOLD SDN BHD"}' 0 "set local lock_timeout = '1s';" | q > "$OUT/t5b_second.txt" 2>&1
wait $H
log "T5b second: $(err "$OUT/t5b_second.txt"); companies 't5b hold': $(companies 't5b hold'); neg linked: $(q -c "select company_id is not null from public.sales_opportunities where id = '$(oid neg)'")"
grep -q '55P03' "$OUT/t5b_second.txt" && [ "$(companies 't5b hold')" = 1 ] && [ "$(q -c "select company_id is null from public.sales_opportunities where id = '$(oid neg)'")" = t ] \
  && log "CHECK PASS T5b second caller times out on the same lock, no rows" || log "CHECK FAIL T5b"

# T14a: ONB-1 create holds the shared q1c name lock; a q1c Finance intake for the same normalised name waits, then
# completes. No deadlock, one company.
mk AD won_b '{"company_name":"T14 Shared Sdn Bhd"}' 4 | q > "$OUT/t14a_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); intake FQ '{"company_name":"t14 shared sdn. bhd.","contact_name":"ONB1 T14","email":"t14@onb1.invalid"}' 'T14 intake' 0 | q > "$OUT/t14a_second.txt" 2>&1; E=$(( $(date +%s) - S ))
wait $H
log "T14a ONB-1 create: $(grep -c '^RESULT' "$OUT/t14a_first.txt") result ($(err "$OUT/t14a_first.txt")); q1c intake (waited ${E}s): $(grep -c '^RESULT' "$OUT/t14a_second.txt") result ($(err "$OUT/t14a_second.txt")); companies 't14 shared': $(companies 't14 shared')"
grep -q '^RESULT' "$OUT/t14a_first.txt" && grep -q '^RESULT' "$OUT/t14a_second.txt" && [ $E -ge 2 ] && [ "$(companies 't14 shared')" = 1 ] && ! grep -q '40P01' "$OUT/t14a_first.txt" "$OUT/t14a_second.txt" \
  && log "CHECK PASS T14a q1c intake waits on the ONB-1 name lock, then completes; no deadlock" || log "CHECK FAIL T14a"

# T14b: the reverse - q1c intake holds the lock; ONB-1 create for the same name waits, then creates and links.
intake FQ '{"company_name":"T14B Rev Sdn Bhd","contact_name":"ONB1 T14B","email":"t14b@onb1.invalid"}' 'T14B intake' 4 | q > "$OUT/t14b_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); mk AD neg '{"company_name":"t14b rev"}' 0 | q > "$OUT/t14b_second.txt" 2>&1; E=$(( $(date +%s) - S ))
wait $H
log "T14b q1c intake: $(grep -c '^RESULT' "$OUT/t14b_first.txt") result ($(err "$OUT/t14b_first.txt")); ONB-1 create (waited ${E}s): $(grep -c '^RESULT' "$OUT/t14b_second.txt") result ($(err "$OUT/t14b_second.txt")); companies 't14b rev': $(companies 't14b rev')"
grep -q '^RESULT' "$OUT/t14b_first.txt" && grep -q '^RESULT' "$OUT/t14b_second.txt" && [ $E -ge 2 ] && [ "$(companies 't14b rev')" = 1 ] \
  && log "CHECK PASS T14b ONB-1 create waits on the q1c name lock, then creates one company; no deadlock" || log "CHECK FAIL T14b"
