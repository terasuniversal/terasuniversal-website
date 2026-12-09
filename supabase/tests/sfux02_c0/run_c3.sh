#!/usr/bin/env bash
# SF-UX02 Phase C wave 2 (M-C3a + M-C3b) runtime regression (OWNER-CRM-GO-C-LOCAL-v2-20261209). Docker only, --network none.
#   bash supabase/tests/sfux02_c0/run_c3.sh [container] [evidence-dir]
# 1. build_full.sh up to (not including) M-C3a = b50b5463 + M-C0 + M-C1 + M-C2 (SKIP_BUILD=1 reuses the container).
# 2. RED: C0 + C1 + C2 + C4 + C3 suites on the wave 1 functions, one transaction, rolled back.
# 3. GREEN: M-C3a + M-C3b + the same suites, rolled back.
# 4. C-2 / R-19: the C3-R19 lines (reverse mode: code and end state per case) must be identical in RED and GREEN.
# 5. Legacy: crm_rbac B1/B2-INV/amend chain and W2 chain, without and with M-C3; PASS/FAIL label sets must be equal.
# 6. Fail-closed (incl. RB-1: rollback refused while a void & revise revision is pending): drifted functions / a value in an M-C3a column (rows from the synthetic suites) -> M-C3b aborts with nothing changed.
# 7. Rollback cycle: apply -> re-run (no-op) -> rollback -> md5 = wave 1 -> rollback re-run -> re-apply -> GREEN.
# 8. Concurrency K-01 (wave 2), K-04..K-06 (committed synthetic data, separate sessions, M-C3 applied).
set -u; export MSYS_NO_PATHCONV=1
C=${1:-c3dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_c0
MA=supabase/migrations/20261210120000_sfux02_c3a_invoice_replacement_link.sql
MB=supabase/migrations/20261210130000_sfux02_c3b_void_and_revise.sql
RBK=docs/security/crm-rbac/20261210130000_sfux02_c3b_void_and_revise.rollback.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261210120000 bash $T/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
FNS="app.guard_sales_revenue_mutation() app.guard_quotation_lifecycle() app.enforce_invoice_financial_immutability() public.reverse_won_opportunity(uuid,text) public.create_quotation_revision(uuid,uuid) public.accept_quotation_unguarded(uuid) public.create_invoice_from_quotation_unguarded(uuid) public.reverse_won_opportunity(uuid,text,text,uuid) public.void_and_revise_invoice(uuid,text)"
FN="select string_agg(coalesce(left(md5(pg_get_functiondef(to_regprocedure(f))), 8), 'absent'), ' ' order by o) || ' col=' || (select count(*) from information_schema.columns where table_schema = 'public' and ((table_name = 'invoices' and column_name = 'replaces_invoice_id') or (table_name = 'sales_quotations' and column_name = 'void_and_revise_invoice_id'))) from unnest(string_to_array('$FNS', ' ')) with ordinality as t(f, o)"
F0=$(q -c "$FN"); log "functions pre: $F0"
suite(){ echo "set local c0.stage = 'post';"; cat $T/10_c0_suite.sql $T/20_c1_suite.sql $T/30_c2_suite.sql $T/40_c4_suite.sql $T/50_c3_suite.sql; }
count(){ echo "$(grep -c 'CHECK PASS' "$1") pass, $(grep -c 'CHECK FAIL' "$1") fail, $(grep -c ERROR "$1") error"; }
uu(){ sed -E 's/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/<uuid>/g'; }

log "== RED (wave 1 state, M-C3 absent)"
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt | uu > "$OUT/red.txt"; log "RED: $(count "$OUT/red.txt")"
log "== GREEN (M-C3a + M-C3b applied)"
{ echo "begin;"; cat $MA $MB; suite; echo "rollback;"; } | q 2>&1 | filt | uu > "$OUT/green.txt"; log "GREEN: $(count "$OUT/green.txt")"
log "C3 cases: RED $(grep -c 'CHECK PASS C3-' "$OUT/red.txt") pass / $(grep -c 'CHECK FAIL C3-' "$OUT/red.txt") fail; GREEN $(grep -c 'CHECK PASS C3-' "$OUT/green.txt") pass / $(grep -c 'CHECK FAIL C3-' "$OUT/green.txt") fail"
grep 'C3-R19' "$OUT/red.txt" > "$OUT/r19_red.txt"; grep 'C3-R19' "$OUT/green.txt" > "$OUT/r19_green.txt"
log "C-2 / R-19 reverse mode: $(wc -l < "$OUT/r19_red.txt") cases; RED pass $(grep -c 'CHECK PASS' "$OUT/r19_red.txt"), GREEN pass $(grep -c 'CHECK PASS' "$OUT/r19_green.txt"); lines identical (code + end state): $(cmp -s "$OUT/r19_red.txt" "$OUT/r19_green.txt" && echo yes || echo NO)"
log "C4 cases with M-C3: $(grep -c 'CHECK PASS C4-' "$OUT/green.txt") pass / $(grep -c 'CHECK FAIL C4-' "$OUT/green.txt") fail"

log "== Legacy SF-FT02 suites, without vs with M-C3"
bash $T/legacy_regression.sh $C base > "$OUT/legacy_a_base.txt"
bash $T/legacy_regression.sh $C c3 $MA $MB > "$OUT/legacy_a_c3.txt"
SUITES=68_sfft02_w2 bash $T/legacy_regression.sh $C base > "$OUT/legacy_w_base.txt"
SUITES=68_sfft02_w2 bash $T/legacy_regression.sh $C c3 $MA $MB > "$OUT/legacy_w_c3.txt"
for s in a w; do
  b=$(cut -d'|' -f2- "$OUT/legacy_${s}_base.txt" | grep -E '^CHECK' | sed 's/ (.*//' | sort | md5sum | cut -c1-12)
  c=$(cut -d'|' -f2- "$OUT/legacy_${s}_c3.txt" | grep -E '^CHECK' | sed 's/ (.*//' | sort | md5sum | cut -c1-12)
  log "legacy $s: base $(grep -c 'CHECK PASS' "$OUT/legacy_${s}_base.txt") pass/$(grep -c 'CHECK FAIL' "$OUT/legacy_${s}_base.txt") fail; c3 $(grep -c 'CHECK PASS' "$OUT/legacy_${s}_c3.txt") pass/$(grep -c 'CHECK FAIL' "$OUT/legacy_${s}_c3.txt") fail; label-set equal: $([ "$b" = "$c" ] && echo yes || echo NO)"
done

log "== Fail-closed (before any commit)"
fc(){ out=$( { echo "begin;"; echo "$1"; cat $MA "$2"; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q "$3" && log "$4: aborted" || log "$4: NOT ABORTED"; }
fc "create or replace function public.accept_quotation_unguarded(p_quotation_id uuid) returns void language sql security definer as 'select null';" $MB 'c3b_precondition_failed: unexpected public.accept_quotation_unguarded' "drifted accept_quotation_unguarded"
fc "create or replace function public.void_quotation(p_quotation_id uuid, p_reason text) returns void language sql security definer as 'select null';" $MB 'c3b_precondition_failed: unexpected public.void_quotation' "drifted void_quotation (M-C1 pin)"
fc "create or replace function public.cancel_invoice_unguarded(p_invoice_id uuid, p_reason text) returns jsonb language sql security definer as 'select null::jsonb';" $MB 'c3b_precondition_failed: unexpected public.cancel_invoice_unguarded' "drifted cancel_invoice_unguarded (M-C2 pin)"
fc "create or replace function app.guard_quotation_lifecycle() returns trigger language plpgsql as \$f\$ begin return new; end \$f\$;" $MB 'c3b_precondition_failed: unexpected app.guard_quotation_lifecycle' "drifted quotation lifecycle guard"
out=$( { echo "begin;"; cat $MA $MB; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q ERROR && log "control (no drift): FAILED TO APPLY" || log "control (no drift): applies cleanly"
out=$( { echo "begin;"; cat $MA; suite; echo "set local session_replication_role = replica; update public.invoices set replaces_invoice_id = id where id = (select id from public.invoices limit 1); set local session_replication_role = origin;"; cat $MB; echo "rollback;"; } | q 2>&1 )
echo "$out" | grep -q 'c3b_precondition_failed: M-C3a columns already hold values' && log "value written into an M-C3a column before M-C3b: aborted" || log "value written into an M-C3a column before M-C3b: NOT ABORTED"
out=$( { echo "begin;"; cat $MB; echo "rollback;"; } | q 2>&1 ); echo "$out" | grep -q 'c3b_precondition_failed: M-C3a columns missing' && log "M-C3b without M-C3a: aborted" || log "M-C3b without M-C3a: NOT ABORTED"
fc "create or replace function app.guard_quotation_lifecycle() returns trigger language plpgsql as \$f\$ begin return new; end \$f\$;" $RBK 'c3b_rollback_precondition_failed' "rollback on drifted lifecycle guard"
# RB-1 (Website §392): the synthetic suites leave won opportunities whose void & revise revision is not accepted yet.
rb1=$( { echo "begin;"; cat $MA $MB; suite; echo "select 'rb1 stranded: ' || count(distinct m.opportunity_id) from public.sales_quotations m join public.sales_opportunities o on o.id = m.opportunity_id where m.void_and_revise_invoice_id is not null and o.stage = 'won' and not exists (select 1 from public.sales_quotations a where a.opportunity_id = m.opportunity_id and a.status = 'accepted');"; cat $RBK; echo "select 'rb1 rollback ran';"; echo "rollback;"; } | q 2>&1 )
log "RB-1 fixture: $(echo "$rb1" | grep -o 'rb1 stranded: [0-9]*' | head -1)"
echo "$rb1" | grep -q 'c3b_rollback_precondition_failed: [0-9]* won opportunities are waiting for their void & revise revision' && ! echo "$rb1" | grep -q 'rb1 rollback ran' && log "RB-1 rollback with waiting void & revise families: aborted" || log "RB-1 rollback with waiting void & revise families: NOT ABORTED"
rb1o=$( { echo "begin;"; cat $MA $MB; suite; echo "set local app.c3b_rollback_allow_stranded = 'owner_approved';"; cat $RBK; echo "select 'rb1 override rollback ran';"; echo "rollback;"; } | q 2>&1 )
echo "$rb1o" | grep -q 'rb1 override rollback ran' && ! echo "$rb1o" | grep -q '^ERROR\|psql:.*ERROR' && log "RB-1 rollback with the Owner-approved override: applies" || log "RB-1 rollback with the Owner-approved override: FAILED $(echo "$rb1o" | grep -m1 ERROR)"
rb1w=$( { echo "begin;"; cat $MA $MB; suite; echo "set local app.c3b_rollback_allow_stranded = 'yes';"; cat $RBK; echo "select 'rb1 wrong override ran';"; echo "rollback;"; } | q 2>&1 )
echo "$rb1w" | grep -q 'c3b_rollback_precondition_failed: [0-9]* won opportunities' && log "RB-1 rollback with a wrong override value: aborted" || log "RB-1 rollback with a wrong override value: NOT ABORTED"[ "$(q -c "$FN")" = "$F0" ] && log "state after fail-closed tests equals pre: yes" || log "state after fail-closed tests equals pre: NO"

log "== Rollback cycle (committed in the throwaway container)"
q -1 < $MA > /dev/null 2>"$OUT/rc_apply_a.err" && log "apply M-C3a: ok" || log "apply M-C3a: FAIL $(grep ERROR "$OUT/rc_apply_a.err" | head -1)"
q -1 < $MB > /dev/null 2>"$OUT/rc_apply.err" && log "apply M-C3b: ok" || log "apply M-C3b: FAIL $(grep ERROR "$OUT/rc_apply.err" | head -1)"
F1=$(q -c "$FN"); log "functions after apply: $F1"
q -1 < $MA > /dev/null 2>"$OUT/rc_rerun_a.err" && q -1 < $MB > /dev/null 2>"$OUT/rc_rerun.err" && log "idempotent re-run (both): ok" || log "idempotent re-run: FAIL $(grep -h ERROR "$OUT"/rc_rerun*.err | head -1)"
[ "$(q -c "$FN")" = "$F1" ] && log "re-run changed nothing: yes" || log "re-run changed nothing: NO"
q -1 < $RBK > /dev/null 2>"$OUT/rc_rbk.err" && log "rollback: ok" || log "rollback: FAIL $(grep ERROR "$OUT/rc_rbk.err" | head -1)"
F2=$(q -c "$FN"); log "functions after rollback: $F2 (functions equal pre: $([ "${F2% col=*}" = "${F0% col=*}" ] && echo yes || echo NO); columns kept by design)"
q -1 < $RBK > /dev/null 2>"$OUT/rc_rbk2.err" && log "rollback re-run: ok (no-op)" || log "rollback re-run: FAIL $(grep ERROR "$OUT/rc_rbk2.err" | head -1)"
q -1 < $MB > /dev/null 2>"$OUT/rc_reapply.err" && log "re-apply M-C3b: ok" || log "re-apply: FAIL $(grep ERROR "$OUT/rc_reapply.err" | head -1)"
[ "$(q -c "$FN")" = "$F1" ] && log "functions after re-apply equal first apply: yes" || log "functions after re-apply equal first apply: NO"
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt | uu > "$OUT/green_reapply.txt"; log "GREEN after re-apply: $(count "$OUT/green_reapply.txt")"

log "== Concurrency (M-C3 applied, committed synthetic data, separate sessions)"
{ echo "begin;"; suite; echo "commit;"; } | q > /dev/null 2>&1
R="'Concurrent change of course dates'"
pair(){ q -c "select c0t.c3_pair(true)::text" | tail -1; }
js(){ echo "$1" | sed -E "s/.*\"$2\": \"([^\"]*)\".*/\1/"; }
as(){ echo "select c0t.claims('$1');"; }
# K-01 (wave 2): payment holds the invoice, void & revise arrives 1s later -> waits, then refused; invoice paid
P=$(pair); I=$(js "$P" inv)
( q -c "begin; $(as SA) select public.record_manual_payment('$I','bank_transfer',null,100,current_date,'K01W2',null,gen_random_uuid()); select pg_sleep(3); commit;" > "$OUT/k01w2_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as AI) select public.void_and_revise_invoice('$I',$R); commit;" > "$OUT/k01w2_b.txt" 2>&1; t1=$(date +%s); wait
r=$(q -c "select status||'/'||amount_paid from public.invoices where id='$I'")
grep -qE 'payment_dependency_exists|cannot_cancel_invoice_with_payments' "$OUT/k01w2_b.txt" && [ "$r" = "paid/100.00" ] && log "K-01 (wave 2) PASS: void & revise waited $((t1-t0))s then $(grep -oE 'payment_dependency_exists|cannot_cancel_invoice_with_payments' "$OUT/k01w2_b.txt" | head -1); invoice $r" || log "K-01 (wave 2) FAIL: $(grep -h ERROR "$OUT/k01w2_b.txt" | head -1) / $r"
# K-01b (wave 2): void & revise holds, payment arrives 1s later -> refused; invoice and quotation cancelled together
P=$(pair); I=$(js "$P" inv); A=$(js "$P" a)
( q -c "begin; $(as AI) select public.void_and_revise_invoice('$I',$R); select pg_sleep(3); commit;" > "$OUT/k01bw2_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as SA) select public.record_manual_payment('$I','bank_transfer',null,100,current_date,'K01BW2',null,gen_random_uuid()); commit;" > "$OUT/k01bw2_b.txt" 2>&1; t1=$(date +%s); wait
r=$(q -c "select i.status||'/'||i.amount_paid||'/'||q.status||'/'||(q.void_and_revise_invoice_id = i.id) from public.invoices i join public.sales_quotations q on q.id = i.quotation_id where i.id='$I'")
grep -q ERROR "$OUT/k01bw2_b.txt" && [ "$(grep -c ERROR "$OUT/k01bw2_a.txt")" = 0 ] && [ "$r" = "cancelled/0.00/cancelled/true" ] && log "K-01b (wave 2) PASS: payment waited $((t1-t0))s then refused ($(grep -ho 'ERROR: *[a-z_]*' "$OUT/k01bw2_b.txt" | head -1 | sed 's/ERROR: *//')); $r" || log "K-01b (wave 2) FAIL: $(grep -h ERROR "$OUT"/k01bw2_*.txt | head -1) / $r"
# K-04: two revisions of the same void & revise quotation at once -> one succeeds, one quotation_revision_exists
P=$(pair); I=$(js "$P" inv); A=$(js "$P" a)
q -c "begin; $(as AI) select public.void_and_revise_invoice('$I',$R); commit;" > /dev/null 2>&1
( q -c "begin; $(as SS) select public.create_quotation_revision('$A', gen_random_uuid()); select pg_sleep(3); commit;" > "$OUT/k04_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as SS) select public.create_quotation_revision('$A', gen_random_uuid()); commit;" > "$OUT/k04_b.txt" 2>&1; t1=$(date +%s); wait
n=$(q -c "select count(*) from public.sales_quotations where parent_quotation_id='$A'")
grep -q quotation_revision_exists "$OUT/k04_b.txt" && [ "$(grep -c ERROR "$OUT/k04_a.txt")" = 0 ] && [ "$n" = 1 ] && log "K-04 PASS: second revision waited $((t1-t0))s then quotation_revision_exists; revisions in family from the source = $n" || log "K-04 FAIL: $(grep -h ERROR "$OUT"/k04_*.txt | head -1) / revisions $n"
Q2=$(q -c "select id from public.sales_quotations where parent_quotation_id='$A'")
q -c "begin; $(as SS) select public.mark_quotation_sent('$Q2'); commit;" > /dev/null 2>&1
# K-05a: accept holds the revision, void_quotation arrives 1s later -> use_void_and_revise (it is accepted by then)
( q -c "begin; $(as SS) select public.accept_quotation('$Q2'); select pg_sleep(3); commit;" > "$OUT/k05a_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as SS) select public.void_quotation('$Q2',$R); commit;" > "$OUT/k05a_b.txt" 2>&1; t1=$(date +%s); wait
r=$(q -c "select status from public.sales_quotations where id='$Q2'")
grep -q use_void_and_revise "$OUT/k05a_b.txt" && [ "$(grep -c ERROR "$OUT/k05a_a.txt")" = 0 ] && [ "$r" = accepted ] && log "K-05a PASS: void waited $((t1-t0))s then use_void_and_revise; revision $r" || log "K-05a FAIL: $(grep -h ERROR "$OUT"/k05a_*.txt | head -1) / $r"
# K-05b: void_quotation holds a sent revision, accept arrives 1s later -> invalid_transition (it is cancelled by then)
P=$(pair); I=$(js "$P" inv); A=$(js "$P" a)
q -c "begin; $(as AI) select public.void_and_revise_invoice('$I',$R); commit;" > /dev/null 2>&1
q -c "begin; $(as SS) select public.create_quotation_revision('$A', gen_random_uuid()); commit;" > /dev/null 2>&1
Q3=$(q -c "select id from public.sales_quotations where parent_quotation_id='$A'"); q -c "begin; $(as SS) select public.mark_quotation_sent('$Q3'); commit;" > /dev/null 2>&1
( q -c "begin; $(as SS) select public.void_quotation('$Q3',$R); select pg_sleep(3); commit;" > "$OUT/k05b_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as SS) select public.accept_quotation('$Q3'); commit;" > "$OUT/k05b_b.txt" 2>&1; t1=$(date +%s); wait
r=$(q -c "select status from public.sales_quotations where id='$Q3'")
grep -q invalid_transition "$OUT/k05b_b.txt" && [ "$(grep -c ERROR "$OUT/k05b_a.txt")" = 0 ] && [ "$r" = cancelled ] && log "K-05b PASS: accept waited $((t1-t0))s then invalid_transition; revision $r" || log "K-05b FAIL: $(grep -h ERROR "$OUT"/k05b_*.txt | head -1) / $r"
# K-06a: issue of the replacement invoice holds it, void & revise of that invoice arrives 1s later -> waits, then succeeds on the issued unpaid invoice
q -c "begin; $(as FB) select public.create_invoice_from_quotation('$Q2'); commit;" > /dev/null 2>&1
I2=$(q -c "select id from public.invoices where quotation_id='$Q2'")
( q -c "begin; $(as SA) select public.issue_invoice('$I2'); select pg_sleep(3); commit;" > "$OUT/k06a_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as AI) select public.void_and_revise_invoice('$I2',$R); commit;" > "$OUT/k06a_b.txt" 2>&1; t1=$(date +%s); wait
r=$(q -c "select i.status||'/'||(i.issued_at is not null)||'/'||q.status||'/'||(q.void_and_revise_invoice_id = i.id) from public.invoices i join public.sales_quotations q on q.id = i.quotation_id where i.id='$I2'")
[ "$(grep -c ERROR "$OUT/k06a_a.txt")" = 0 ] && [ "$(grep -c ERROR "$OUT/k06a_b.txt")" = 0 ] && [ "$r" = "cancelled/true/cancelled/true" ] && log "K-06a PASS: void & revise waited $((t1-t0))s for the issue, then cancelled the issued unpaid replacement with its quotation ($r)" || log "K-06a FAIL: a=$(grep -h ERROR "$OUT/k06a_a.txt" | head -1) b=$(grep -h ERROR "$OUT/k06a_b.txt" | head -1) / $r"
# K-06b: void & revise of a draft replacement holds it, issue arrives 1s later -> refused, nothing issued
P=$(pair); I=$(js "$P" inv); A=$(js "$P" a)
q -c "begin; $(as AI) select public.void_and_revise_invoice('$I',$R); commit;" > /dev/null 2>&1
q -c "begin; $(as SS) select public.create_quotation_revision('$A', gen_random_uuid()); commit;" > /dev/null 2>&1
Q4=$(q -c "select id from public.sales_quotations where parent_quotation_id='$A'")
q -c "begin; $(as SS) select public.mark_quotation_sent('$Q4'); select public.accept_quotation('$Q4'); commit;" > /dev/null 2>&1
q -c "begin; $(as FB) select public.create_invoice_from_quotation('$Q4'); commit;" > /dev/null 2>&1
I4=$(q -c "select id from public.invoices where quotation_id='$Q4'")
( q -c "begin; $(as AI) select public.void_and_revise_invoice('$I4',$R); select pg_sleep(3); commit;" > "$OUT/k06b_a.txt" 2>&1 ) &
sleep 1; t0=$(date +%s)
q -c "begin; set local lock_timeout='15s'; $(as SA) select public.issue_invoice('$I4'); commit;" > "$OUT/k06b_b.txt" 2>&1; t1=$(date +%s); wait
r=$(q -c "select status||'/'||(issued_at is not null)||'/'||(replaces_invoice_id = '$I') from public.invoices where id='$I4'")
grep -q ERROR "$OUT/k06b_b.txt" && [ "$(grep -c ERROR "$OUT/k06b_a.txt")" = 0 ] && [ "$r" = "cancelled/false/true" ] && log "K-06b PASS: issue waited $((t1-t0))s then refused ($(grep -ho 'ERROR: *[a-z_]*' "$OUT/k06b_b.txt" | head -1 | sed 's/ERROR: *//')); replacement $r" || log "K-06b FAIL: $(grep -h ERROR "$OUT"/k06b_*.txt | head -1) / $r"
grep -l 40P01 "$OUT"/k0*.txt > /dev/null 2>&1 && log "deadlock seen: YES" || log "deadlock seen: none"
log "invariant: opportunities with two accepted quotations = $(q -c "select count(*) from (select opportunity_id from public.sales_quotations where status='accepted' group by 1 having count(*) > 1) x")"
log "invariant: cancelled invoices with amount_paid > 0 = $(q -c "select count(*) from public.invoices where status='cancelled' and amount_paid > 0")"
log "invariant: replacements not pointing at a cancelled marked invoice = $(q -c "select count(*) from public.invoices n where n.replaces_invoice_id is not null and not exists (select 1 from public.invoices o join public.sales_quotations m on m.void_and_revise_invoice_id = o.id where o.id = n.replaces_invoice_id and o.status = 'cancelled')")"
log "invariant: originals with more than one replacement = $(q -c "select count(*) from (select replaces_invoice_id from public.invoices where replaces_invoice_id is not null group by 1 having count(*) > 1) x")"
