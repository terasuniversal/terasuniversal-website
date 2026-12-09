#!/usr/bin/env bash
# SF-UX02 Phase C C4 (paid / partially paid protection, no logic change). Docker only, --network none.
#   bash supabase/tests/sfux02_c0/run_c4.sh [container] [evidence-dir]
# Builds b50b5463 + M-C0 + M-C1 (SKIP_BUILD=1 reuses), then runs the C4 suite without and with M-C2.
# C4 holds only if every C4 label passes in both runs and the two label sets are identical.
set -u; export MSYS_NO_PATHCONV=1
C=${1:-c4dev}; OUT=${2:-$(mktemp -d)}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/sfux02_c0
MIG=supabase/migrations/20261210110000_sfux02_c2_invoice_void_reason.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/run.log"; }
filt(){ sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|ERROR|psql:.*ERROR)'; }
: > "$OUT/run.log"; log "evidence: $OUT"
[ "${SKIP_BUILD:-0}" = 1 ] || { STOP_BEFORE=20261210110000 bash $T/build_full.sh $C > "$OUT/build.log" 2>&1; grep -E '^(FAIL|skip)' "$OUT/build.log" | tee -a "$OUT/run.log"; }
suite(){ echo "set local c0.stage = 'post';"; cat $T/10_c0_suite.sql $T/20_c1_suite.sql $T/30_c2_suite.sql $T/40_c4_suite.sql; }
{ echo "begin;"; suite; echo "rollback;"; } | q 2>&1 | filt | grep -E 'C4-|ERROR' > "$OUT/c4_without_mc2.txt"
{ echo "begin;"; cat $MIG; suite; echo "rollback;"; } | q 2>&1 | filt | grep -E 'C4-|ERROR' > "$OUT/c4_with_mc2.txt"
for s in without with; do log "C4 $s M-C2: $(grep -c 'CHECK PASS' "$OUT/c4_${s}_mc2.txt") pass, $(grep -c 'CHECK FAIL' "$OUT/c4_${s}_mc2.txt") fail, $(grep -c ERROR "$OUT/c4_${s}_mc2.txt") error"; done
a=$(sed 's/ (.*//' "$OUT/c4_without_mc2.txt" | sort | md5sum | cut -c1-12); b=$(sed 's/ (.*//' "$OUT/c4_with_mc2.txt" | sort | md5sum | cut -c1-12)
log "label sets identical (no behaviour change for paid documents): $([ "$a" = "$b" ] && echo yes || echo NO)"
