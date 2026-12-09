#!/usr/bin/env bash
# SF-UX02 Phase C M-C0 runtime regression (OWNER-CRM-GO-C-LOCAL-v2-20261209). Docker only, --network none.
#   bash supabase/tests/sfux02_c0/run.sh [container] [evidence-dir]
# 1. build_full.sh up to (not including) M-C0 = the b50b5463 / Staging schema (SKIP_BUILD=1 reuses the container).
# 2. RED: suite on the unchanged M-04 policy, one transaction, rolled back.
# 3. GREEN: M-C0 applied + suite, one transaction, rolled back.
# 4. R-21 rollback cycle: apply -> rollback -> fingerprint equals pre -> re-apply -> GREEN -> idempotent re-run (no-op).
# 5. N-22 fail-closed: drifted policy -> M-C0 aborts with nothing changed; second UPDATE policy -> aborts.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-c0dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_c0
MIG=supabase/migrations/20261210090000_sfux02_c0_opportunity_update_rls.sql
RBK=docs/security/crm-rbac/20261210090000_sfux02_c0_opportunity_update_rls.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|POLICY|ERROR|psql:.*ERROR)'; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261210090000 bash $T/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
FP="select md5(string_agg(tablename||'|'||policyname||'|'||cmd||'|'||permissive||'|'||roles::text||'|'||coalesce(qual,'')||'|'||coalesce(with_check,''), E'\n' order by tablename, policyname)) from pg_policies where schemaname='public'"
FP0=$(q -c "$FP"); log "policy fingerprint (all public policies) pre: $FP0"

log "== RED (pre, M-04 policy)"
{ echo "begin; set local c0.stage = 'pre';"; cat $T/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/red.txt" >> "$OUT/run.log"
log "RED: $(grep -c 'CHECK PASS' "$OUT/red.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/red.txt") fail"

log "== GREEN (post, M-C0 applied)"
{ echo "begin;"; cat $MIG; echo "set local c0.stage = 'post';"; cat $T/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt | tee "$OUT/green.txt" >> "$OUT/run.log"
log "GREEN: $(grep -c 'CHECK PASS' "$OUT/green.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/green.txt") fail"

log "== R-21 rollback cycle (committed in the throwaway container)"
q -1 < $MIG > /dev/null 2>"$OUT/r21_apply.err" && log "apply: ok" || log "apply: FAIL $(head -1 "$OUT/r21_apply.err")"
FP1=$(q -c "$FP"); log "fingerprint after apply: $FP1 (differs from pre: $([ "$FP1" != "$FP0" ] && echo yes || echo NO))"
q -1 < $MIG > /dev/null 2>"$OUT/r21_rerun.err" && log "idempotent re-run: ok (no-op)" || log "idempotent re-run: FAIL $(head -1 "$OUT/r21_rerun.err")"
[ "$(q -c "$FP")" = "$FP1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
q -1 < $RBK > /dev/null 2>"$OUT/r21_rbk.err" && log "rollback: ok" || log "rollback: FAIL $(head -1 "$OUT/r21_rbk.err")"
FP2=$(q -c "$FP"); log "fingerprint after rollback: $FP2 (equals pre: $([ "$FP2" = "$FP0" ] && echo yes || echo NO))"
q -1 < $RBK > /dev/null 2>"$OUT/r21_rbk2.err" && log "rollback re-run: ok (no-op)" || log "rollback re-run: FAIL $(head -1 "$OUT/r21_rbk2.err")"
q -1 < $MIG > /dev/null 2>"$OUT/r21_reapply.err" && log "re-apply: ok" || log "re-apply: FAIL $(head -1 "$OUT/r21_reapply.err")"
[ "$(q -c "$FP")" = "$FP1" ] && log "fingerprint after re-apply equals first apply: yes" || log "fingerprint after re-apply equals first apply: NO"
{ echo "begin; set local c0.stage = 'post';"; cat $T/10_c0_suite.sql; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"
log "GREEN after re-apply: $(grep -c 'CHECK PASS' "$OUT/green_reapply.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/green_reapply.txt") fail"
q -1 < $RBK > /dev/null 2>&1 && log "restore M-04 for fail-closed tests: ok"

log "== N-22 fail-closed"
# a) drifted expression
out=$( { echo "begin;"; echo "alter policy sales_opportunities_update on public.sales_opportunities using (true) with check (true);"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c0_precondition_failed: unexpected' && log "drifted policy: aborted (c0_precondition_failed)" || log "drifted policy: NOT ABORTED"
# b) a second UPDATE policy
out=$( { echo "begin;"; echo "create policy c0_extra on public.sales_opportunities for update to authenticated using (false);"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'expected exactly one UPDATE policy' && log "second UPDATE policy: aborted" || log "second UPDATE policy: NOT ABORTED"
# c) USING differs from WITH CHECK
out=$( { echo "begin;"; echo "alter policy sales_opportunities_update on public.sales_opportunities with check (true);"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c0_precondition_failed: unexpected' && log "USING<>WITH CHECK: aborted" || log "USING<>WITH CHECK: NOT ABORTED"
# d) §390: same expression, but TO widened to public (role drift)
out=$( { echo "begin;"; echo "alter policy sales_opportunities_update on public.sales_opportunities to public;"; cat $MIG; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c0_precondition_failed: unexpected' && log "role drift (TO public): aborted" || log "role drift (TO public): NOT ABORTED"
out=$( { echo "begin;"; echo "alter policy sales_opportunities_update on public.sales_opportunities to public;"; cat $RBK; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'precondition_failed' && log "rollback on role drift: aborted" || log "rollback on role drift: NOT ABORTED"
[ "$(q -c "$FP")" = "$FP0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"
