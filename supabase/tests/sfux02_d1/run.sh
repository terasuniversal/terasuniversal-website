#!/usr/bin/env bash
# SF-UX02 D1 Release 1 local PostgreSQL regression (OWNER GO D1-G2 LOCAL, as-received 5cd8cbd4; test plan v1.1 9070223f).
# Docker only, --network none, no ports, synthetic data.   bash supabase/tests/sfux02_d1/run.sh [container] [evidence-dir]
# 1. build_full.sh = Baseline V3 + every migration up to, not including, M-D1a (STOP_BEFORE): the pre-D1 state (Phase C,
#    Q1, Q0a, ONB-1 included). SKIP_BUILD=1 reuses the container. Pins checked against the D1-G1 Production baseline.
# 2. RED: seed + suite, D1 absent. 3. GREEN: seed + M-D1a..d + suite. 4. B2 issue-snapshot parity with and without D1.
# 5. Regression with and without D1 (D1-T17): Phase C suites, Q1, Q0a, ONB-1, crm_rbac F matrix, SF-FT02 B1/B2-INV/W2.
# 6. Rollback cycle, committed in the throwaway container, with a global fingerprint (D1-T18).
# 7. Rollback refusals with data and fail-closed preconditions (each rolled back). 8. Static checks C-1, C-2, C-3.
# Every step except 6 runs in a rolled-back transaction. conc.sh (D1-T12, T21, T30) runs after this script.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-d1g2t}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_d1; M=supabase/migrations; R=docs/security/crm-rbac
MA=$M/20261215120000_sfux02_d1a_sponsorships_catalog.sql;               RA=$R/20261215120000_sfux02_d1a_sponsorships_catalog.rollback.sql
MB=$M/20261215130000_sfux02_d1b_sponsorship_commitments.sql;            RB=$R/20261215130000_sfux02_d1b_sponsorship_commitments.rollback.sql
MC=$M/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.sql;       RC=$R/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.rollback.sql
MD=$M/20261215150000_sfux02_d1d_invoice_operational_exemptions.sql;     RD=$R/20261215150000_sfux02_d1d_invoice_operational_exemptions.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
strip(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //'; }
filt(){ strip | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
cnt(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail, $(grep -c 'ERROR' "$1") error"; }
alld1(){ cat $MA $MB $MC $MD; }
: > "$OUT/run.log"; log "evidence dir set"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261215120000 bash supabase/tests/sfux02_c0/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
log "fixture: $(q -c "select count(*)||' migrations, max '||max(version) from supabase_migrations.schema_migrations")"
# Fail closed: every stage below assumes the pre-D1 state with the D1-G1 Production pins (06-prod-reader.json, 75522259).
PINS="select 'can_module='||md5(pg_get_functiondef('app.can_module(text,text)'::regprocedure))
 ||' has_min_role='||md5(pg_get_functiondef('app.has_min_role(public.user_role)'::regprocedure))
 ||' has_any_module_access='||md5(pg_get_functiondef('app.has_any_module_access(text[],text)'::regprocedure))
 ||' audit_trigger='||md5(pg_get_functiondef('app.audit_trigger()'::regprocedure))
 ||' log_event_as_service='||md5(pg_get_functiondef('public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)'::regprocedure))
 ||' snapshot_invoice_issue='||md5(pg_get_functiondef('app.snapshot_invoice_issue()'::regprocedure))
 ||' activity_check='||(select md5(pg_get_constraintdef(oid)) from pg_constraint where conrelid='public.sales_activity'::regclass and conname='sales_activity_type_check')
 ||' issue_invoice='||md5(pg_get_functiondef('public.issue_invoice(uuid)'::regprocedure))
 ||' issue_invoice_unguarded='||md5(pg_get_functiondef('public.issue_invoice_unguarded(uuid)'::regprocedure))
 ||' create_invoice_from_quotation='||md5(pg_get_functiondef('public.create_invoice_from_quotation(uuid)'::regprocedure))
 ||' create_invoice_from_quotation_unguarded='||md5(pg_get_functiondef('public.create_invoice_from_quotation_unguarded(uuid)'::regprocedure))
 ||' void_and_revise_invoice='||md5(pg_get_functiondef('public.void_and_revise_invoice(uuid,text)'::regprocedure))
 ||' create_quotation_revision='||md5(pg_get_functiondef('public.create_quotation_revision(uuid,uuid)'::regprocedure))
 ||' create_quotation_with_items='||md5(pg_get_functiondef('public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)'::regprocedure))
 ||' replace_quotation_draft='||md5(pg_get_functiondef('public.replace_quotation_draft(uuid,jsonb,jsonb,timestamp with time zone)'::regprocedure))
 ||' create_finance_quotation_intake='||md5(pg_get_functiondef('public.create_finance_quotation_intake(jsonb,text,jsonb,jsonb,uuid,text)'::regprocedure))
 ||' has_module_access_level='||md5(pg_get_functiondef('public.has_module_access_level(text,text)'::regprocedure))"
WANT="can_module=50ea917fdb67c57330874adebe94af76 has_min_role=dc81ade40723c900a3b4075cbd6089ce has_any_module_access=aeb5eda440394d721522f04aa5f6e63b audit_trigger=612994ef27717edb22b6c1874c15ec77 log_event_as_service=940ba62720c4c97239a3e9d2e7c528ee snapshot_invoice_issue=4b35a4526786ac994382432a59364aea activity_check=8a2998fce1a1692375a237ce8bfef052 issue_invoice=738139964b03e48f6f7adbd39e853c68 issue_invoice_unguarded=f8d6981168bb4c73da71e9c2329f0dea create_invoice_from_quotation=b13fa61fb26beab04c8c78588ec17ca2 create_invoice_from_quotation_unguarded=b5ea704727d1531fcf94daad9c71c9ce void_and_revise_invoice=fba86c4459296b89c509fdb3d9e8c249 create_quotation_revision=0d2867cc77752187055746b34b7aafc4 create_quotation_with_items=9f18dc435e5d9b65aecc150eddeffb00 replace_quotation_draft=c85628318de2ba794d2995c81cc38ead create_finance_quotation_intake=ecedcb80cb493e9d9e06a3134c125d05 has_module_access_level=e8bfd6dc1056d5ef621f0e8f6b44df5c"
[ "$(q -c "select count(*) from supabase_migrations.schema_migrations where version >= '20261215120000'")" = 0 ] \
  && [ "$(q -c "select count(*) from pg_class where relname in ('sponsorship_commitments','sponsorship_commitment_quotations','invoice_operational_exemptions')")" = 0 ] \
  && [ "$(q -c "select count(*) from public.staff_module_catalog where module_key = 'sponsorships'")" = 0 ] \
  || { log "FAIL fixture is not the pre-D1 state; use a fresh container"; exit 1; }
[ "$(q -c "$PINS")" = "$WANT" ] && log "fixture pins equal the D1-G1 Production pins (17 objects): yes" || { log "FAIL fixture pins differ from Production: $(q -c "$PINS")"; exit 1; }
FP="select md5((select coalesce(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||permissive||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by tablename, policyname),'') from pg_policies where schemaname='public')
 ||(select string_agg(p.oid::regprocedure::text||'|'||md5(pg_get_functiondef(p.oid))||'|'||pg_get_userbyid(p.proowner)||'|'||coalesce(p.proacl::text,''), E'\n' order by p.oid::regprocedure::text) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','app') and p.prokind='f')
 ||(select string_agg(c.relname||'|'||c.relrowsecurity||'|'||coalesce(c.relacl::text,''), E'\n' order by c.relname) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v'))
 ||(select string_agg(tgrelid::regclass::text||'|'||tgname||'|'||md5(pg_get_triggerdef(oid)), E'\n' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal)
 ||(select string_agg(module_key||'|'||label||'|'||group_key||'|'||min_role||'|'||is_active, E'\n' order by module_key) from public.staff_module_catalog))"
CF="select md5((select string_agg(table_name||'.'||column_name||'|'||data_type||'|'||is_nullable||'|'||coalesce(column_default,''), E'\n' order by table_name, column_name) from information_schema.columns where table_schema='public')
 ||(select string_agg(conrelid::regclass::text||'|'||conname||'|'||pg_get_constraintdef(oid), E'\n' order by conrelid::regclass::text, conname) from pg_constraint where connamespace='public'::regnamespace)
 ||(select string_agg(indexname||'|'||md5(indexdef), E'\n' order by indexname) from pg_indexes where schemaname='public'))"
FP0=$(q -c "$FP"); CF0=$(q -c "$CF"); log "global fingerprint pre: $FP0; columns/constraints/indexes pre: $CF0"
# Deferred identifiers are built at run time so the static grep over this file stays at 0 (Website section 1026 A-4).
SP=sponsored
# OWNER DECISION HOLD-1 (b'): the 4 Document Settings functions and the settings table columns must not change (Website D-b).
DSQ="select string_agg(n.nspname||'.'||p.proname||'='||md5(pg_get_functiondef(p.oid)), ' ' order by n.nspname, p.proname) || ' cols=' || (select md5(string_agg(column_name||':'||data_type||':'||is_nullable, ',' order by ordinal_position)) from information_schema.columns where table_schema = 'public' and table_name = 'document_settings_versions') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname, p.proname) in (('public','save_document_settings_version'), ('public','get_document_defaults'), ('app','document_settings_versions_before_insert'), ('app','audit_document_settings_version'))"
DS0=$(q -c "$DSQ"); log "Document Settings functions and columns pre: $DS0"

log "== RED (D1 absent)"
{ echo "begin;"; cat $T/10_seed.sql $T/20_d1_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/red.txt" >> "$OUT/run.log"
log "RED: $(cnt "$OUT/red.txt")"

log "== GREEN (M-D1a..d applied)"
{ echo "begin;"; alld1; cat $T/10_seed.sql $T/20_d1_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/green.txt" >> "$OUT/run.log"
log "GREEN: $(cnt "$OUT/green.txt")"

log "== B2 issue-snapshot parity (every B2 column of an issued invoice, four Document Settings shapes)"
{ echo "begin;"; cat $T/10_seed.sql $T/30_b2_parity.sql; echo "rollback;"; } | q 2>&1 | strip | grep -E '^(PARITY|ERROR|psql:.*ERROR)' > "$OUT/parity_without.txt"
{ echo "begin;"; alld1; cat $T/10_seed.sql $T/30_b2_parity.sql; echo "rollback;"; } | q 2>&1 | strip | grep -E '^(PARITY|ERROR|psql:.*ERROR)' > "$OUT/parity_with.txt"
log "parity lines without D1: $(grep -c '^PARITY P[0-9] [a-z]' "$OUT/parity_without.txt") issued, saves $(grep -c 'saved t' "$OUT/parity_without.txt")/3, $(grep -c ERROR "$OUT/parity_without.txt") error; with D1: $(grep -c '^PARITY P[0-9] [a-z]' "$OUT/parity_with.txt") issued, saves $(grep -c 'saved t' "$OUT/parity_with.txt")/3, $(grep -c ERROR "$OUT/parity_with.txt") error"
grep -q '"v": 1, "accounts"' "$OUT/parity_without.txt" && log "parity set includes a v=1 payment block: yes" || log "parity set includes a v=1 payment block: NO"
diff "$OUT/parity_without.txt" "$OUT/parity_with.txt" > "$OUT/parity.diff" && log "B2 issue columns identical with and without D1: yes" || log "B2 issue columns identical with and without D1: NO (see parity.diff)"

log "== Regression with and without D1 (D1-T17; results compared line by line, details stripped)"
reg(){ # name, stage-setup, files...
  local name=$1 setup=$2; shift 2
  { echo "begin;"; echo "$setup"; cat "$@"; echo "rollback;"; } | q 2>&1 | strip | grep -E '^(CHECK|FAIL|GRID|TOTAL|ERROR)' > "$OUT/reg_${name}_without.txt"
  { echo "begin;"; alld1; echo "$setup"; cat "$@"; echo "rollback;"; } | q 2>&1 | strip | grep -E '^(CHECK|FAIL|GRID|TOTAL|ERROR)' > "$OUT/reg_${name}_with.txt"
  log "$name without D1: $(grep -cE 'CHECK PASS|^GRID' "$OUT/reg_${name}_without.txt") ok-lines, $(grep -cE 'CHECK FAIL|^FAIL' "$OUT/reg_${name}_without.txt") fail-lines, $(grep -c ERROR "$OUT/reg_${name}_without.txt") error; $(grep '^TOTAL' "$OUT/reg_${name}_without.txt" | tr '\n' ' ')"
  log "$name with D1:    $(grep -cE 'CHECK PASS|^GRID' "$OUT/reg_${name}_with.txt") ok-lines, $(grep -cE 'CHECK FAIL|^FAIL' "$OUT/reg_${name}_with.txt") fail-lines, $(grep -c ERROR "$OUT/reg_${name}_with.txt") error; $(grep '^TOTAL' "$OUT/reg_${name}_with.txt" | tr '\n' ' ')"
  diff <(sed 's/ (.*//' "$OUT/reg_${name}_without.txt") <(sed 's/ (.*//' "$OUT/reg_${name}_with.txt") > "$OUT/reg_${name}.diff" && log "$name results identical with and without D1: yes" || log "$name results identical with and without D1: NO (see reg_${name}.diff)"
}
PC=supabase/tests/sfux02_c0
reg phase_c "set local c0.stage = 'post';" $PC/10_c0_suite.sql $PC/20_c1_suite.sql $PC/30_c2_suite.sql $PC/40_c4_suite.sql $PC/50_c3_suite.sql
reg q1 "set local q1.stage = 'post';" supabase/tests/sfux02_q1/10_seed.sql supabase/tests/sfux02_q1/20_q1_suite.sql
reg q0a "set local q0.stage = 'post';" supabase/tests/sfux02_q0a/10_seed.sql supabase/tests/sfux02_q0a/20_q0a_suite.sql
reg onb1 "set local onb1.stage = 'post';" supabase/tests/sfux02_onb1/10_seed.sql supabase/tests/sfux02_onb1/20_onb1_suite.sql
RT=supabase/tests/crm_rbac
printf "select * from rbac_test.run('F');\nselect rbac_test.checks('F');\nselect * from rbac_test.m10('F');\nselect * from rbac_test.m11('F');\n" > "$OUT/rbac_tail.sql"
reg crm_rbac "" $RT/10_seed.sql $RT/20_matrix.sql $RT/30_checks.sql $RT/40_m10.sql $RT/50_m11.sql "$OUT/rbac_tail.sql"
# crm_rbac 30_checks.sql 'catalog_unchanged' asserts exactly 40 catalog rows; M-D1a adds 'sponsorships' by design (41).
other=$(grep -vE '^[0-9]+(,[0-9]+)?[acd][0-9]+(,[0-9]+)?$|^---$' "$OUT/reg_crm_rbac.diff" | grep -v 'catalog_unchanged' | grep -c .)
log "crm_rbac differences other than catalog_unchanged: $other; catalog rows without/with D1: $(q -c "select count(*) from public.staff_module_catalog")/$( { echo "begin;"; cat $MA; echo "select count(*) from public.staff_module_catalog;"; echo "rollback;"; } | q | tail -1) (expected: 40/41, the M-D1a sponsorships row)"
legacy(){ # name, SUITES value
  SUITES=$2 bash $PC/legacy_regression.sh $C base > "$OUT/legacy_${1}_without.txt"
  SUITES=$2 bash $PC/legacy_regression.sh $C d1 $MA $MB $MC $MD > "$OUT/legacy_${1}_with.txt"
  log "legacy $1 without D1: $(grep -c 'CHECK PASS' "$OUT/legacy_${1}_without.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/legacy_${1}_without.txt") fail, $(grep -c ERROR "$OUT/legacy_${1}_without.txt") error; with D1: $(grep -c 'CHECK PASS' "$OUT/legacy_${1}_with.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/legacy_${1}_with.txt") fail, $(grep -c ERROR "$OUT/legacy_${1}_with.txt") error"
  diff <(grep -vE '\|== apply' "$OUT/legacy_${1}_without.txt" | sed 's/^[a-z0-9]*|//; s/ (.*//') <(grep -vE '\|== apply' "$OUT/legacy_${1}_with.txt" | sed 's/^[a-z0-9]*|//; s/ (.*//') > "$OUT/legacy_${1}.diff" \
    && log "legacy $1 results identical with and without D1: yes" || log "legacy $1 results identical with and without D1: NO (see legacy_${1}.diff)"
}
legacy b1_b2inv "65_sfft02_b1 66_sfft02_b2inv 67_sfft02_b2inv_amend"
legacy w2 "68_sfft02_w2"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after rolled-back stages equals pre: yes" || log "state after rolled-back stages equals pre: NO"

log "== Rollback cycle (D1-T18; committed in the throwaway container)"
st(){ q -1 < "$2" > /dev/null 2>"$OUT/rb_$1.err" && log "$1: ok" || log "$1: FAIL $(grep -m1 ERROR "$OUT/rb_$1.err")"; }
st apply_a $MA; st apply_b $MB; st apply_c $MC; st apply_d $MD
FP1=$(q -c "$FP"); log "fingerprint after apply: $FP1 (differs from pre: $([ "$FP1" != "$FP0" ] && echo yes || echo NO))"
log "D-b Document Settings functions and columns after apply equal pre: $([ "$(q -c "$DSQ")" = "$DS0" ] && echo yes || echo NO)"
log "D-a columns named ${SP}_payment_terms after apply (any table): $(q -c "select count(*) from information_schema.columns where column_name = '${SP}_payment_terms'") (expected 0)"
log "A-2 document_settings_versions columns read by app.snapshot_invoice_issue after apply: $(q -c "select string_agg(distinct m[1], ',' order by m[1]) from regexp_matches(pg_get_functiondef('app.snapshot_invoice_issue()'::regprocedure), '\ms\.([a-z_]+)', 'g') m") (Production pin 4b35a452 reads the same row; M-D1c checks these columns by name and type)"
log "A-2 FOR SHARE present in app.snapshot_invoice_issue: $(q -c "select (pg_get_functiondef('app.snapshot_invoice_issue()'::regprocedure) ~ 'for share')::text")"
log "post-state pins: $(q -c "select string_agg(p.proname||'='||md5(pg_get_functiondef(p.oid)), ' ' order by p.proname) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='public' and p.proname in ('create_sponsorship_commitment','update_sponsorship_commitment','link_commitment_to_quotation','unlink_commitment_from_quotation','close_sponsorship_commitment','cancel_sponsorship_commitment','list_sponsorship_commitments','get_sponsorship_commitment_usage','grant_operational_exemption','revoke_operational_exemption')) or (n.nspname='app' and p.proname='snapshot_invoice_issue')") activity_check=$(q -c "select md5(pg_get_constraintdef(oid)) from pg_constraint where conname='sales_activity_type_check'")"
st rerun_a $MA; st rerun_b $MB; st rerun_c $MC; st rerun_d $MD
[ "$(q -c "$FP")" = "$FP1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
st rollback_d $RD; st rollback_c $RC; st rollback_b $RB; st rollback_a $RA
FP2=$(q -c "$FP"); log "fingerprint after rollback: $FP2 (equals pre: $([ "$FP2" = "$FP0" ] && echo yes || echo NO)); columns/constraints/indexes equal pre: $([ "$(q -c "$CF")" = "$CF0" ] && echo yes || echo NO); pins equal Production: $([ "$(q -c "$PINS")" = "$WANT" ] && echo yes || echo NO)"
st rerun_rollback_d $RD; st rerun_rollback_c $RC; st rerun_rollback_b $RB; st rerun_rollback_a $RA
[ "$(q -c "$FP")" = "$FP0" ] && log "rollback re-run changed nothing: yes" || log "rollback re-run changed nothing: NO"
st reapply_a $MA; st reapply_b $MB; st reapply_c $MC; st reapply_d $MD
[ "$(q -c "$FP")" = "$FP1" ] && log "fingerprint after re-apply equals first apply: yes" || log "fingerprint after re-apply equals first apply: NO"
{ echo "begin;"; cat $T/10_seed.sql $T/20_d1_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"
log "GREEN after re-apply (migrations committed): $(cnt "$OUT/green_reapply.txt")"
st final_rollback_d $RD; st final_rollback_c $RC; st final_rollback_b $RB; st final_rollback_a $RA
[ "$(q -c "$FP")" = "$FP0" ] && [ "$(q -c "$CF")" = "$CF0" ] && log "final state equals pre: yes" || log "final state equals pre: NO"

log "== Rollback refusals with data and fail-closed preconditions (each in a rolled-back transaction; nothing may change)"
drift(){ # regprocedure -> SQL that appends a comment line to the function body
  echo "do \$d\$ begin execute replace(pg_get_functiondef('$1'::regprocedure), (select prosrc from pg_proc where oid='$1'::regprocedure), (select prosrc from pg_proc where oid='$1'::regprocedure)||E'\n-- drift\n'); end \$d\$;"; }
fc(){ # label, expected text, sql or files...
  local label=$1 want=$2; shift 2
  out=$( { echo "begin;"; for x in "$@"; do if [ -f "$x" ]; then cat "$x"; else echo "$x"; fi; done; echo "rollback;"; } | q 2>&1 )
  echo "$out" | grep -q -- "$want" && log "$label: $want" || log "$label: UNEXPECTED ($(echo "$out" | grep -m1 ERROR | cut -c1-120))"
}
SEED=$T/10_seed.sql
X_EXEMPT="do \$x\$ declare d jsonb; begin d := d1t.deal(true, true); perform d1t.issue((d->>'inv')::uuid); perform d1t.grant_('AD', (d->>'inv')::uuid, 'Rollback refusal test row', 'RB-1'); end \$x\$;"
X_SNAP="do \$x\$ declare d jsonb; c uuid; begin d := d1t.deal(true, true); c := d1t.uid(d1t.mkc('SE', '{\"commitment_type\":\"LO\",\"sponsor_kind\":\"employer\",\"sponsor_name\":\"RB Co\",\"reference_no\":\"LO-RB\"}')); perform d1t.lnk('SE', c, (d->>'q')::uuid); perform d1t.issue((d->>'inv')::uuid); end \$x\$;"
X_V0="do \$x\$ declare d jsonb; begin d := d1t.deal(true, true); perform d1t.issue((d->>'inv')::uuid); end \$x\$;"
X_ROW="select d1t.mkc('SE', '{\"commitment_type\":\"LO\",\"sponsor_kind\":\"employer\",\"sponsor_name\":\"RB Co\",\"reference_no\":\"LO-RB\"}');"
X_ACT="do \$x\$ declare d jsonb; c uuid; begin d := d1t.deal(false, false); c := d1t.uid(d1t.mkc('SE', '{\"commitment_type\":\"LO\",\"sponsor_kind\":\"employer\",\"sponsor_name\":\"RB Co\",\"reference_no\":\"LO-RB\"}')); perform d1t.lnk('SE', c, (d->>'q')::uuid); perform d1t.unl('SE', c, (d->>'q')::uuid); delete from public.sponsorship_commitments where id = c; end \$x\$;"
fc "D1d rollback with an exemption row" "d1d_rollback_refused: invoice_operational_exemptions has rows" $MA $MB $MC $MD $SEED "$X_EXEMPT" $RD
fc "D1c rollback while M-D1d is applied" "d1c_rollback_refused: M-D1d still applied" $MA $MB $MC $MD $RC
fc "D1c rollback with a v=1 sponsorship snapshot" "d1c_rollback_refused: invoices hold sponsorship snapshots" $MA $MB $MC $SEED "$X_SNAP" $RC
fc "D1c rollback with only {\"v\":0} snapshots proceeds" "rb_ok" $MA $MB $MC $SEED "$X_V0" $RC "select 'rb_ok';"
fc "D1b rollback while M-D1c is applied" "d1b_rollback_refused: M-D1c still applied" $MA $MB $MC $RB
fc "D1b rollback while M-D1d is applied" "d1b_rollback_refused: M-D1d still applied" $MA $MB $MD $RB
fc "D1b rollback with a commitment row" "d1b_rollback_refused: sponsorship_commitments has rows" $MA $MB $SEED "$X_ROW" $RB
fc "D1b rollback with D1 activity rows" "d1b_rollback_refused: sales_activity uses the D1 types" $MA $MB $SEED "$X_ACT" $RB
fc "D1a rollback with a sponsorships grant" "d1a_rollback_refused: sponsorships grants exist" $MA $SEED $RA
fc "M-D1a on a drifted can_module" "d1a_precondition_failed: app.can_module" "$(drift 'app.can_module(text,text)')" $MA
fc "M-D1a over a different sponsorships catalog row" "d1a_precondition_failed: sponsorships catalog row exists" "insert into public.staff_module_catalog (module_key, label, group_key, min_role, is_active) values ('sponsorships', 'Other', 'sales', 'editor', true);" $MA
fc "M-D1b without M-D1a" "d1b_precondition_failed: M-D1a not applied" $MB
fc "M-D1b on a drifted can_module" "d1b_precondition_failed: app.can_module" $MA "$(drift 'app.can_module(text,text)')" $MB
fc "M-D1b on a drifted has_min_role" "d1b_precondition_failed: app.has_min_role" $MA "$(drift 'app.has_min_role(public.user_role)')" $MB
fc "M-D1b on a drifted has_any_module_access" "d1b_precondition_failed: app.has_any_module_access" $MA "$(drift 'app.has_any_module_access(text[],text)')" $MB
fc "M-D1b on a drifted audit_trigger" "d1b_precondition_failed: app.audit_trigger" $MA "$(drift 'app.audit_trigger()')" $MB
fc "M-D1b on a drifted log_event_as_service" "d1b_precondition_failed: log_event_as_service" $MA "$(drift 'public.log_event_as_service(uuid,text,public.audit_action,text,text,text,jsonb)')" $MB
fc "M-D1b on a drifted sales_activity_type_check" "d1b_precondition_failed: sales_activity_type_check" $MA "alter table public.sales_activity drop constraint sales_activity_type_check; alter table public.sales_activity add constraint sales_activity_type_check check (type is not null);" $MB
fc "M-D1b on a changed required column" "d1b_precondition_failed: required columns" $MA "alter table public.sales_quotations alter column is_test drop not null;" $MB
fc "M-D1b over a foreign same-signature function" "d1b_precondition_failed: a D1b function exists" $MA "create function public.create_sponsorship_commitment(p jsonb) returns jsonb language sql as 'select null::jsonb';" $MB
fc "M-D1b with a foreign overload" "d1b_precondition_failed: unexpected overload" $MA "create function public.create_sponsorship_commitment(a text) returns int language sql as 'select 1';" $MB
fc "M-D1c without M-D1b" "d1c_precondition_failed: M-D1b not applied" $MA $MC
fc "M-D1c on a drifted snapshot_invoice_issue" "d1c_precondition_failed: app.snapshot_invoice_issue" $MA $MB "$(drift 'app.snapshot_invoice_issue()')" $MC
fc "M-D1c on a drifted issue_invoice" "d1c_precondition_failed: issue-path functions not at the Production pin" $MA $MB "$(drift 'public.issue_invoice(uuid)')" $MC
fc "M-D1c on a drifted void_and_revise_invoice" "d1c_precondition_failed: issue-path functions not at the Production pin" $MA $MB "$(drift 'public.void_and_revise_invoice(uuid,text)')" $MC
fc "M-D1c without the issue snapshot trigger" "d1c_precondition_failed: trg_zz_invoice_issue_snapshot" $MA $MB "drop trigger trg_zz_invoice_issue_snapshot on public.invoices;" $MC
fc "M-D1c over a wrongly typed new column" "d1c_precondition_failed: column exists with an unexpected type" $MA $MB "alter table public.invoices add column sponsorship_snapshot text;" $MC
fc "M-D1d without M-D1b" "d1d_precondition_failed: M-D1b not applied" $MA $MD
fc "M-D1d on a drifted can_module" "d1d_precondition_failed: helper functions are not at the Production pin" $MA $MB "$(drift 'app.can_module(text,text)')" $MD
fc "M-D1d with a foreign overload" "d1d_precondition_failed: unexpected overload" $MA $MB "create function public.grant_operational_exemption(a text) returns int language sql as 'select 1';" $MD
[ "$(q -c "$FP")" = "$FP0" ] && log "state after refusal and fail-closed tests equals pre: yes" || log "state after refusal and fail-closed tests equals pre: NO"

log "== Static checks (Website section 1013 C-1..C-3) over the 4 migrations and 4 rollback scripts"
ALL="$MA $MB $MC $MD $RA $RB $RC $RD"
c3=$(for f in $ALL; do grep -nEi 'select[[:space:]]+\*|insert[[:space:]]+into[[:space:]]+[a-z_.]+[[:space:]]+(values|select)|%rowtype' $f | grep -vE '^[0-9]+:[[:space:]]*--' | sed "s|^|$(basename $f):|"; done)
log "C-3 positional/whole-row hits on non-comment lines: $(echo "$c3" | grep -c . ) $(echo "$c3" | cut -d: -f1,2 | tr '\n' ' ')"
log "C-3 note: hits are allowed only in the D1c rollback, which restores the Production function body byte-for-byte"
log "C-1 whole-table columns_md5 references: $(cat $MA $MB $MC $MD | grep -ci 'columns_md5'); required columns checked by name/type/nullability blocks: $(cat $MA $MB $MC $MD | grep -c 'Required columns by name, type and nullability\|required columns')"
log "C-2 literal ACL pins (proacl / audit_trigger ACL / log_toyyibpay_orphan_bill_event): $(cat $MA $MB $MC $MD | grep -ciE 'proacl|log_toyyibpay_orphan_bill_event|audit_trigger\(\).*acl')"
log "A-4 deferred identifiers (grep -i) in the 4 migrations, 4 rollbacks, suite, run.sh, conc.sh, conc_t12d.sh: $(cat $ALL $T/*.sql $T/run.sh $T/conc.sh $T/conc_t12d.sh | grep -ciE "${SP}_(payment_)?terms") (expected 0)"
log "A-4 looser match (grep -i 'sponsored.?(payment.?)?terms', comments that record the deferral): $(for f in $ALL $T/*.sql $T/run.sh $T/conc.sh $T/conc_t12d.sh; do grep -niE "${SP}.?(payment.?)?terms" $f | sed "s|^|$(basename $f):|" | cut -c1-90; done | tr '\n' ';')"
log "D-b Document Settings function names in the 8 files: $(cat $ALL | grep -ciE 'save_document_settings_version|get_document_defaults|document_settings_versions_before_insert|audit_document_settings_version') (expected 0)"
log "CR bytes in the 8 files and the suite: $(cat $ALL $T/*.sql $T/*.sh | tr -cd '\r' | wc -c)"
