#!/usr/bin/env bash
# SF-UX02 Phase C M-C2 runtime regression (OWNER-CRM-GO-C-LOCAL-v2-20261209). Docker only, --network none.
#   bash supabase/tests/sfux02_c0/run_c2.sh [container] [evidence-dir]
# 1. build_full.sh up to (not including) M-C2 = b50b5463 + M-C0 + M-C1 (SKIP_BUILD=1 reuses the container).
# 2. RED: C0 + C1 + C2 suites on the unchanged invoice functions, one transaction, rolled back.
# 3. GREEN: M-C2 + the three suites, rolled back.
# 4. Legacy: crm_rbac B1/B2-INV/amend chain and W2 chain, without and with M-C2; PASS/FAIL label sets must be equal.
# 5. Rollback cycle: apply -> re-run (no-op) -> rollback -> md5 = baseline -> rollback re-run -> re-apply -> GREEN.
# 6. Fail-closed: a drifted cancel_invoice_unguarded / wrapper / trigger body -> M-C2 aborts with nothing changed.
# 7. Concurrency K-01..K-03 (committed synthetic data, separate sessions, M-C2 applied).
set -u; export MSYS_NO_PATHCONV=1
C=${1:-c2dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_c0
MIG=supabase/migrations/20261210110000_sfux02_c2_invoice_void_reason.sql
RBK=docs/security/crm-rbac/20261210110000_sfux02_c2_invoice_void_reason.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261210110000 bash $T/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
FN="select md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure))||' '||md5(pg_get_functiondef('public.cancel_invoice_unguarded(uuid,text)'::regprocedure))||' '||md5(pg_get_functiondef('public.cancel_invoice(uuid,text)'::regprocedure))||' col='||(select count(*) from information_schema.columns where table_schema='public' and table_name='invoices' and column_name in ('cancellation_reason','cancelled_by'))"
F0=$(q -c "$FN"); log "functions pre: $F0"
suite(){ echo "set local c0.stage = 'post';"; cat $T/10_c0_suite.sql $T/20_c1_suite.sql $T/30_c2_suite.sql; }
count(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail, $(grep -c ERROR "$1") error"; }

log "== RED (M-C1 state, M-C2 absent)"
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt > "$OUT/red.txt"; log "RED: $(count "$OUT/red.txt")"
log "== GREEN (M-C2 applied)"
{ echo "begin;"; cat $MIG; suite; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green.txt"; log "GREEN: $(count "$OUT/green.txt")"

log "== Legacy SF-FT02 suites, without vs with M-C2"
bash $T/legacy_regression.sh $C base > "$OUT/legacy_a_base.txt"
bash $T/legacy_regression.sh $C c2 $MIG > "$OUT/legacy_a_c2.txt"
SUITES=68_sfft02_w2 bash $T/legacy_regression.sh $C base > "$OUT/legacy_w_base.txt"
SUITES=68_sfft02_w2 bash $T/legacy_regression.sh $C c2 $MIG > "$OUT/legacy_w_c2.txt"
for s in a w; do
  b=$(cut -d'|' -f2- "$OUT/legacy_${s}_base.txt" | grep -E '^CHECK' | sed 's/ (.*//' | sort | md5sum | cut -c1-12)
  c=$(cut -d'|' -f2- "$OUT/legacy_${s}_c2.txt" | grep -E '^CHECK' | sed 's/ (.*//' | sort | md5sum | cut -c1-12)
  log "legacy $s: base $(grep -c 'CHECK PASS' "$OUT/legacy_${s}_base.txt") pass/$(grep -c 'CHECK FAIL' "$OUT/legacy_${s}_base.txt") fail; c2 $(grep -c 'CHECK PASS' "$OUT/legacy_${s}_c2.txt") pass/$(grep -c 'CHECK FAIL' "$OUT/legacy_${s}_c2.txt") fail; label-set equal: $([ "$b" = "$c" ] && echo yes || echo NO)"
done

log "== Fail-closed (before any commit)"
fc(){ out=$( { echo "begin;"; echo "$1"; cat "$2"; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q "$3" && log "$4: aborted" || log "$4: NOT ABORTED"; }
fc "create or replace function public.cancel_invoice_unguarded(p_invoice_id uuid, p_reason text) returns jsonb language sql security definer set search_path to 'public', 'app' as 'select null::jsonb';" $MIG 'c2_precondition_failed: unexpected cancel_invoice_unguarded' "drifted cancel_invoice_unguarded"
fc "create or replace function public.cancel_invoice(p_invoice_id uuid, p_reason text) returns jsonb language sql security definer set search_path to '' as 'select null::jsonb';" $MIG 'c2_precondition_failed: unexpected cancel_invoice wrapper' "drifted cancel_invoice wrapper"
fc "create or replace function app.enforce_invoice_financial_immutability() returns trigger language plpgsql as \$f\$ begin return new; end \$f\$;" $MIG 'c2_precondition_failed: unexpected enforce_invoice_financial_immutability' "drifted immutability trigger"
fc "create or replace function app.enforce_invoice_financial_immutability() returns trigger language plpgsql as \$f\$ begin return new; end \$f\$;" $RBK 'c2_rollback_precondition_failed' "rollback on drifted trigger"
[ "$(q -c "$FN")" = "$F0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"

log "== Rollback cycle (committed in the throwaway container)"
q -1 < $MIG > /dev/null 2>"$OUT/rc_apply.err" && log "apply: ok" || log "apply: FAIL $(grep ERROR "$OUT/rc_apply.err" | head -1)"
F1=$(q -c "$FN"); log "functions after apply: $F1"
q -1 < $MIG > /dev/null 2>"$OUT/rc_rerun.err" && log "idempotent re-run: ok" || log "idempotent re-run: FAIL $(grep ERROR "$OUT/rc_rerun.err" | head -1)"
[ "$(q -c "$FN")" = "$F1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
q -1 < $RBK > /dev/null 2>"$OUT/rc_rbk.err" && log "rollback: ok" || log "rollback: FAIL $(grep ERROR "$OUT/rc_rbk.err" | head -1)"
F2=$(q -c "$FN"); log "functions after rollback: $F2 (functions equal pre: $([ "${F2% col=*}" = "${F0% col=*}" ] && echo yes || echo NO); columns kept by design)"
q -1 < $RBK > /dev/null 2>"$OUT/rc_rbk2.err" && log "rollback re-run: ok (no-op)" || log "rollback re-run: FAIL $(grep ERROR "$OUT/rc_rbk2.err" | head -1)"
q -1 < $MIG > /dev/null 2>"$OUT/rc_reapply.err" && log "re-apply: ok" || log "re-apply: FAIL $(grep ERROR "$OUT/rc_reapply.err" | head -1)"
[ "$(q -c "$FN")" = "$F1" ] && log "functions after re-apply equal first apply: yes" || log "functions after re-apply equal first apply: NO"
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt > "$OUT/green_reapply.txt"; log "GREEN after re-apply: $(count "$OUT/green_reapply.txt")"

log "== Concurrency (M-C2 applied, committed synthetic data, separate sessions)"
{ echo "begin;"; suite; echo "commit;"; } | q > /dev/null 2>&1
inv(){ q -c "select c0t.c2_invoice(true)" | tail -1; }
row(){ q -c "select status||'/'||amount_paid||'/'||coalesce(length(cancellation_reason)::text,'-')||'/'||(cancelled_by is not null) from public.invoices where id='$1'"; }
R="'Concurrent void test reason'"
# K-01a: payment holds the invoice row, void arrives 1s later
I=$(inv)
( q -c "begin; select c0t.claims('SA'); select public.record_manual_payment('$I','bank_transfer',null,100,current_date,'K01A',null,gen_random_uuid()); select pg_sleep(3); commit;" > "$OUT/k01a_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; select c0t.claims('IA'); select public.cancel_invoice('$I',$R); commit;" > "$OUT/k01a_b.txt" 2>&1; t1=$(date +%s); wait
r=$(row $I); grep -q cannot_cancel_invoice_with_payments "$OUT/k01a_b.txt" && [ "$r" = "paid/100.00/-/false" ] && log "K-01a PASS: void waited $((t1-t0))s then cannot_cancel_invoice_with_payments; invoice $r" || log "K-01a FAIL: $(grep -h ERROR "$OUT/k01a_b.txt" | head -1) / $r"
# K-01b: void holds the invoice row, payment arrives 1s later
I=$(inv)
( q -c "begin; select c0t.claims('IA'); select public.cancel_invoice('$I',$R); select pg_sleep(3); commit;" > "$OUT/k01b_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; select c0t.claims('SA'); select public.record_manual_payment('$I','bank_transfer',null,100,current_date,'K01B',null,gen_random_uuid()); commit;" > "$OUT/k01b_b.txt" 2>&1; t1=$(date +%s); wait
r=$(row $I); np=$(q -c "select count(*) from public.invoice_payments where invoice_id='$I' and status='successful'")
grep -q ERROR "$OUT/k01b_b.txt" && [ "$r" = "cancelled/0.00/27/true" ] && [ "$np" = 0 ] && log "K-01b PASS: payment waited $((t1-t0))s then refused ($(grep -ho 'ERROR: *[a-z_]*' "$OUT/k01b_b.txt" | head -1 | sed 's/ERROR: *//')); invoice $r; successful payments 0" || log "K-01b FAIL: $(grep -h ERROR "$OUT/k01b_b.txt" | head -1) / $r / payments $np"
# K-02: ToyyibPay callback finalize holds the attempt + invoice, void arrives 1s later (lock order, no deadlock)
I=$(inv); A=$(q -c "insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by) values (gen_random_uuid(), '$I', 'toyyibpay', 100, 'MYR', 'pending', 'K02BILL', 'https://dev.toyyibpay.com/K02BILL', 'cccccccc-0000-4000-8000-000000000001') returning id" | tail -1)
( q -c "begin; select public.finalize_toyyibpay_payment_from_callback('$A','K02BILL',100,'K02-TX',null,now(),'{}'::jsonb); select pg_sleep(3); commit;" > "$OUT/k02_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; select c0t.claims('IA'); select public.cancel_invoice('$I',$R); commit;" > "$OUT/k02_b.txt" 2>&1; t1=$(date +%s); wait
r=$(row $I); fa=$(grep -c ERROR "$OUT/k02_a.txt")
grep -qE 'cannot_cancel_invoice_with_payments|active_toyyibpay_attempt' "$OUT/k02_b.txt" && ! grep -q 40P01 "$OUT"/k02_*.txt && [ "$fa" = 0 ] && [ "$r" = "paid/100.00/-/false" ] && log "K-02 PASS: void waited $((t1-t0))s then $(grep -oE 'cannot_cancel_invoice_with_payments|active_toyyibpay_attempt' "$OUT/k02_b.txt" | head -1); finalize ok; invoice $r; no deadlock" || log "K-02 FAIL: a=$(grep -h ERROR "$OUT/k02_a.txt" | head -1) b=$(grep -h ERROR "$OUT/k02_b.txt" | head -1) / $r"
# K-03: two voids of the same invoice at once
I=$(inv)
( q -c "begin; select c0t.claims('IA'); select public.cancel_invoice('$I',$R); select pg_sleep(3); commit;" > "$OUT/k03_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; select c0t.claims('SA'); select public.cancel_invoice('$I','Second concurrent void'); commit;" > "$OUT/k03_b.txt" 2>&1; t1=$(date +%s); wait
r=$(row $I); na=$(q -c "select count(*) from public.audit_logs where entity_type='invoices' and entity_id='$I' and summary like '%cancelled%'"); nx=$(q -c "select count(*) from public.sales_activity where type='invoice_cancelled' and note like '%Concurrent void test reason'")
grep -q already_cancelled "$OUT/k03_b.txt" && [ "$(grep -c ERROR "$OUT/k03_a.txt")" = 0 ] && [ "$r" = "cancelled/0.00/27/true" ] && [ "$na" = 1 ] && log "K-03 PASS: second void waited $((t1-t0))s then already_cancelled; one audit row; first reason kept ($r)" || log "K-03 FAIL: $(grep -h ERROR "$OUT/k03_b.txt" | head -1) / $r / audit $na"
log "invariant: cancelled invoices with amount_paid > 0 = $(q -c "select count(*) from public.invoices where status='cancelled' and amount_paid > 0")"
