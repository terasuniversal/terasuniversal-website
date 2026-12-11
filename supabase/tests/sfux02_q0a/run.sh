#!/usr/bin/env bash
# SF-UX02 Q0 M-Q0a local PostgreSQL regression (OWNER-CRM-Q0-Q1-PHASED-20261210 §3). Docker only, --network none.
#   bash supabase/tests/sfux02_q0a/run.sh [container] [evidence-dir]
# 1. build_full.sh = Baseline V3 + every later migration (= Production function set, V-0); SKIP_BUILD=1 reuses it.
# 2. RED: seed + suite, migration absent. 3. GREEN: seed + migration + suite. 4. Report parity (node harness).
# 5. M-C0 regression: Phase C suite with M-Q0a applied. 6. Rollback cycle with a global fingerprint.
# 7. Fail-closed preconditions. Every step except 6 runs in a rolled-back transaction.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-q0adev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_q0a
MIG=supabase/migrations/20261211090000_sfux02_q0a_finance_read_rpcs.sql
RBK=docs/security/crm-rbac/20261211090000_sfux02_q0a_finance_read_rpcs.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
cnt(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail"; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { bash supabase/tests/sfux02_c0/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
log "fixture: $(q -c "select count(*)||' migrations, max '||max(version) from supabase_migrations.schema_migrations")"
# Global fingerprint: every public policy, every public/app function (definition, owner, ACL), public table grants.
FP="select md5((select coalesce(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||permissive||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by tablename, policyname),'') from pg_policies where schemaname='public')
 ||(select string_agg(p.oid::regprocedure::text||'|'||md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,''), E'\n' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prokind='f')
 ||(select string_agg(c.relname||'|'||coalesce(c.relacl::text,''), E'\n' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v')))"
FP0=$(q -c "$FP"); log "global fingerprint pre: $FP0"
log "O-1 convert_lead_to_opportunity_unguarded md5: $(q -c "select md5(pg_get_functiondef('public.convert_lead_to_opportunity_unguarded'::regproc))")"
log "F-Q0A-1 create_internal_sales_lead_unguarded md5 (local): $(q -c "select md5(pg_get_functiondef(p.oid)) from pg_proc p where p.proname='create_internal_sales_lead_unguarded'")"

log "== RED (migration absent)"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local q0.stage = 'pre';"; cat $T/20_q0a_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/red.txt" >> "$OUT/run.log"
log "RED: $(cnt "$OUT/red.txt")"

log "== GREEN (M-Q0a applied)"
{ echo "begin;"; cat $T/10_seed.sql; cat $MIG; echo "set local q0.stage = 'post';"; cat $T/20_q0a_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/green.txt" >> "$OUT/run.log"
log "GREEN: $(cnt "$OUT/green.txt")"

log "== Report parity (Q0-T6)"
node --experimental-strip-types --no-warnings --import ./$T/register.mjs $T/parity.mts $C > "$OUT/parity.txt" 2>&1
grep -E '^(fixture|CHECK FAIL|PARITY)' "$OUT/parity.txt" | tee -a "$OUT/run.log"

log "== M-C0 regression (Phase C suite, post stage)"
{ echo "begin; set local c0.stage = 'post';"; cat supabase/tests/sfux02_c0/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/c0_without_q0a.txt"
log "Phase C suite without M-Q0a: $(cnt "$OUT/c0_without_q0a.txt")"
{ echo "begin;"; cat $MIG; echo "set local c0.stage = 'post';"; cat supabase/tests/sfux02_c0/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/c0_with_q0a.txt"
log "Phase C suite with M-Q0a:    $(cnt "$OUT/c0_with_q0a.txt")"
diff <(sed 's/ (.*//' "$OUT/c0_without_q0a.txt") <(sed 's/ (.*//' "$OUT/c0_with_q0a.txt") > /dev/null && log "Phase C results identical with and without M-Q0a: yes" || log "Phase C results identical with and without M-Q0a: NO"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after rolled-back stages equals pre: yes" || log "state after rolled-back stages equals pre: NO"

log "== Rollback cycle (committed in the throwaway container)"
q -1 < $MIG > /dev/null 2>"$OUT/rb_apply.err" && log "apply: ok" || log "apply: FAIL $(head -1 "$OUT/rb_apply.err")"
FP1=$(q -c "$FP"); log "fingerprint after apply: $FP1 (differs from pre: $([ "$FP1" != "$FP0" ] && echo yes || echo NO))"
log "functions added: $(q -c "select string_agg(p.proname, ',' order by p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname in ('get_opportunity_refs','get_quotation_customer_fallback','list_quotable_opportunities','get_sales_report_metrics')")"
q -1 < $MIG > /dev/null 2>"$OUT/rb_rerun.err" && log "idempotent re-run: ok" || log "idempotent re-run: FAIL $(head -1 "$OUT/rb_rerun.err")"
[ "$(q -c "$FP")" = "$FP1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
q -1 < $RBK > /dev/null 2>"$OUT/rb_rbk.err" && log "rollback: ok" || log "rollback: FAIL $(head -1 "$OUT/rb_rbk.err")"
FP2=$(q -c "$FP"); log "fingerprint after rollback: $FP2 (equals pre: $([ "$FP2" = "$FP0" ] && echo yes || echo NO))"
q -1 < $RBK > /dev/null 2>"$OUT/rb_rbk2.err" && log "rollback re-run: ok (no-op)" || log "rollback re-run: FAIL $(head -1 "$OUT/rb_rbk2.err")"
[ "$(q -c "$FP")" = "$FP0" ] && log "rollback re-run changed nothing: yes" || log "rollback re-run changed nothing: NO"
q -1 < $MIG > /dev/null 2>"$OUT/rb_reapply.err" && log "re-apply: ok" || log "re-apply: FAIL $(head -1 "$OUT/rb_reapply.err")"
[ "$(q -c "$FP")" = "$FP1" ] && log "fingerprint after re-apply equals first apply: yes" || log "fingerprint after re-apply equals first apply: NO"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local q0.stage = 'post';"; cat $T/20_q0a_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"
log "GREEN after re-apply: $(cnt "$OUT/green_reapply.txt")"
q -1 < $RBK > /dev/null 2>&1 && log "final rollback to pre state: ok"
[ "$(q -c "$FP")" = "$FP0" ] && log "final state equals pre: yes" || log "final state equals pre: NO"

log "== Fail-closed"
out=$( { echo "begin;"; echo "create function public.get_opportunity_refs(p_ids text) returns int language sql as 'select 1';"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0a_precondition_failed: unexpected overload' && log "foreign overload present: aborted" || log "foreign overload present: NOT ABORTED"
out=$( { echo "begin;"; echo "alter table public.sales_quotations rename column customer_phone to customer_phone_x;"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0a_precondition_failed: expected columns' && log "expected column missing: aborted" || log "expected column missing: NOT ABORTED"
out=$( { echo "begin;"; cat $MIG; echo "alter policy sales_opportunities_select on public.sales_opportunities using (app.has_min_role('editor'::public.user_role) and app.has_any_module_access(array['sales','sales_opportunities'], 'view'));"; cat $RBK; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'q0a_rollback_refused' && log "rollback with M-Q0b-style narrowed policy: refused" || log "rollback with M-Q0b-style narrowed policy: NOT REFUSED"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"
