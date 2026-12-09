#!/usr/bin/env bash
# Phase C regression of the existing SF-FT02 database suites (B1 65, B2-INV 66/67, W2 68) on the repo-tip fixture.
# One transaction, rolled back: [optional Phase C migrations] + crm_rbac 10_seed .. 60_t1 + SUITES (default 65 66 67;
# 68 adds personas that collide with 66, so it runs as its own chain: SUITES=68_sfft02_w2), every stage flag = 'post'.
#   bash supabase/tests/sfux02_c0/legacy_regression.sh <container> <label> [migration files...] > out.txt
# Prints the CHECK/MATRIX lines; compare the PASS/FAIL sets of a baseline run and a Phase C run (they must be equal).
set -u; export MSYS_NO_PATHCONV=1
C=$1; LABEL=$2; shift 2
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/crm_rbac
{
  echo "begin;"
  for f in "$@"; do echo "\\echo == apply $f"; cat "$f"; echo; done
  echo "set local stg.b1 = 'post'; set local stg.b2 = 'post'; set local stg.amend = 'post'; set local stg.w2 = 'post';"
  # Phase C flags follow what is actually in the fixture (M-C1 may already be part of the built baseline).
  echo "select set_config('stg.c1', case when to_regprocedure('public.void_quotation(uuid,text)') is not null then 'post' else 'pre' end, true),"
  echo "  set_config('stg.c2', case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoices' and column_name = 'cancellation_reason') then 'post' else 'pre' end, true);"
  for f in 10_seed 20_matrix 30_checks 40_m10 50_m11 60_t1 ${SUITES:-65_sfft02_b1 66_sfft02_b2inv 67_sfft02_b2inv_amend}; do
    echo "\\echo == $f"; cat $T/$f.sql; echo
  done
  echo "rollback;"
} | docker exec -i $C psql -U postgres -h localhost -X -q -At 2>&1 \
  | sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(CHECK|MATRIX|ERROR|psql:.*ERROR|== )' | sed "s/^/$LABEL|/"
