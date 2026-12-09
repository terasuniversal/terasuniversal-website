#!/usr/bin/env bash
# SF-UX02 Phase C M-C1 runtime regression (OWNER-CRM-GO-C-LOCAL-v2-20261209). Docker only, --network none.
#   bash supabase/tests/sfux02_c0/run_c1.sh [container] [evidence-dir]
# 1. build_full.sh up to (not including) M-C1 = b50b5463 + M-C0 (SKIP_BUILD=1 reuses the container).
# 2. RED: C0 suite (post) + C1 suite on the unchanged guards, one transaction, rolled back.
# 3. GREEN: M-C1 + both suites, rolled back.
# 4. Legacy: crm_rbac B1/B2-INV/amend chain and W2 chain, without and with M-C1; PASS/FAIL sets must be equal.
# 5. Rollback cycle: apply -> re-run (no-op) -> rollback -> md5 = baseline -> rollback re-run -> re-apply -> GREEN.
# 6. Fail-closed: a drifted guard body or a foreign void_quotation -> M-C1 aborts with nothing changed.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-c1dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_c0
MIG=supabase/migrations/20261210100000_sfux02_c1_quotation_void.sql
RBK=docs/security/crm-rbac/20261210100000_sfux02_c1_quotation_void.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261210100000 bash $T/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
FN="select md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure))||' '||md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure))||' vq='||coalesce(md5(pg_get_functiondef(to_regprocedure('public.void_quotation(uuid,text)'))),'absent')||' col='||(select count(*) from information_schema.columns where table_name='sales_quotations' and column_name='cancelled_by')"
F0=$(q -c "$FN"); log "functions pre: $F0"
suite(){ echo "set local c0.stage = 'post';"; cat $T/10_c0_suite.sql $T/20_c1_suite.sql; }

log "== RED (M-C0 state, M-C1 absent)"
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt > "$OUT/red.txt"
log "RED: $(grep -c 'CHECK PASS' "$OUT/red.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/red.txt") fail, $(grep -c ERROR "$OUT/red.txt") error"
log "== GREEN (M-C1 applied)"
{ echo "begin;"; cat $MIG; suite; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green.txt"
log "GREEN: $(grep -c 'CHECK PASS' "$OUT/green.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/green.txt") fail, $(grep -c ERROR "$OUT/green.txt") error"

log "== Legacy SF-FT02 suites, without vs with M-C1"
bash $T/legacy_regression.sh $C base > "$OUT/legacy_a_base.txt"
bash $T/legacy_regression.sh $C c1 $MIG > "$OUT/legacy_a_c1.txt"
SUITES=68_sfft02_w2 bash $T/legacy_regression.sh $C base > "$OUT/legacy_w_base.txt"
SUITES=68_sfft02_w2 bash $T/legacy_regression.sh $C c1 $MIG > "$OUT/legacy_w_c1.txt"
for s in a w; do
  b=$(cut -d'|' -f2- "$OUT/legacy_${s}_base.txt" | grep -E '^CHECK' | sed 's/ (.*//' | sort | md5sum | cut -c1-12)
  c=$(cut -d'|' -f2- "$OUT/legacy_${s}_c1.txt" | grep -E '^CHECK' | sed 's/ (.*//' | sort | md5sum | cut -c1-12)
  log "legacy $s: base $(grep -c 'CHECK PASS' "$OUT/legacy_${s}_base.txt") pass/$(grep -c 'CHECK FAIL' "$OUT/legacy_${s}_base.txt") fail; c1 $(grep -c 'CHECK PASS' "$OUT/legacy_${s}_c1.txt") pass/$(grep -c 'CHECK FAIL' "$OUT/legacy_${s}_c1.txt") fail; label-set equal: $([ "$b" = "$c" ] && echo yes || echo NO)"
done

log "== Rollback cycle (committed in the throwaway container)"
q -1 < $MIG > /dev/null 2>"$OUT/rc_apply.err" && log "apply: ok" || log "apply: FAIL $(grep ERROR "$OUT/rc_apply.err" | head -1)"
F1=$(q -c "$FN"); log "functions after apply: $F1"
q -1 < $MIG > /dev/null 2>"$OUT/rc_rerun.err" && log "idempotent re-run: ok" || log "idempotent re-run: FAIL $(grep ERROR "$OUT/rc_rerun.err" | head -1)"
[ "$(q -c "$FN")" = "$F1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
q -1 < $RBK > /dev/null 2>"$OUT/rc_rbk.err" && log "rollback: ok" || log "rollback: FAIL $(grep ERROR "$OUT/rc_rbk.err" | head -1)"
F2=$(q -c "$FN"); log "functions after rollback: $F2 (guards + void_quotation equal pre: $([ "${F2% col=*}" = "${F0% col=*}" ] && echo yes || echo NO); column kept by design)"
q -1 < $RBK > /dev/null 2>"$OUT/rc_rbk2.err" && log "rollback re-run: ok (no-op)" || log "rollback re-run: FAIL $(grep ERROR "$OUT/rc_rbk2.err" | head -1)"
q -1 < $MIG > /dev/null 2>"$OUT/rc_reapply.err" && log "re-apply: ok" || log "re-apply: FAIL $(grep ERROR "$OUT/rc_reapply.err" | head -1)"
[ "$(q -c "$FN")" = "$F1" ] && log "functions after re-apply equal first apply: yes" || log "functions after re-apply equal first apply: NO"
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"
log "GREEN after re-apply: $(grep -c 'CHECK PASS' "$OUT/green_reapply.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/green_reapply.txt") fail"
q -1 < $RBK > /dev/null 2>&1 && log "restore baseline guards for fail-closed tests: ok"

log "== Fail-closed"
DRIFT="create or replace function app.guard_sales_revenue_mutation() returns trigger language plpgsql set search_path to 'pg_catalog', 'public', 'app' as \$f\$ begin return new; end \$f\$;"
out=$( { echo "begin;"; echo "$DRIFT"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c1_precondition_failed: unexpected guard_sales_revenue_mutation' && log "drifted revenue guard: aborted" || log "drifted revenue guard: NOT ABORTED"
out=$( { echo "begin;"; echo "create function public.void_quotation(uuid, text) returns void language sql as 'select';"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c1_precondition_failed: unexpected void_quotation' && log "foreign void_quotation: aborted" || log "foreign void_quotation: NOT ABORTED"
out=$( { echo "begin;"; echo "$DRIFT"; cat $RBK; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c1_rollback_precondition_failed' && log "rollback on drifted guard: aborted" || log "rollback on drifted guard: NOT ABORTED"
[ "$(q -c "$FN" | sed 's/ col=.*//')" = "$(echo "$F0" | sed 's/ col=.*//')" ] && log "state after fail-closed tests equals pre (functions): yes" || log "state after fail-closed tests equals pre: NO"
