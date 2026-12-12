#!/usr/bin/env bash
# SF-UX02 Q1 local PostgreSQL regression (OWNER GO-Q1-LOCAL v1.1; readiness v1.1 §5 and §11). Docker only, --network none.
#   bash supabase/tests/sfux02_q1/run.sh [container] [evidence-dir]
# 1. build_full.sh = Baseline V3 + every later migration up to, not including, M-Q1a (STOP_BEFORE), so the fixture is
#    the pre-Q1 state even though the Q1 files are in the repo; SKIP_BUILD=1 reuses the container.
# 2. RED: seed + suite, Q1 absent. 3. GREEN: seed + M-Q1a..d + suite. 4. T-28 report key diff (before/after M-Q1d).
# 5. Regression with and without Q1: sfux02_q0a suite, Phase C M-C0 suite, crm_rbac matrix (incl. M-05/M-10/M-11).
# 6. T-29 rollback cycle, committed in the throwaway container, with a global fingerprint. 7. Fail-closed.
# Every step except 6 runs in a rolled-back transaction. conc.sh (T-12, T-25 real path) runs after this script.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-q1dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_q1; M=supabase/migrations; R=docs/security/crm-rbac
QA=$M/20261212090000_sfux02_q1a_intake_channel.sql;           RA=$R/20261212090000_sfux02_q1a_intake_channel.rollback.sql
QB=$M/20261212100000_sfux02_q1b_convert_core_extract.sql;     RB=$R/20261212100000_sfux02_q1b_convert_core_extract.rollback.sql
QC=$M/20261212110000_sfux02_q1c_finance_quotation_intake.sql; RC=$R/20261212110000_sfux02_q1c_finance_quotation_intake.rollback.sql
QD=$M/20261212120000_sfux02_q1d_report_intake_channel.sql;    RD=$R/20261212120000_sfux02_q1d_report_intake_channel.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR|T28)'; }
cnt(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail, $(grep -c 'ERROR' "$1") error"; }
allq1(){ cat $QA $QB $QC $QD; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261212090000 bash supabase/tests/sfux02_c0/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
log "fixture: $(q -c "select count(*)||' migrations, max '||max(version) from supabase_migrations.schema_migrations")"
# Fail closed: every stage below assumes the pre-Q1 state.
[ "$(q -c "select count(*) from supabase_migrations.schema_migrations where version >= '20261212090000'")" = 0 ] \
  && [ "$(q -c "select count(*) from information_schema.columns where table_schema='public' and table_name='sales_internal_lead_sources' and column_name='intake_channel'")" = 0 ] \
  || { log "FAIL fixture is not the pre-Q1 state (a Q1 migration or the intake_channel column is present); use a fresh container"; exit 1; }
# Global fingerprint: every public policy, every public/app function (definition, owner, ACL), public table/view grants.
FP="select md5((select coalesce(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||permissive||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by tablename, policyname),'') from pg_policies where schemaname='public')
 ||(select string_agg(p.oid::regprocedure::text||'|'||md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,''), E'\n' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prokind='f')
 ||(select string_agg(c.relname||'|'||coalesce(c.relacl::text,''), E'\n' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v')))"
# Column/constraint fingerprint without the one column M-Q1a adds (its rollback keeps it by design, CLAUDE.md §11 rule 5).
CF="select md5((select string_agg(table_name||'.'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,''), E'\n' order by table_name, column_name) from information_schema.columns where table_schema='public' and not (table_name='sales_internal_lead_sources' and column_name='intake_channel'))
 ||(select string_agg(conrelid::regclass::text||'|'||conname||'|'||pg_get_constraintdef(oid), E'\n' order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace and conname<>'sales_internal_lead_sources_intake_channel_check'))"
MD5S="select 'convert_unguarded='||md5(pg_get_functiondef('public.convert_lead_to_opportunity_unguarded(uuid,text,date,numeric)'::regprocedure))||' lead_unguarded='||md5(pg_get_functiondef('public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)'::regprocedure))||' report_prosrc_lf='||(select md5(replace(prosrc,chr(13),'')) from pg_proc where oid='public.get_sales_report_metrics(timestamptz,timestamptz)'::regprocedure)"
FP0=$(q -c "$FP"); CF0=$(q -c "$CF"); log "global fingerprint pre: $FP0; columns/constraints pre: $CF0"
log "QC-5 md5 before: $(q -c "$MD5S")"

log "== RED (Q1 absent)"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local q1.stage = 'pre';"; cat $T/20_q1_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/red.txt" >> "$OUT/run.log"
log "RED: $(cnt "$OUT/red.txt")"

log "== GREEN (M-Q1a..d applied)"
{ echo "begin;"; cat $T/10_seed.sql; allq1; echo "set local q1.stage = 'post';"; cat $T/20_q1_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/green.txt" >> "$OUT/run.log"
log "GREEN: $(cnt "$OUT/green.txt")"

log "== T-28 report output keys before/after M-Q1d v2 (QC-1, N639-1, D-Q1-4 (b), N645-3)"
{ echo "begin;"; cat $T/10_seed.sql $QA $QB $QC $T/30_t28_before.sql $QD $T/31_t28_after.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/t28.txt" >> "$OUT/run.log"
log "T-28: $(cnt "$OUT/t28.txt")"

log "== Regression with and without Q1 (results compared line by line, details stripped)"
reg(){ # name, stage-setup, files...
  local name=$1 setup=$2; shift 2
  { echo "begin;"; echo "$setup"; cat "$@"; echo "rollback;"; } | q 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|FAIL|GRID|TOTAL|ERROR)' > "$OUT/reg_${name}_without.txt"
  { echo "begin;"; allq1; echo "$setup"; cat "$@"; echo "rollback;"; } | q 2>&1 | sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|FAIL|GRID|TOTAL|ERROR)' > "$OUT/reg_${name}_with.txt"
  log "$name without Q1: $(grep -cE 'CHECK PASS|^GRID' "$OUT/reg_${name}_without.txt") ok-lines, $(grep -cE 'CHECK FAIL|^FAIL' "$OUT/reg_${name}_without.txt") fail-lines, $(grep -c ERROR "$OUT/reg_${name}_without.txt") error; $(grep '^TOTAL' "$OUT/reg_${name}_without.txt" | tr '\n' ' ')"
  log "$name with Q1:    $(grep -cE 'CHECK PASS|^GRID' "$OUT/reg_${name}_with.txt") ok-lines, $(grep -cE 'CHECK FAIL|^FAIL' "$OUT/reg_${name}_with.txt") fail-lines, $(grep -c ERROR "$OUT/reg_${name}_with.txt") error; $(grep '^TOTAL' "$OUT/reg_${name}_with.txt" | tr '\n' ' ')"
  diff <(sed 's/ (.*//' "$OUT/reg_${name}_without.txt") <(sed 's/ (.*//' "$OUT/reg_${name}_with.txt") > "$OUT/reg_${name}.diff" && log "$name results identical with and without Q1: yes" || log "$name results identical with and without Q1: NO (see reg_${name}.diff)"
}
reg q0a "set local q0.stage = 'post';" supabase/tests/sfux02_q0a/10_seed.sql supabase/tests/sfux02_q0a/20_q0a_suite.sql
reg c0 "set local c0.stage = 'post';" supabase/tests/sfux02_c0/10_c0_suite.sql
RT=supabase/tests/crm_rbac
printf "select * from rbac_test.run('F');\nselect rbac_test.checks('F');\nselect * from rbac_test.m10('F');\nselect * from rbac_test.m11('F');\n" > "$OUT/rbac_tail.sql"
reg crm_rbac "" $RT/10_seed.sql $RT/20_matrix.sql $RT/30_checks.sql $RT/40_m10.sql $RT/50_m11.sql "$OUT/rbac_tail.sql"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after rolled-back stages equals pre: yes" || log "state after rolled-back stages equals pre: NO"

log "== T-29 rollback cycle (committed in the throwaway container)"
st(){ q -1 < "$2" > /dev/null 2>"$OUT/rb_$1.err" && log "$1: ok$(grep -h 'NOTICE' "$OUT/rb_$1.err" | sed 's/.*NOTICE:  / - /' | head -1)" || log "$1: FAIL $(grep -m1 ERROR "$OUT/rb_$1.err")"; }
st apply_a $QA; st apply_b $QB; st apply_c $QC; st apply_d $QD
FP1=$(q -c "$FP"); log "fingerprint after apply: $FP1 (differs from pre: $([ "$FP1" != "$FP0" ] && echo yes || echo NO))"
log "QC-5 md5 after apply: $(q -c "$MD5S")"
st rerun_a $QA; st rerun_b $QB; st rerun_c $QC; st rerun_d $QD
[ "$(q -c "$FP")" = "$FP1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
st rollback_d $RD; st rollback_c $RC; st rollback_b $RB; st rollback_a $RA
FP2=$(q -c "$FP"); log "fingerprint after rollback: $FP2 (equals pre: $([ "$FP2" = "$FP0" ] && echo yes || echo NO)); columns/constraints equal pre apart from intake_channel: $([ "$(q -c "$CF")" = "$CF0" ] && echo yes || echo NO)"
log "intake_channel column after rollback (kept by design): $(q -c "select count(*) from information_schema.columns where table_name='sales_internal_lead_sources' and column_name='intake_channel'")"
log "QC-5 md5 after rollback: $(q -c "$MD5S")"
st rerun_rollback_d $RD; st rerun_rollback_c $RC; st rerun_rollback_b $RB; st rerun_rollback_a $RA
[ "$(q -c "$FP")" = "$FP0" ] && log "rollback re-run changed nothing: yes" || log "rollback re-run changed nothing: NO"
st reapply_a $QA; st reapply_b $QB; st reapply_c $QC; st reapply_d $QD
[ "$(q -c "$FP")" = "$FP1" ] && log "fingerprint after re-apply equals first apply: yes" || log "fingerprint after re-apply equals first apply: NO"
{ echo "begin;"; cat $T/10_seed.sql; echo "set local q1.stage = 'post';"; cat $T/20_q1_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"
log "GREEN after re-apply (migrations committed): $(cnt "$OUT/green_reapply.txt")"
st final_rollback_d $RD; st final_rollback_c $RC; st final_rollback_b $RB; st final_rollback_a $RA
[ "$(q -c "$FP")" = "$FP0" ] && log "final state equals pre: yes" || log "final state equals pre: NO"

log "== Fail-closed (each in a rolled-back transaction; nothing may change)"
# The rollback cycle kept the M-Q1a column; the 'without M-Q1a' cases drop it inside their own rolled-back transaction.
NOCOL="alter table public.sales_internal_lead_sources drop column if exists intake_channel;"
drift(){ # regprocedure -> SQL that appends a comment line to the function body
  echo "do \$d\$ begin execute replace(pg_get_functiondef('$1'::regprocedure), (select prosrc from pg_proc where oid='$1'::regprocedure), (select prosrc from pg_proc where oid='$1'::regprocedure)||E'\n-- drift\n'); end \$d\$;"; }
fc(){ # label, expected text, sql...
  local label=$1 want=$2; shift 2
  out=$( { echo "begin;"; for x in "$@"; do if [ -f "$x" ]; then cat "$x"; else echo "$x"; fi; done; echo "rollback;"; } | q 2>&1 )
  echo "$out" | grep -q "$want" && log "$label: aborted ($want)" || log "$label: NOT ABORTED ($(echo "$out" | grep -m1 ERROR | cut -c1-100))"
}
fc "M-Q1b on a drifted convert _unguarded" "q1b_precondition_failed: .* is not the reviewed pre-state" $QA "$(drift 'public.convert_lead_to_opportunity_unguarded(uuid,text,date,numeric)')" $QB
fc "M-Q1c on a drifted lead core (neither pin)" "q1c_precondition_failed: create_internal_sales_lead_unguarded is not a reviewed body" $QA $QB "$(drift 'public.create_internal_sales_lead_unguarded(text,text,text,text,text,text,text,uuid,text)')" $QC
fc "M-Q1c without M-Q1b" "q1c_precondition_failed: M-Q1b core missing" $QA $QC
fc "M-Q1c without M-Q1a" "q1c_precondition_failed: M-Q1a intake_channel missing" "$NOCOL" $QB $QC
fc "M-Q1c with the core granted to authenticated" "q1c_precondition_failed: M-Q1b core missing or granted" $QA $QB "grant execute on function public.convert_lead_to_opportunity_core(uuid,text,date,numeric) to authenticated;" $QC
fc "M-Q1c with a foreign intake overload" "q1c_precondition_failed: unexpected overload" $QA $QB "create function public.create_finance_quotation_intake(p text) returns int language sql as 'select 1';" $QC
fc "M-Q1d on a drifted report" "q1d_precondition_failed: .* is not the reviewed Q0a pre-state" $QA "$(drift 'public.get_sales_report_metrics(timestamptz,timestamptz)')" $QD
fc "M-Q1d without M-Q1a" "q1d_precondition_failed: M-Q1a intake_channel missing" "$NOCOL" $QD
fc "M-Q1a rollback while M-Q1c present" "q1a_rollback_refused: roll back M-Q1c first" $QA $QB $QC $QD $RA
fc "M-Q1a rollback while M-Q1d present" "q1a_rollback_refused: roll back M-Q1d first" $QA $QD $RA
fc "M-Q1b rollback while M-Q1c present" "q1b_rollback_refused: another function still calls the core" $QA $QB $QC $RB
fc "M-Q1b rollback on a drifted post-state" "q1b_rollback_refused: .* is not the M-Q1b post-state" $QA $QB "$(drift 'public.convert_lead_to_opportunity_unguarded(uuid,text,date,numeric)')" $RB
fc "M-Q1d rollback on a drifted post-state" "q1d_rollback_refused: .* is not the M-Q1d post-state" $QA $QD "$(drift 'public.get_sales_report_metrics(timestamptz,timestamptz)')" $RD
[ "$(q -c "$FP")" = "$FP0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"
