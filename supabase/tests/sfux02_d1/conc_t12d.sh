#!/usr/bin/env bash
# SF-UX02 D1-T12d (Website sections 1019-1022, E-4): link/unlink against an invoice created while they wait on the
# quotation lock. Real sessions, committed synthetic data, Docker only, --network none.
#   bash supabase/tests/sfux02_d1/conc_t12d.sh [container] [evidence-dir] [M-D1b file]
# If the container holds no d1t data yet, M-D1a, the given M-D1b (default: the repo file), M-D1c, M-D1d and the seed are
# applied and committed first (pre-D1 container required). Otherwise (after conc.sh) the applied state is used as is.
# RED = the M-D1b before the E-4 guard (link/unlink proceed on an invoice they never locked); GREEN = the repo M-D1b.
# A case counts only if the waiting session was seen in pg_stat_activity with wait_event_type 'Lock' before the
# quotation lock was released; otherwise it is INVALID, not PASS.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-d1g2t}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_d1; M=supabase/migrations
D1B=${3:-$M/20261215130000_sfux02_d1b_sponsorship_commitments.sql}
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/t12d.log"; }
: > "$OUT/t12d.log"
if [ "$(q -c "select count(*) from pg_namespace where nspname='d1t'")" = 0 ]; then
  for f in $M/20261215120000_sfux02_d1a_sponsorships_catalog.sql $D1B \
           $M/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.sql $M/20261215150000_sfux02_d1d_invoice_operational_exemptions.sql; do
    q -1 < $f > /dev/null 2>&1 || { log "FAIL apply $f"; exit 1; }
  done
  { echo "begin;"; cat $T/10_seed.sql; echo "commit;"; } | q > /dev/null 2>&1 || { log "FAIL seed"; exit 1; }
  log "applied M-D1a, $(basename $D1B) (sha256 $(sha256sum $D1B | cut -c1-16)), M-D1c, M-D1d; seed committed"
else
  log "using the applied state (d1t present)"
fi
log "link md5 $(q -c "select md5(pg_get_functiondef('public.link_commitment_to_quotation(uuid,uuid,numeric)'::regprocedure))"), unlink md5 $(q -c "select md5(pg_get_functiondef('public.unlink_commitment_from_quotation(uuid,uuid,text)'::regprocedure))"), guard present: $(q -c "select count(*) from pg_proc where proname in ('link_commitment_to_quotation','unlink_commitment_from_quotation') and prosrc like '%invoice_created_concurrently%'")/2"
id(){ q -c "select d1t.id('$1')"; }
setup(){ # key, link first (yes/no): accepted QT without an invoice + one commitment (+ a committed link)
  q -c "with d as (select d1t.deal(true, false) j) select d1t.put('q_$1', (j->>'q')::uuid) from d" > /dev/null
  q -c "select d1t.put('c_$1', d1t.uid(d1t.mkc('SE', '{\"commitment_type\":\"LO\",\"sponsor_kind\":\"employer\",\"sponsor_name\":\"$1 Co\",\"reference_no\":\"LO-$1\"}')))" > /dev/null
  [ "$2" = yes ] && q -c "select d1t.lnk('SE', d1t.id('c_$1'), d1t.id('q_$1'))" > /dev/null
  return 0
}
# holder: postgres session that takes the QT lock, waits for the app session, checks it is waiting, creates the invoice
# (as SA through the real RPC; its own FOR UPDATE re-enters the held lock) and commits.
holder(){ cat <<SQL
\set VERBOSITY verbose
begin;
select 'LOCKED ' || id from public.sales_quotations where id = '$(id q_$1)' for update;
select pg_sleep(3);
select 'WAITCHECK ' || coalesce((select wait_event_type from pg_stat_activity where application_name = 'd1_t12d_$1'), 'none');
select d1t.claims('SA');
select 'CREATED ' || public.create_invoice_from_quotation('$(id q_$1)'::uuid)::text;
commit;
SQL
}
app(){ # key, persona, call
  cat <<SQL
\set VERBOSITY verbose
set application_name = 'd1_t12d_$1';
begin; select d1t.claims('$2'); set local role authenticated;
select 'RESULT ' || ($3)::text;
commit;
SQL
}
err(){ grep -oE 'ERROR: +[0-9A-Z]{5}: [a-z_0-9:]+' "$1" | head -1; }
links(){ q -c "select count(*) from public.sponsorship_commitment_quotations where commitment_id = d1t.id('c_$1') and quotation_id = d1t.id('q_$1')"; }
issue_after(){ q -c "select d1t.issue((select i.id from public.invoices i where i.quotation_id = d1t.id('q_$1')))" > /dev/null
  q -c "select coalesce(sponsorship_snapshot::text, 'NULL') from public.invoices where quotation_id = d1t.id('q_$1')"; }
valid(){ grep -q '^WAITCHECK Lock' "$1"; }

# T12d-open (link): the invoice appears while link waits on the quotation lock.
setup t12dl no
holder t12dl | q > "$OUT/t12dl_holder.txt" 2>&1 &
H=$!; sleep 1
app t12dl SE "public.link_commitment_to_quotation('$(id c_t12dl)'::uuid, '$(id q_t12dl)'::uuid, null)" | q > "$OUT/t12dl_link.txt" 2>&1; wait $H
S=$(issue_after t12dl)
log "T12d-open link: $(grep -m1 '^WAITCHECK' "$OUT/t12dl_holder.txt"); created $(grep -c '^CREATED' "$OUT/t12dl_holder.txt"); link: $(grep -c '^RESULT' "$OUT/t12dl_link.txt") result $(err "$OUT/t12dl_link.txt"); link rows $(links t12dl); snapshot after Issue $S"
if ! valid "$OUT/t12dl_holder.txt"; then log "CHECK INVALID D1-T12d-open link (link was not seen waiting on the lock)"
elif grep -q 'P0001: invoice_created_concurrently' "$OUT/t12dl_link.txt" && [ "$(links t12dl)" = 0 ] && [ "$S" = '{"v": 0}' ]; then log "CHECK PASS D1-T12d-open link -> invoice_created_concurrently, no link row, snapshot {\"v\": 0}"
else log "CHECK FAIL D1-T12d-open link (link proceeded on an invoice it never locked)"; fi

# T12d-open (unlink): the same for an existing link; the link row must stay.
setup t12du yes
holder t12du | q > "$OUT/t12du_holder.txt" 2>&1 &
H=$!; sleep 1
app t12du SE "public.unlink_commitment_from_quotation('$(id c_t12du)'::uuid, '$(id q_t12du)'::uuid, null)" | q > "$OUT/t12du_unlink.txt" 2>&1; wait $H
S=$(issue_after t12du)
log "T12d-open unlink: $(grep -m1 '^WAITCHECK' "$OUT/t12du_holder.txt"); created $(grep -c '^CREATED' "$OUT/t12du_holder.txt"); unlink: $(grep -c '^RESULT' "$OUT/t12du_unlink.txt") result $(err "$OUT/t12du_unlink.txt"); link rows $(links t12du); snapshot after Issue $(echo "$S" | grep -oE '"reference_no": "[^"]+"' || echo "$S")"
if ! valid "$OUT/t12du_holder.txt"; then log "CHECK INVALID D1-T12d-open unlink (unlink was not seen waiting on the lock)"
elif grep -q 'P0001: invoice_created_concurrently' "$OUT/t12du_unlink.txt" && [ "$(links t12du)" = 1 ] && echo "$S" | grep -q '"reference_no": "LO-t12du"'; then log "CHECK PASS D1-T12d-open unlink -> invoice_created_concurrently, link kept, snapshot has it"
else log "CHECK FAIL D1-T12d-open unlink (unlink proceeded on an invoice it never locked)"; fi

# T12d-b: link holds the quotation first; create + Issue in one session start meanwhile and must wait.
setup t12db no
cat <<SQL | q > "$OUT/t12db_link.txt" 2>&1 &
\set VERBOSITY verbose
begin; select d1t.claims('SE'); set local role authenticated;
select 'RESULT ' || public.link_commitment_to_quotation('$(id c_t12db)'::uuid, '$(id q_t12db)'::uuid, null)::text;
select pg_sleep(4); commit;
SQL
H=$!; sleep 1
S0=$(date +%s)
cat <<SQL | q > "$OUT/t12db_create_issue.txt" 2>&1
\set VERBOSITY verbose
begin; select d1t.claims('SA');
select 'CREATED ' || public.create_invoice_from_quotation('$(id q_t12db)'::uuid)::text;
select 'ISSUED ' || public.issue_invoice((select i.id from public.invoices i where i.quotation_id = '$(id q_t12db)'))::text;
commit;
SQL
E=$(( $(date +%s) - S0 )); wait $H
S=$(q -c "select coalesce(sponsorship_snapshot::text, 'NULL') from public.invoices where quotation_id = d1t.id('q_t12db')")
log "T12d-b link: $(grep -c '^RESULT' "$OUT/t12db_link.txt") result; create+Issue (waited ${E}s): created $(grep -c '^CREATED' "$OUT/t12db_create_issue.txt"), issued $(grep -c '^ISSUED' "$OUT/t12db_create_issue.txt") $(err "$OUT/t12db_create_issue.txt"); snapshot refs $(echo "$S" | grep -oE '"reference_no": "[^"]+"' | tr '\n' ' ')"
grep -q '^RESULT' "$OUT/t12db_link.txt" && grep -q '^ISSUED' "$OUT/t12db_create_issue.txt" && [ $E -ge 2 ] && echo "$S" | grep -q '"reference_no": "LO-t12db"' && ! grep -q 40P01 "$OUT"/t12db_*.txt \
  && log "CHECK PASS D1-T12d-b link holds the quotation: create waits, the snapshot includes the link" || log "CHECK FAIL D1-T12d-b"
log "I-1 after T12d: $(q -c "select d1t.i1_violations()") violating invoices"
