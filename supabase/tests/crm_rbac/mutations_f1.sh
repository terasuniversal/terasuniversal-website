#!/usr/bin/env bash
# Sales Timeline F1 mutation tests (Docker only). Each mutant is the F1 migration with ONE rule weakened and its
# postcondition removed (so the matrix itself must catch it); applied on the released state (E) in a rolled-back
# transaction, then the F1 matrix and the bug reproduction run. A mutant is killed when any F1 case or check fails.
#   bash supabase/tests/crm_rbac/mutations_f1.sh <container-at-S0> <evidence-dir>
set -u; export MSYS_NO_PATHCONV=1
C=${1:?container}; OUT=${2:?evidence dir}; mkdir -p "$OUT"
ROOT=$(cd "$(dirname "$0")/../../.." && pwd); cd "$ROOT"
T=supabase/tests/crm_rbac; M=supabase/migrations
REL="20261201100000 20261201101000 20261201102000 20261201103000 20261201104000 20261201110000 20261201111000 20261201120000 20261201121000 20261201130000 20261201140000"
F1=$M/20261201160000_sales_activity_insert_module_parity.sql
q(){ docker exec -i $C psql -U postgres -h localhost -X -q -v ON_ERROR_STOP=1 -At "$@"; }
log(){ echo "$*" | tee -a "$OUT/mutations.log"; }
mig(){ local v; for v in $REL; do f=$(ls $M | grep "^${v}_"); if [ "$v" = 20261201121000 ] && [ -n "${M05_FILE:-}" ]; then cat "$M05_FILE"; else cat "$M/$f"; fi; echo; done; }
: > "$OUT/mutations.log"
# name | perl substitution applied to the F1 body (after removing the postcondition block)
MUT=(
  "lead edit right removed|s/if not app\.can_module\('sales_leads', 'edit'\) then/if false then/"
  "opportunity edit right removed|s/elsif not app\.can_module\('sales_opportunities', 'edit'\) then/elsif false then/"
  "quotation edit right removed|s/if not app\.can_module\('sales_quotations', 'edit'\) then/if false then/"
  "lead right reverted to Admin only (the bug)|s/if not app\.can_module\('sales_leads', 'edit'\) then/if not (app.is_admin() and public.has_module_access_level('sales_leads', 'edit')) then/"
  "won state check removed|s/when 'won' then m\.status = 'won'/when 'won' then true/"
  "lost state check removed|s/when 'lost' then m\.status = 'lost'/when 'lost' then true/"
  "lead status_changed state check removed|s/when 'status_changed' then m\.status not in \('won', 'lost'\)/when 'status_changed' then true/"
  "follow-up state check removed|s/when 'followup_scheduled' then m\.follow_up_at is not null/when 'followup_scheduled' then true/"
  "qualification actor check removed|s/when 'qualification_changed' then m\.qualification_changed_by is not distinct from auth\.uid\(\)/when 'qualification_changed' then true/"
  "opportunity stage state check removed|s/when 'status_changed' then o\.stage not in \('won', 'lost', 'cancelled'\)/when 'status_changed' then true/"
  "company_linked state check removed|s/when 'company_linked' then o\.company_id is not null/when 'company_linked' then true/"
  "quotation status checks removed|s/when 'quotation_sent' then q\.status = 'sent'\n\s*else q\.status = 'draft'/when 'quotation_sent' then true else true/"
  "opportunity context membership removed|s/where o\.id = p_opportunity_id\n\s*and o\.lead_metadata_id = p_lead_metadata_id\n\s*and case p_type/where o.id = p_opportunity_id and case p_type/"
  "quotation context membership removed|s/and q\.opportunity_id = p_opportunity_id\n\s*and o\.lead_metadata_id = p_lead_metadata_id\n\s*and case p_type/and case p_type/"
  "company_created opened to Editors|s/elsif p_type = 'company_created' then\n(.*?)if not app\.is_admin\(\) then\n\s*return false;\n\s*end if;/elsif p_type = 'company_created' then\n\$1/s"
  "default deny turned into allow|s/-- default deny: RPC-only types, unknown types and unsupported contexts\.\n\s*return false;/return true;/"
)
killed=0; total=0
for spec in "${MUT[@]}"; do
  name=${spec%%|*}; sub=${spec#*|}; total=$((total+1))
  body=$(perl -0pe 's/do \$f1_post\$.*?\$f1_post\$;//s' "$F1" | perl -0pe "$sub")
  if [ "$body" = "$(perl -0pe 's/do \$f1_post\$.*?\$f1_post\$;//s' "$F1")" ]; then log "NOT APPLIED - $name"; continue; fi
  out=$( { echo "begin;"; mig; echo "$body"; cat $T/10_seed.sql $T/20_matrix.sql $T/30_checks.sql $T/40_m10.sql $T/50_m11.sql $T/70_f1.sql
           echo "select * from rbac_test.f1('G');"; echo "select rbac_test.f1_repro('G');"; echo "rollback;"; } | q 2>&1 \
         | sed 's/^psql:[^ ]* NOTICE:  //; s/^NOTICE:  //' | grep -E '^(TOTAL F1|CHECK FAIL F1|FAIL F1|ERROR)' )
  f=$(echo "$out" | grep -m1 -E '^TOTAL F1' | sed -E 's/.*fail=([0-9]+).*/\1/')
  if echo "$out" | grep -q '^ERROR'; then log "ERROR - $name: $(echo "$out" | grep -m1 ERROR | cut -c1-140)";
  elif [ "${f:-0}" != 0 ] || echo "$out" | grep -q 'CHECK FAIL F1'; then killed=$((killed+1)); log "killed - $name ($(echo "$out" | grep -m1 -E '^(FAIL F1|CHECK FAIL F1)' | cut -c1-120))";
  else log "SURVIVED - $name"; fi
done
log "# F1 mutations: $killed/$total killed"
