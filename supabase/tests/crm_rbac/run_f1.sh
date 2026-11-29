#!/usr/bin/env bash
# Sales Timeline F1 local test runner (Docker only; never touches Staging or Production). OWNER-CRM-SALES-TIMELINE-20261129.
#   bash supabase/tests/crm_rbac/run_f1.sh <container-at-S0> <evidence-dir> [t1-dir]
# Every stage runs in ONE transaction that is rolled back, so the container stays at S0.
#   E = M-01..M-11 (released state; reproduces the bug)   G = E + F1 (20261201160000)
# At E and G: the released persona matrix, checks, M-10, M-11, the F1 matrix (70_f1.sql) and the bug reproduction.
# Then: exact rollback (G -> E and all twelve -> S0), re-run, order, drift and, when [t1-dir] holds the Training T1
# files from commit 00ce1e92, T1/K2 compatibility in both orders (F1 after T1-b, F1 before T1-a).
set -u; export MSYS_NO_PATHCONV=1
C=${1:?container}; OUT=${2:?evidence dir}; T1=${3:-}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/crm_rbac; M=supabase/migrations; R=docs/security/crm-rbac
DBA="20261201100000 20261201101000 20261201102000 20261201103000 20261201104000"
DBB="20261201110000 20261201111000"
DBC="20261201120000 20261201121000"
DBD="20261201130000"
DBE="20261201140000"
F1V="20261201160000"
REL="$DBA $DBB $DBC $DBD $DBE"
mig(){ local v f; for v in "$@"; do
  if [ -n "$T1" ] && { [ "$v" = 20261201150000 ] || [ "$v" = 20261201151000 ]; }; then f=$(ls "$T1" | grep "^${v}_.*\.sql$" | grep -v rollback); echo "\\echo == apply T1 $f"; cat "$T1/$f"; echo; continue; fi
  f=$(ls $M | grep "^${v}_"); [ "$v" = 20261201121000 ] && [ -n "${M05_FILE:-}" ] && f=
  if [ -z "$f" ]; then echo "\\echo == apply ${M05_FILE}"; cat "$M05_FILE"; else echo "\\echo == apply $f"; cat "$M/$f"; fi; echo; done; }
rbk(){ local v f; for v in "$@"; do f=$(ls $R | grep "^${v}_"); [ "$v" = 20261201121000 ] && [ -n "${M05_ROLLBACK:-}" ] && f=; if [ -z "$f" ]; then echo "\\echo == rollback ${M05_ROLLBACK}"; cat "$M05_ROLLBACK"; else echo "\\echo == rollback $f"; cat "$R/$f"; fi; echo; done; }
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
FPRE='^(pol|fn|tbl|col|trg|fk)\|'
: > "$OUT/run.log"; log "evidence: $OUT  container: $C  M05_FILE=${M05_FILE:-<production>}  T1=${T1:-<none>}"
q -F'|' < $T/fingerprint.sql | grep -E "$FPRE" > "$OUT/fp_S0.txt"; log "S0 fingerprint: $(md5sum < "$OUT/fp_S0.txt" | cut -c1-32) ($(wc -l < "$OUT/fp_S0.txt") objects)"

stage(){ # name, versions...
  local name=$1; shift; local f1s=E; [ "$name" != E ] && f1s=G
  { echo "begin;"; mig "$@"; cat $T/10_seed.sql $T/20_matrix.sql $T/30_checks.sql $T/40_m10.sql $T/50_m11.sql $T/70_f1.sql
    echo "select * from rbac_test.run('E');"; echo "select rbac_test.checks('E');"; echo "select * from rbac_test.m10('E');"
    echo "select * from rbac_test.m11('E');"; echo "select * from rbac_test.f1('$f1s');"; echo "select rbac_test.f1_repro('$f1s');"; echo "rollback;"; } | q > "$OUT/stage_$name.txt" 2>&1
  grep -E 'ERROR' "$OUT/stage_$name.txt" | head -5 | tee -a "$OUT/run.log"
  sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' "$OUT/stage_$name.txt" | grep -E '^(FAIL|TOTAL|CHECK)' | tee -a "$OUT/run.log"
  sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' "$OUT/stage_$name.txt" | grep -E '^(GRID|F1REPRO)' > "$OUT/grid_$name.txt"
}
stage E $REL
stage G $REL $F1V
log "--- released matrix identical at E and G (F1 changes no released case)"
diff <(sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' "$OUT/stage_E.txt" | grep -E '^(GRID|TOTAL|CHECK)' | grep -v -E 'F1|F1REPRO') \
     <(sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' "$OUT/stage_G.txt" | grep -E '^(GRID|TOTAL|CHECK)' | grep -v -E 'F1|F1REPRO') > "$OUT/released_E_vs_G.diff" \
  && log "PASS released matrix/checks/M-10/M-11 identical at E and G" || log "FAIL released matrix differs (released_E_vs_G.diff)"

log "--- exact rollback"
{ echo "begin;"; mig $REL; cat $T/fingerprint.sql; echo "rollback;"; } | q -F'|' 2>/dev/null | grep -E "$FPRE" > "$OUT/fp_E.txt"
{ echo "begin;"; mig $REL $F1V; cat $T/fingerprint.sql; echo "rollback;"; } | q -F'|' 2>/dev/null | grep -E "$FPRE" > "$OUT/fp_G.txt"
{ echo "begin;"; mig $REL $F1V; rbk $F1V; cat $T/fingerprint.sql; echo "rollback;"; } | q -F'|' 2>&1 | tee "$OUT/fp_G_to_E_raw.txt" | grep -E "$FPRE" > "$OUT/fp_G_to_E.txt"
grep -E 'ERROR' "$OUT/fp_G_to_E_raw.txt" | head -3 | tee -a "$OUT/run.log"
diff "$OUT/fp_E.txt" "$OUT/fp_G.txt" > "$OUT/fp_E_vs_G.diff"; log "INFO E vs G differs in $(grep -c '^[<>]' "$OUT/fp_E_vs_G.diff") fingerprint lines (expected 2: one function body)"
diff -q "$OUT/fp_E.txt" "$OUT/fp_G_to_E.txt" >/dev/null && log "PASS rollback G -> E: fingerprint identical ($(wc -l < "$OUT/fp_E.txt") objects)" || log "FAIL rollback G -> E"
{ echo "begin;"; mig $REL $F1V; rbk $F1V $DBE $DBD 20261201121000 20261201120000 20261201111000 20261201110000 20261201104000 20261201103000 20261201102000 20261201101000 20261201100000; cat $T/fingerprint.sql; echo "rollback;"; } \
  | q -F'|' 2>/dev/null | grep -E "$FPRE" > "$OUT/fp_all_to_S0.txt"
diff -q "$OUT/fp_S0.txt" "$OUT/fp_all_to_S0.txt" >/dev/null && log "PASS rollback all twelve -> S0: fingerprint identical" || log "FAIL rollback all twelve -> S0"
out=$( { echo "begin;"; mig $REL; rbk $F1V; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q 'f1_rollback_precondition_failed' && log "PASS rollback refuses when F1 is not applied" || log "FAIL rollback without F1"

log "--- re-run, order and drift (each must abort with nothing changed)"
out=$( { echo "begin;"; mig $REL $F1V; echo "\\echo == second run"; mig $F1V; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q 'f1_precondition_failed: app.can_insert_sales_activity body' && log "PASS rerun F1 aborts (helper no longer the pre-state)" || log "FAIL rerun"
out=$( { echo "begin;"; mig $F1V; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q 'f1_precondition_failed: app.can_module missing' && log "PASS order: F1 at S0 (no M-02) aborts" || log "FAIL order S0"
out=$( { echo "begin;"; mig $DBA $DBB $F1V; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q 'f1_precondition_failed: M-04' && log "PASS order: F1 without M-04 aborts" || log "FAIL order M-04"
out=$( { echo "begin;"; mig $REL; echo "create or replace function app.can_insert_sales_activity(p_type text, p_lead_metadata_id uuid, p_opportunity_id uuid, p_quotation_id uuid) returns boolean language sql stable security definer set search_path = '' as \$x\$ select true \$x\$;"; mig $F1V; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'f1_precondition_failed: app.can_insert_sales_activity body' && log "PASS drift: changed helper body aborts" || log "FAIL drift helper"
out=$( { echo "begin;"; mig $REL; echo "alter policy sales_activity_insert on public.sales_activity with check (true);"; mig $F1V; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'f1_precondition_failed: policy sales_activity.sales_activity_insert' && log "PASS drift: changed insert policy aborts" || log "FAIL drift policy"
out=$( { echo "begin;"; mig $REL; echo "grant execute on function app.can_insert_sales_activity(text,uuid,uuid,uuid) to anon;"; mig $F1V; echo "select 'acl', has_function_privilege('anon','app.can_insert_sales_activity(text,uuid,uuid,uuid)','execute');"; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q '^acl|f$' && log "PASS F1 revokes a stray anon EXECUTE" || log "FAIL anon EXECUTE ($out)"

if [ -n "$T1" ]; then
  log "--- Training T1/K2 compatibility (00ce1e92), both orders"
  DBF="20261201150000 20261201151000"
  for spec in "T1F1:$REL $DBF $F1V" "F1T1:$REL $F1V $DBF"; do
    IFS=: read nm vers <<<"$spec"
    { echo "begin;"; mig $vers; cat $T/10_seed.sql $T/20_matrix.sql $T/30_checks.sql $T/40_m10.sql $T/50_m11.sql "$T1/60_t1.sql" $T/70_f1.sql
      echo "update rbac_test.cases set post = overlay(post placing 'N' from 11 for 1) where id = 'T28';"
      echo "select * from rbac_test.run('E');"; echo "select * from rbac_test.t1('F');"; echo "select * from rbac_test.f1('G');"; echo "select rbac_test.f1_repro('G');"
      echo "select 'K2PINS', md5(prosrc) from pg_proc where oid in (to_regprocedure('app.issue_certificate_with_skill_snapshot(uuid,uuid,text)'), to_regprocedure('app.set_certificate_deleted(uuid,boolean)')) order by 2;"
      echo "rollback;"; } | q > "$OUT/stage_$nm.txt" 2>&1
    grep -E 'ERROR' "$OUT/stage_$nm.txt" | head -5 | tee -a "$OUT/run.log"
    sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' "$OUT/stage_$nm.txt" | grep -E '^(FAIL|TOTAL|CHECK)' | sed "s/^/[$nm] /" | tee -a "$OUT/run.log"
  done
  if [ -f "$T1/61_t1_c4.sql" ]; then
    c4(){ local name=$1; shift
      { echo "begin;"; mig "$@"; cat $T/10_seed.sql $T/20_matrix.sql $T/30_checks.sql $T/40_m10.sql $T/50_m11.sql "$T1/60_t1.sql" "$T1/61_t1_c4.sql"; echo "rollback;"; } \
        | q 2>&1 | grep -E '^(C4|ERROR)' > "$OUT/c4_$name.txt"; }
    c4 T1 $REL $DBF; c4 T1F1 $REL $DBF $F1V
    if diff "$OUT/c4_T1.txt" "$OUT/c4_T1F1.txt" > "$OUT/c4_T1_vs_T1F1.diff" && [ "$(grep -c '^C4|' "$OUT/c4_T1F1.txt")" -eq 14 ] && ! grep -q '^ERROR' "$OUT/c4_T1F1.txt"; then
      log "PASS C4 certificate regression identical with and without F1 on T1/K2 (14 lines)"; else log "FAIL C4 differs with F1 (c4_T1_vs_T1F1.diff)"; fi
  fi
  { echo "begin;"; mig $REL $DBF; cat $T/fingerprint.sql; echo "rollback;"; } | q -F'|' 2>/dev/null | grep -E "$FPRE" > "$OUT/fp_T1.txt"
  { echo "begin;"; mig $REL $DBF $F1V; rbk $F1V; cat $T/fingerprint.sql; echo "rollback;"; } | q -F'|' 2>/dev/null | grep -E "$FPRE" > "$OUT/fp_T1F1_to_T1.txt"
  diff -q "$OUT/fp_T1.txt" "$OUT/fp_T1F1_to_T1.txt" >/dev/null && log "PASS rollback F1 on top of T1/K2 restores the T1/K2 state exactly" || log "FAIL rollback on T1"
fi
log "F1DONE"
