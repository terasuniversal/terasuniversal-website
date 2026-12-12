#!/usr/bin/env bash
# SF-UX02 ONB-1 local PostgreSQL regression (OWNER GO-ONB1-LOCAL, as-received e174f63a; plan v1 + v1.1). Docker only,
# --network none.   bash supabase/tests/sfux02_onb1/run.sh [container] [evidence-dir]
# 1. build_full.sh = Baseline V3 + every later migration up to, not including, M-ONB1a (STOP_BEFORE): the pre-ONB-1
#    state (Q1 included). SKIP_BUILD=1 reuses the container. Pins checked against the Production CAT-READ values.
# 2. RED: seed + suite, ONB-1 absent. 3. GREEN: seed + M-ONB1a/b + suite.
# 4. Regression with and without ONB-1: sfux02_q1, sfux02_q0a, Phase C M-C0, crm_rbac matrix.
# 5. Rollback cycle, committed in the throwaway container, with a global fingerprint. 6. Fail-closed.
# Every step except 5 runs in a rolled-back transaction. conc.sh (T5, T14) runs after this script.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-onb1dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_onb1; M=supabase/migrations; R=docs/security/crm-rbac
MA=$M/20261213090000_sfux02_onb1a_link_opportunity_company.sql; RA=$R/20261213090000_sfux02_onb1a_link_opportunity_company.rollback.sql
MB=$M/20261213100000_sfux02_onb1b_create_company_and_link.sql;  RB=$R/20261213100000_sfux02_onb1b_create_company_and_link.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
cnt(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail, $(grep -c 'ERROR' "$1") error"; }
allonb1(){ cat $MA $MB; }
: > "$OUT/run.log"; log "evidence dir set"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261213090000 bash supabase/tests/sfux02_c0/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
log "fixture: $(q -c "select count(*)||' migrations, max '||max(version) from supabase_migrations.schema_migrations")"
# Fail closed: every stage below assumes the pre-ONB-1 state with the Production pins (CAT-READ_v2 RESULT 9e3ffb7c).
PINS="select (select md5(qual)||'/'||md5(with_check) from pg_policies where schemaname='public' and tablename='sales_opportunities' and policyname='sales_opportunities_update')
 ||' guard='||md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure))
 ||' can_module='||md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure))
 ||' is_admin='||md5(pg_get_functiondef('app.is_admin()'::regprocedure))
 ||' is_editor='||md5(pg_get_functiondef('app.is_editor()'::regprocedure))
 ||' normalize='||md5(pg_get_functiondef('app.normalize_company_name(text)'::regprocedure))
 ||' hmal='||md5(pg_get_functiondef('public.has_module_access_level(text,text)'::regprocedure))
 ||' co_insert='||(select md5(with_check) from pg_policies where schemaname='public' and tablename='companies' and policyname='companies_admin_insert')
 ||' co_read='||(select md5(qual) from pg_policies where schemaname='public' and tablename='companies' and policyname='companies_staff_read')"
WANT="bdf40f1e9fef9aae4e769d43df2a1af5/bdf40f1e9fef9aae4e769d43df2a1af5 guard=8e44cd61066cb9c2c45ec4820b732657 can_module=50ea917fdb67c57330874adebe94af76 is_admin=05df3af76a09da18292dde6a289eca14 is_editor=26c136a7ff70197e2e8cc8505e765690 normalize=e606d22333ea4c23030924e946839c49 hmal=e8bfd6dc1056d5ef621f0e8f6b44df5c co_insert=591e7620755b7589e6e00d425387792a co_read=aa82bd4e2529fbbb404b76318ac7352f"
[ "$(q -c "select count(*) from supabase_migrations.schema_migrations where version >= '20261213090000'")" = 0 ] \
  && [ "$(q -c "select count(*) from pg_proc where proname in ('link_opportunity_company','create_company_and_link_opportunity')")" = 0 ] \
  || { log "FAIL fixture is not the pre-ONB-1 state; use a fresh container"; exit 1; }
[ "$(q -c "$PINS")" = "$WANT" ] && log "fixture pins equal the Production CAT-READ pins: yes" || { log "FAIL fixture pins differ from Production: $(q -c "$PINS")"; exit 1; }
FP="select md5((select coalesce(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||permissive||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by tablename, policyname),'') from pg_policies where schemaname='public')
 ||(select string_agg(p.oid::regprocedure::text||'|'||md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,''), E'\n' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prokind='f')
 ||(select string_agg(c.relname||'|'||coalesce(c.relacl::text,''), E'\n' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v')))"
CF="select md5((select string_agg(table_name||'.'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,''), E'\n' order by table_name, column_name) from information_schema.columns where table_schema='public')
 ||(select string_agg(conrelid::regclass::text||'|'||conname||'|'||pg_get_constraintdef(oid), E'\n' order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace))"
FP0=$(q -c "$FP"); CF0=$(q -c "$CF"); log "global fingerprint pre: $FP0; columns/constraints pre: $CF0"

log "== RED (ONB-1 absent)"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local onb1.stage = 'pre';"; cat $T/20_onb1_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/red.txt" >> "$OUT/run.log"
log "RED: $(cnt "$OUT/red.txt")"

log "== GREEN (M-ONB1a/b applied)"
{ echo "begin;"; cat $T/10_seed.sql; allonb1; echo "set local onb1.stage = 'post';"; cat $T/20_onb1_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/green.txt" >> "$OUT/run.log"
log "GREEN: $(cnt "$OUT/green.txt")"

log "== Regression with and without ONB-1 (results compared line by line, details stripped)"
reg(){ # name, stage-setup, files...
  local name=$1 setup=$2; shift 2
  { echo "begin;"; echo "$setup"; cat "$@"; echo "rollback;"; } | q 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|FAIL|GRID|TOTAL|ERROR)' > "$OUT/reg_${name}_without.txt"
  { echo "begin;"; allonb1; echo "$setup"; cat "$@"; echo "rollback;"; } | q 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|FAIL|GRID|TOTAL|ERROR)' > "$OUT/reg_${name}_with.txt"
  log "$name without ONB-1: $(grep -cE 'CHECK PASS|^GRID' "$OUT/reg_${name}_without.txt") ok-lines, $(grep -cE 'CHECK FAIL|^FAIL' "$OUT/reg_${name}_without.txt") fail-lines, $(grep -c ERROR "$OUT/reg_${name}_without.txt") error; $(grep '^TOTAL' "$OUT/reg_${name}_without.txt" | tr '\n' ' ')"
  log "$name with ONB-1:    $(grep -cE 'CHECK PASS|^GRID' "$OUT/reg_${name}_with.txt") ok-lines, $(grep -cE 'CHECK FAIL|^FAIL' "$OUT/reg_${name}_with.txt") fail-lines, $(grep -c ERROR "$OUT/reg_${name}_with.txt") error; $(grep '^TOTAL' "$OUT/reg_${name}_with.txt" | tr '\n' ' ')"
  diff <(sed 's/ (.*//' "$OUT/reg_${name}_without.txt") <(sed 's/ (.*//' "$OUT/reg_${name}_with.txt") > "$OUT/reg_${name}.diff" && log "$name results identical with and without ONB-1: yes" || log "$name results identical with and without ONB-1: NO (see reg_${name}.diff)"
}
reg q1 "set local q1.stage = 'post';" supabase/tests/sfux02_q1/10_seed.sql supabase/tests/sfux02_q1/20_q1_suite.sql
reg q0a "set local q0.stage = 'post';" supabase/tests/sfux02_q0a/10_seed.sql supabase/tests/sfux02_q0a/20_q0a_suite.sql
reg c0 "set local c0.stage = 'post';" supabase/tests/sfux02_c0/10_c0_suite.sql
RT=supabase/tests/crm_rbac
printf "select * from rbac_test.run('F');\nselect rbac_test.checks('F');\nselect * from rbac_test.m10('F');\nselect * from rbac_test.m11('F');\n" > "$OUT/rbac_tail.sql"
reg crm_rbac "" $RT/10_seed.sql $RT/20_matrix.sql $RT/30_checks.sql $RT/40_m10.sql $RT/50_m11.sql "$OUT/rbac_tail.sql"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after rolled-back stages equals pre: yes" || log "state after rolled-back stages equals pre: NO"

log "== Rollback cycle (committed in the throwaway container)"
st(){ q -1 < "$2" > /dev/null 2>"$OUT/rb_$1.err" && log "$1: ok$(grep -h 'NOTICE' "$OUT/rb_$1.err" | sed 's/.*NOTICE:  / - /' | head -1)" || log "$1: FAIL $(grep -m1 ERROR "$OUT/rb_$1.err")"; }
st apply_a $MA; st apply_b $MB
FP1=$(q -c "$FP"); log "fingerprint after apply: $FP1 (differs from pre: $([ "$FP1" != "$FP0" ] && echo yes || echo NO)); pins unchanged: $([ "$(q -c "$PINS")" = "$WANT" ] && echo yes || echo NO)"
st rerun_a $MA; st rerun_b $MB
[ "$(q -c "$FP")" = "$FP1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
st rollback_b $RB; st rollback_a $RA
FP2=$(q -c "$FP"); log "fingerprint after rollback: $FP2 (equals pre: $([ "$FP2" = "$FP0" ] && echo yes || echo NO)); columns/constraints equal pre: $([ "$(q -c "$CF")" = "$CF0" ] && echo yes || echo NO)"
st rerun_rollback_b $RB; st rerun_rollback_a $RA
[ "$(q -c "$FP")" = "$FP0" ] && log "rollback re-run changed nothing: yes" || log "rollback re-run changed nothing: NO"
st reapply_a $MA; st reapply_b $MB
[ "$(q -c "$FP")" = "$FP1" ] && log "fingerprint after re-apply equals first apply: yes" || log "fingerprint after re-apply equals first apply: NO"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local onb1.stage = 'post';"; cat $T/20_onb1_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"
log "GREEN after re-apply (migrations committed): $(cnt "$OUT/green_reapply.txt")"
st final_rollback_b $RB; st final_rollback_a $RA
[ "$(q -c "$FP")" = "$FP0" ] && log "final state equals pre: yes" || log "final state equals pre: NO"

log "== Fail-closed (each in a rolled-back transaction; nothing may change)"
drift(){ # regprocedure -> SQL that appends a comment line to the function body
  echo "do \$d\$ begin execute replace(pg_get_functiondef('$1'::regprocedure), (select prosrc from pg_proc where oid='$1'::regprocedure), (select prosrc from pg_proc where oid='$1'::regprocedure)||E'\n-- drift\n'); end \$d\$;"; }
fc(){ # label, expected text, sql...
  local label=$1 want=$2; shift 2
  out=$( { echo "begin;"; for x in "$@"; do if [ -f "$x" ]; then cat "$x"; else echo "$x"; fi; done; echo "rollback;"; } | q 2>&1 )
  echo "$out" | grep -q "$want" && log "$label: aborted ($want)" || log "$label: NOT ABORTED ($(echo "$out" | grep -m1 ERROR | cut -c1-100))"
}
fc "M-ONB1a on a drifted won UPDATE policy" "onb1a_precondition_failed: sales_opportunities_update" "alter policy sales_opportunities_update on public.sales_opportunities using (true);" $MA
fc "M-ONB1a with a second UPDATE policy" "onb1a_precondition_failed: sales_opportunities_update" "create policy o1_extra on public.sales_opportunities for update using (false);" $MA
fc "M-ONB1a on a drifted guard" "onb1a_precondition_failed: guard_sales_revenue_mutation" "$(drift 'app.guard_sales_revenue_mutation()')" $MA
fc "M-ONB1a on a drifted can_module" "onb1a_precondition_failed: app.can_module" "$(drift 'app.can_module(text,text)')" $MA
fc "M-ONB1a on a drifted is_editor" "onb1a_precondition_failed: app.is_editor" "$(drift 'app.is_editor()')" $MA
fc "M-ONB1a on a drifted companies_staff_read" "onb1a_precondition_failed: companies_staff_read" "alter policy companies_staff_read on public.companies using (true);" $MA
fc "M-ONB1a over a foreign same-signature function" "onb1a_precondition_failed: link_opportunity_company exists" "create function public.link_opportunity_company(a uuid, b uuid) returns jsonb language sql as 'select null::jsonb';" $MA
fc "M-ONB1a with a foreign overload" "onb1a_precondition_failed: unexpected overload" "create function public.link_opportunity_company(a text) returns int language sql as 'select 1';" $MA
fc "M-ONB1b on a drifted companies INSERT policy" "onb1b_precondition_failed: companies_admin_insert" "alter policy companies_admin_insert on public.companies with check (app.is_admin());" $MB
fc "M-ONB1b on a drifted is_admin" "onb1b_precondition_failed: an authorisation helper" "$(drift 'app.is_admin()')" $MB
fc "M-ONB1b on a drifted has_module_access_level" "onb1b_precondition_failed: an authorisation helper" "$(drift 'public.has_module_access_level(text,text)')" $MB
fc "M-ONB1b on a drifted normaliser" "onb1b_precondition_failed: app.normalize_company_name" "$(drift 'app.normalize_company_name(text)')" $MB
fc "M-ONB1b on a drifted won UPDATE policy" "onb1b_precondition_failed: sales_opportunities_update" "alter policy sales_opportunities_update on public.sales_opportunities with check (true);" $MB
fc "M-ONB1b with a foreign overload" "onb1b_precondition_failed: unexpected overload" "create function public.create_company_and_link_opportunity(a text) returns int language sql as 'select 1';" $MB
fc "M-ONB1a rollback on a drifted post-state" "onb1a_rollback_refused" $MA "$(drift 'public.link_opportunity_company(uuid,uuid)')" $RA
fc "M-ONB1b rollback on a drifted post-state" "onb1b_rollback_refused" $MB "$(drift 'public.create_company_and_link_opportunity(uuid,jsonb)')" $RB
[ "$(q -c "$FP")" = "$FP0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"
