#!/usr/bin/env bash
# SF-UX02 D1 two-session tests: D1-T30 link vs Issue, D1-T21 cancel vs link, D1-T12 commitment update vs Issue. Real
# sessions against the throwaway container with committed synthetic data, so run it once, after run.sh (which leaves
# the container at the pre-D1 state). Docker only, --network none.
#   bash supabase/tests/sfux02_d1/conc.sh [container] [evidence-dir]
set -u; export MSYS_NO_PATHCONV=1
C=${1:-d1g2t}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_d1; M=supabase/migrations
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/conc.log"; }
: > "$OUT/conc.log"
[ "$(q -c "select count(*) from pg_namespace where nspname='d1t'")" = 0 ] || { log "FAIL container already holds committed d1t data; use a fresh container"; exit 1; }
for f in $M/20261215120000_sfux02_d1a_sponsorships_catalog.sql $M/20261215130000_sfux02_d1b_sponsorship_commitments.sql \
         $M/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.sql $M/20261215150000_sfux02_d1d_invoice_operational_exemptions.sql; do
  q -1 < $f > /dev/null 2>&1 || { log "FAIL apply $f"; exit 1; }
done
{ echo "begin;"; cat $T/10_seed.sql; echo "commit;"; } | q > /dev/null 2>&1 || { log "FAIL seed"; exit 1; }
log "D1 applied and seed committed: $(q -c "select count(*) from d1t.persona") personas"
deal(){ q -c "with d as (select d1t.deal(true, true) j) select d1t.put('q_$1', (j->>'q')::uuid)::text || d1t.put('i_$1', (j->>'inv')::uuid)::text from d" > /dev/null; }
mkc(){ q -c "select d1t.put('c_$1', d1t.uid(d1t.mkc('SE', '{\"commitment_type\":\"LO\",\"sponsor_kind\":\"employer\",\"sponsor_name\":\"$2\",\"reference_no\":\"LO-$1\"}')))" > /dev/null; }
id(){ q -c "select d1t.id('$1')"; }
# sess <persona> <sql returning text> <sleep before commit>
sess(){ cat <<SQL
\set VERBOSITY verbose
begin; select d1t.claims('$1'); set local role authenticated;
select 'RESULT ' || ($2)::text;
select pg_sleep($3); commit;
SQL
}
link(){ echo "public.link_commitment_to_quotation('$(id c_$1)'::uuid, '$(id q_$2)'::uuid, null)"; }
issue(){ echo "public.issue_invoice('$(id i_$1)'::uuid)"; }
err(){ grep -oE 'ERROR: +[0-9A-Z]{5}: [a-z_0-9:]+' "$1" | head -1; }
snapref(){ q -c "select coalesce(string_agg((e->>'reference_no')||'/'||(e->>'sponsor_name'), ','), sponsorship_snapshot::text) from public.invoices i left join lateral jsonb_array_elements(i.sponsorship_snapshot->'commitments') e on true where i.id = '$(id i_$1)' group by sponsorship_snapshot"; }
links(){ q -c "select count(*) from public.sponsorship_commitment_quotations where commitment_id = '$(id c_$1)' and quotation_id = '$(id q_$2)'"; }
nodl(){ ! grep -q '40P01' "$@"; }

# T30a: a link holds the invoice row; Issue waits, then snapshots the committed link.
deal t30a; mkc t30a "T30A Co"
sess SE "$(link t30a t30a)" 4 | q > "$OUT/t30a_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); sess SA "$(issue t30a)" 0 | q > "$OUT/t30a_second.txt" 2>&1; E=$(( $(date +%s) - S )); wait $H
log "T30a link: $(grep -c '^RESULT' "$OUT/t30a_first.txt") result; Issue (waited ${E}s): $(grep -c '^RESULT' "$OUT/t30a_second.txt") result $(err "$OUT/t30a_second.txt"); snapshot: $(snapref t30a)"
grep -q '^RESULT' "$OUT/t30a_first.txt" && grep -q '^RESULT' "$OUT/t30a_second.txt" && [ $E -ge 2 ] && [ "$(snapref t30a)" = "LO-t30a/T30A Co" ] && nodl "$OUT"/t30a_*.txt \
  && log "CHECK PASS D1-T30a link first: Issue waits and snapshots the link" || log "CHECK FAIL D1-T30a"

# T30b: Issue holds the invoice row; the link waits, then sees the issued invoice and is refused.
deal t30b; mkc t30b "T30B Co"
sess SA "$(issue t30b)" 4 | q > "$OUT/t30b_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); sess SE "$(link t30b t30b)" 0 | q > "$OUT/t30b_second.txt" 2>&1; E=$(( $(date +%s) - S )); wait $H
log "T30b Issue: $(grep -c '^RESULT' "$OUT/t30b_first.txt") result; link (waited ${E}s): $(err "$OUT/t30b_second.txt"); snapshot: $(snapref t30b); link rows: $(links t30b t30b)"
grep -q '^RESULT' "$OUT/t30b_first.txt" && grep -q 'P0001: invoice_already_issued' "$OUT/t30b_second.txt" && [ $E -ge 2 ] && [ "$(snapref t30b)" = '{"v": 0}' ] && [ "$(links t30b t30b)" = 0 ] && nodl "$OUT"/t30b_*.txt \
  && log "CHECK PASS D1-T30b Issue first: link waits, then invoice_already_issued; no link row" || log "CHECK FAIL D1-T30b"

# T21a: an Admin cancel holds the commitment; the link waits, then sees it cancelled and is refused.
deal t21a; mkc t21a "T21A Co"
sess AD "public.cancel_sponsorship_commitment('$(id c_t21a)'::uuid, 'Sponsor withdrew the order')" 4 | q > "$OUT/t21a_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); sess SE "$(link t21a t21a)" 0 | q > "$OUT/t21a_second.txt" 2>&1; E=$(( $(date +%s) - S )); wait $H
log "T21a cancel: $(grep -c '^RESULT' "$OUT/t21a_first.txt") result; link (waited ${E}s): $(err "$OUT/t21a_second.txt"); link rows: $(links t21a t21a)"
grep -q '^RESULT' "$OUT/t21a_first.txt" && grep -q 'P0001: commitment_not_active' "$OUT/t21a_second.txt" && [ $E -ge 2 ] && [ "$(links t21a t21a)" = 0 ] && nodl "$OUT"/t21a_*.txt \
  && log "CHECK PASS D1-T21a cancel first: link waits, then commitment_not_active; no link row" || log "CHECK FAIL D1-T21a"

# T21b: a link holds the commitment FOR SHARE; the cancel waits, then cancels. The link stays (history) and a cancelled
# commitment is left out of any later snapshot.
deal t21b; mkc t21b "T21B Co"
sess SE "$(link t21b t21b)" 4 | q > "$OUT/t21b_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); sess AD "public.cancel_sponsorship_commitment('$(id c_t21b)'::uuid, 'Sponsor withdrew the order')" 0 | q > "$OUT/t21b_second.txt" 2>&1; E=$(( $(date +%s) - S )); wait $H
q -c "select d1t.issue(d1t.id('i_t21b'))" > /dev/null
log "T21b link: $(grep -c '^RESULT' "$OUT/t21b_first.txt") result; cancel (waited ${E}s): $(grep -c '^RESULT' "$OUT/t21b_second.txt") result $(err "$OUT/t21b_second.txt"); status: $(q -c "select status from public.sponsorship_commitments where id = '$(id c_t21b)'"); link rows: $(links t21b t21b); snapshot after Issue: $(snapref t21b)"
grep -q '^RESULT' "$OUT/t21b_first.txt" && grep -q '^RESULT' "$OUT/t21b_second.txt" && [ $E -ge 2 ] && [ "$(links t21b t21b)" = 1 ] && [ "$(snapref t21b)" = '{"v": 0}' ] && nodl "$OUT"/t21b_*.txt \
  && log "CHECK PASS D1-T21b link first: cancel waits, then cancels; snapshot leaves the cancelled commitment out" || log "CHECK FAIL D1-T21b"

# T12a: Issue holds the linked commitment FOR SHARE; a sponsor-name update waits, then sees the frozen commitment.
deal t12a; mkc t12a "T12A Co"; q -c "select d1t.lnk('SE', d1t.id('c_t12a'), d1t.id('q_t12a'))" > /dev/null
sess SA "$(issue t12a)" 4 | q > "$OUT/t12a_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); sess SE "public.update_sponsorship_commitment('$(id c_t12a)'::uuid, '{\"sponsor_name\":\"T12A Renamed\"}'::jsonb)" 0 | q > "$OUT/t12a_second.txt" 2>&1; E=$(( $(date +%s) - S )); wait $H
log "T12a Issue: $(grep -c '^RESULT' "$OUT/t12a_first.txt") result; update (waited ${E}s): $(err "$OUT/t12a_second.txt"); snapshot: $(snapref t12a); name now: $(q -c "select sponsor_name from public.sponsorship_commitments where id = '$(id c_t12a)'")"
grep -q '^RESULT' "$OUT/t12a_first.txt" && grep -q 'P0001: commitment_frozen' "$OUT/t12a_second.txt" && [ $E -ge 2 ] && [ "$(snapref t12a)" = "LO-t12a/T12A Co" ] && nodl "$OUT"/t12a_*.txt \
  && log "CHECK PASS D1-T12a Issue first: update waits, then commitment_frozen; snapshot = stored name" || log "CHECK FAIL D1-T12a"

# T12b: the update holds the commitment; Issue waits, then snapshots the committed new name.
deal t12b; mkc t12b "T12B Co"; q -c "select d1t.lnk('SE', d1t.id('c_t12b'), d1t.id('q_t12b'))" > /dev/null
sess SE "public.update_sponsorship_commitment('$(id c_t12b)'::uuid, '{\"sponsor_name\":\"T12B Renamed\"}'::jsonb)" 4 | q > "$OUT/t12b_first.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s); sess SA "$(issue t12b)" 0 | q > "$OUT/t12b_second.txt" 2>&1; E=$(( $(date +%s) - S )); wait $H
log "T12b update: $(grep -c '^RESULT' "$OUT/t12b_first.txt") result; Issue (waited ${E}s): $(grep -c '^RESULT' "$OUT/t12b_second.txt") result $(err "$OUT/t12b_second.txt"); snapshot: $(snapref t12b)"
grep -q '^RESULT' "$OUT/t12b_first.txt" && grep -q '^RESULT' "$OUT/t12b_second.txt" && [ $E -ge 2 ] && [ "$(snapref t12b)" = "LO-t12b/T12B Renamed" ] && nodl "$OUT"/t12b_*.txt \
  && log "CHECK PASS D1-T12b update first: Issue waits, then snapshots the new name" || log "CHECK FAIL D1-T12b"
# T12c (Website section 1017 E-3, deadlock probe): Issue holds the invoice and the linked commitment; a link of a second
# commitment and an Admin grant on the same invoice start together and both wait. Any 40P01 is a FAIL.
deal t12c; mkc t12c "T12C Co"; mkc t12c2 "T12C Second Co"; q -c "select d1t.lnk('SE', d1t.id('c_t12c'), d1t.id('q_t12c'))" > /dev/null
q -c "select d1t.put('q_t12c2', d1t.id('q_t12c'))" > /dev/null
sess SA "$(issue t12c)" 4 | q > "$OUT/t12c_issue.txt" 2>&1 &
H=$!; sleep 1
S=$(date +%s)
sess SE "$(link t12c2 t12c2)" 0 | q > "$OUT/t12c_link.txt" 2>&1 &
H2=$!
sess AD "public.grant_operational_exemption('$(id i_t12c)'::uuid, 'Sponsor LO received, attend first', 'LO-t12c', '$(id c_t12c)'::uuid)" 0 | q > "$OUT/t12c_grant.txt" 2>&1
wait $H2; E=$(( $(date +%s) - S )); wait $H
log "T12c Issue: $(grep -c '^RESULT' "$OUT/t12c_issue.txt") result; link (second commitment): $(err "$OUT/t12c_link.txt"); grant: $(grep -c '^RESULT' "$OUT/t12c_grant.txt") result $(err "$OUT/t12c_grant.txt"); waited ${E}s; 40P01 lines: $(grep -c '40P01' "$OUT"/t12c_*.txt | awk -F: '{s+=$2} END {print s}'); snapshot: $(snapref t12c)"
grep -q '^RESULT' "$OUT/t12c_issue.txt" && grep -q 'P0001: invoice_already_issued' "$OUT/t12c_link.txt" && grep -q '^RESULT' "$OUT/t12c_grant.txt" && [ $E -ge 2 ] && [ "$(snapref t12c)" = "LO-t12c/T12C Co" ] && nodl "$OUT"/t12c_*.txt \
  && log "CHECK PASS D1-T12c Issue + concurrent link + grant: both wait, link refused, grant succeeds, no deadlock" || log "CHECK FAIL D1-T12c"
log "I-1 after the concurrency cases: $(q -c "select d1t.i1_violations()") violating invoices"
