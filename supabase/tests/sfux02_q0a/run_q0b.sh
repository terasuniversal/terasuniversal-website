#!/usr/bin/env bash
# SF-UX02 Q0 M-Q0b local PostgreSQL regression (Owner GO-A 544cc6e7; Q0 L-1 v1.2 §4). Docker only, --network none.
#   bash supabase/tests/sfux02_q0a/run_q0b.sh [container] [evidence-dir]
# Reuses the fixture run.sh builds (Baseline V3 + every later migration); run run.sh first (it rebuilds unless SKIP_BUILD=1).
# 1. RED: seed + M-Q0a + q0b suite (M-Q0b absent). 2. GREEN: seed + M-Q0a + M-Q0b + q0b suite.
# 3. M-Q0a suite and report parity re-run under M-Q0b. 4. App search check (node). 5. M-C0 regression with both
# migrations. 6. Rollback cycle (committed in the throwaway container) with a global fingerprint. 7. Fail-closed.
# Every step except 6 runs in a rolled-back transaction.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-q0adev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_q0a
MIGA=supabase/migrations/20261211090000_sfux02_q0a_finance_read_rpcs.sql
MIGB=supabase/migrations/20261211100000_sfux02_q0b_finance_read_narrowing.sql
RBKA=docs/security/crm-rbac/20261211090000_sfux02_q0a_finance_read_rpcs.rollback.sql
RBKB=docs/security/crm-rbac/20261211100000_sfux02_q0b_finance_read_narrowing.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
cnt(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail"; }
: > "$OUT/run.log"; log "evidence: $OUT"
log "fixture: $(q -c "select count(*)||' migrations, max '||max(version) from supabase_migrations.schema_migrations")"
FP="select md5((select coalesce(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||permissive||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by tablename, policyname),'') from pg_policies where schemaname='public')
 ||(select string_agg(p.oid::regprocedure::text||'|'||md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,''), E'\n' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prokind='f')
 ||(select string_agg(c.relname||'|'||coalesce(c.relacl::text,''), E'\n' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v')))"
POL="select string_agg(policyname||'='||md5(qual), ' ' order by policyname) from pg_policies where schemaname='public' and policyname in ('sales_opportunities_select','sales_lead_metadata_select')"
FP0=$(q -c "$FP"); log "global fingerprint pre: $FP0"
log "policies pre: $(q -c "$POL")"

log "== RED (M-Q0a applied, M-Q0b absent)"
{ echo "begin;"; cat $T/10_seed.sql; cat $MIGA; echo "set local q0.stage = 'pre';"; cat $T/30_q0b_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/red_q0b.txt" >> "$OUT/run.log"
log "RED: $(cnt "$OUT/red_q0b.txt")"

log "== GREEN (M-Q0a + M-Q0b applied)"
{ echo "begin;"; cat $T/10_seed.sql; cat $MIGA; cat $MIGB; echo "set local q0.stage = 'post';"; cat $T/30_q0b_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/green_q0b.txt" >> "$OUT/run.log"
log "GREEN: $(cnt "$OUT/green_q0b.txt")"

log "== M-Q0a suite under M-Q0b (Q0-T3/T4/T5/T12/T13 and N538 picker)"
{ echo "begin;"; cat $T/10_seed.sql; cat $MIGA; cat $MIGB; echo "set local q0.stage = 'post'; set local q0.q0b = 'on';"; cat $T/20_q0a_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/q0a_suite_with_q0b.txt"
log "M-Q0a suite with M-Q0b: $(cnt "$OUT/q0a_suite_with_q0b.txt")"
grep 'CHECK FAIL' "$OUT/q0a_suite_with_q0b.txt" | tee -a "$OUT/run.log"
{ echo "begin;"; cat $T/10_seed.sql; cat $MIGA; echo "set local q0.stage = 'post';"; cat $T/20_q0a_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/q0a_suite_without_q0b.txt"
log "M-Q0a suite without M-Q0b: $(cnt "$OUT/q0a_suite_without_q0b.txt")"
grep 'CHECK FAIL' "$OUT/q0a_suite_without_q0b.txt" | tee -a "$OUT/run.log"

log "== Report parity under M-Q0b (Q0-T6)"
Q0B_MIG=$MIGB node --experimental-strip-types --no-warnings --import ./$T/register.mjs $T/parity.mts $C > "$OUT/parity_with_q0b.txt" 2>&1
grep -E '^(fixture|CHECK FAIL|PARITY)' "$OUT/parity_with_q0b.txt" | tee -a "$OUT/run.log"

log "== App search filter (Q0-T9 / C524-1)"
node --experimental-strip-types --no-warnings --import ./$T/register.mjs $T/search_check.mts > "$OUT/search.txt" 2>&1
grep -E '^(CHECK FAIL|SEARCH)' "$OUT/search.txt" | tee -a "$OUT/run.log"

log "== M-C0 regression (Phase C suite, post stage)"
{ echo "begin; set local c0.stage = 'post';"; cat supabase/tests/sfux02_c0/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/c0_without.txt"
log "Phase C suite without Q0:          $(cnt "$OUT/c0_without.txt")"
{ echo "begin;"; cat $MIGA; cat $MIGB; echo "set local c0.stage = 'post';"; cat supabase/tests/sfux02_c0/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/c0_with_q0ab.txt"
log "Phase C suite with M-Q0a + M-Q0b:  $(cnt "$OUT/c0_with_q0ab.txt")"
diff <(sed 's/ (.*//' "$OUT/c0_without.txt") <(sed 's/ (.*//' "$OUT/c0_with_q0ab.txt") > "$OUT/c0_diff.txt" && log "Phase C results identical with and without Q0: yes" || { log "Phase C results identical with and without Q0: NO"; cat "$OUT/c0_diff.txt" | tee -a "$OUT/run.log"; }
[ "$(q -c "$FP")" = "$FP0" ] && log "state after rolled-back stages equals pre: yes" || log "state after rolled-back stages equals pre: NO"

log "== Rollback cycle (committed in the throwaway container)"
q -1 < $MIGA > /dev/null 2>"$OUT/rb_a.err" && log "apply M-Q0a: ok" || log "apply M-Q0a: FAIL $(head -1 "$OUT/rb_a.err")"
FPA=$(q -c "$FP"); log "fingerprint after M-Q0a: $FPA"
q -1 < $MIGB > /dev/null 2>"$OUT/rb_b.err" && log "apply M-Q0b: ok" || log "apply M-Q0b: FAIL $(head -1 "$OUT/rb_b.err")"
FPB=$(q -c "$FP"); log "fingerprint after M-Q0b: $FPB (differs from M-Q0a-only: $([ "$FPB" != "$FPA" ] && echo yes || echo NO))"
log "policies after M-Q0b: $(q -c "$POL")"
q -1 < $MIGB > /dev/null 2>"$OUT/rb_b2.err" && log "M-Q0b re-run: ok" || log "M-Q0b re-run: FAIL $(head -1 "$OUT/rb_b2.err")"
[ "$(q -c "$FP")" = "$FPB" ] && log "M-Q0b re-run changed nothing: yes" || log "M-Q0b re-run changed nothing: NO"
q -1 < $RBKA > /dev/null 2>"$OUT/rb_rbka_refused.err" && log "M-Q0a rollback while M-Q0b applied: NOT REFUSED" || { grep -q q0a_rollback_refused "$OUT/rb_rbka_refused.err" && log "M-Q0a rollback while M-Q0b applied: refused" || log "M-Q0a rollback while M-Q0b applied: FAIL other error $(head -1 "$OUT/rb_rbka_refused.err")"; }
[ "$(q -c "$FP")" = "$FPB" ] && log "refused rollback changed nothing: yes" || log "refused rollback changed nothing: NO"
q -1 < $RBKB > /dev/null 2>"$OUT/rb_rbkb.err" && log "M-Q0b rollback: ok" || log "M-Q0b rollback: FAIL $(head -1 "$OUT/rb_rbkb.err")"
FPR=$(q -c "$FP"); log "fingerprint after M-Q0b rollback: $FPR (equals M-Q0a-only: $([ "$FPR" = "$FPA" ] && echo yes || echo NO))"
log "policies after M-Q0b rollback (Q0-T10): $(q -c "$POL")"
q -1 < $RBKB > /dev/null 2>"$OUT/rb_rbkb2.err" && log "M-Q0b rollback re-run: ok (no-op)" || log "M-Q0b rollback re-run: FAIL $(head -1 "$OUT/rb_rbkb2.err")"
[ "$(q -c "$FP")" = "$FPA" ] && log "M-Q0b rollback re-run changed nothing: yes" || log "M-Q0b rollback re-run changed nothing: NO"
q -1 < $MIGB > /dev/null 2>"$OUT/rb_b3.err" && log "M-Q0b re-apply: ok" || log "M-Q0b re-apply: FAIL $(head -1 "$OUT/rb_b3.err")"
[ "$(q -c "$FP")" = "$FPB" ] && log "fingerprint after re-apply equals first apply: yes" || log "fingerprint after re-apply equals first apply: NO"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local q0.stage = 'post';"; cat $T/30_q0b_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_q0b_reapply.txt"
log "GREEN after re-apply (committed migrations): $(cnt "$OUT/green_q0b_reapply.txt")"
q -1 < $RBKB > /dev/null 2>&1 && log "final M-Q0b rollback: ok"
q -1 < $RBKA > /dev/null 2>&1 && log "final M-Q0a rollback: ok"
[ "$(q -c "$FP")" = "$FP0" ] && log "final state equals pre: yes" || log "final state equals pre: NO"

log "== Fail-closed"
out=$( { echo "begin;"; cat $MIGB; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0b_precondition_failed: M-Q0a read RPCs missing' && log "M-Q0b without M-Q0a: aborted" || log "M-Q0b without M-Q0a: NOT ABORTED"
out=$( { echo "begin;"; cat $MIGA; echo "alter policy sales_opportunities_select on public.sales_opportunities using (app.has_min_role('editor'::public.user_role) and app.has_any_module_access(array['sales','invoices'], 'view'));"; cat $MIGB; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0b_precondition_failed: sales_opportunities.sales_opportunities_select is not the reviewed pre-state' && log "drifted opportunity policy: aborted" || log "drifted opportunity policy: NOT ABORTED"
out=$( { echo "begin;"; cat $MIGA; echo "create policy q0b_extra on public.sales_lead_metadata for select to authenticated using (true);"; cat $MIGB; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0b_precondition_failed: unexpected extra SELECT/ALL policy' && log "extra permissive SELECT policy: aborted" || log "extra permissive SELECT policy: NOT ABORTED"
out=$( { echo "begin;"; cat $MIGA; cat $MIGB; echo "alter policy sales_lead_metadata_select on public.sales_lead_metadata using (true);"; cat $RBKB; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0b_rollback_refused: sales_lead_metadata_select' && log "rollback over a later policy change: refused" || log "rollback over a later policy change: NOT REFUSED"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"
