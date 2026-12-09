-- SF-UX02 Phase C M-C0: remediate BL-SFUX02-OPP-RLS. Holders of sales_quotations:edit without sales_opportunities:edit
-- can no longer UPDATE sales_opportunities directly through the API.
-- Approval: OWNER-CRM-GO-C-LOCAL-v2-20261209 (local only); design GO_C_LOCAL_ADDENDUM_02 (e9ed796a) + 02a (bf0f159d),
-- Owner decision FINANCE ACCESS SECURITY option (ii). LOCAL FILE ONLY until a separate GO-GIT / GO-Staging / GO-Prod.
-- Defect: sales_opportunities_update (RBAC M-04) admits (sales_opportunities:edit OR sales_quotations:edit). No
-- legitimate flow uses the second branch: every application UPDATE of sales_opportunities already requires
-- sales_opportunities:edit in its server guard, and every database writer of the table is SECURITY DEFINER
-- (accept_quotation_unguarded, create_quotation_with_items, convert_lead_to_opportunity_unguarded,
-- mark_opportunity_lost_unguarded, reverse_won_opportunity, app.propagate_lead_is_test). The branch only let a
-- quotation editor move an open opportunity to lost/archived, edit its contact/value fields and reopen it.
-- Change: ALTER POLICY in place (N-20: same name, no window without a policy), dropping only that branch. The won/cancelled
-- exclusion, TO authenticated and PERMISSIVE are unchanged. Sales' own lost/archived rights are unchanged
-- (BL-SFUX02-OPP-STAGE, separate decision).
-- Guarded (N-22): exactly one UPDATE/ALL policy on the table, RLS enabled, and USING = WITH CHECK holding the M-04
-- expression (md5 70527913ba9b5ec53f96b9ff69e5da94) or already the M-C0 expression (re-run = no-op). Anything else =
-- STOP, nothing changed. Post-assertion checks the M-C0 md5, one UPDATE policy and RLS still enabled.
-- Lock (N-21): ALTER POLICY takes ACCESS EXCLUSIVE on sales_opportunities; lock_timeout 15s, fails cleanly if exceeded.
-- Rollback: docs/security/crm-rbac/20261210090000_sfux02_c0_opportunity_update_rls.rollback.sql.

set local lock_timeout = '15s';

do $c0_pre$
declare v_n int; v_q text; v_c text;
begin
  if to_regclass('public.sales_opportunities') is null then
    raise exception 'c0_precondition_failed: sales_opportunities absent - nothing changed' using errcode = 'P0001';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.sales_opportunities'::regclass) then
    raise exception 'c0_precondition_failed: RLS not enabled - nothing changed' using errcode = 'P0001';
  end if;
  select count(*) into v_n from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and cmd in ('UPDATE', 'ALL');
  if v_n <> 1 then
    raise exception 'c0_precondition_failed: expected exactly one UPDATE policy, found % - nothing changed', v_n using errcode = 'P0001';
  end if;
  select md5(qual), md5(with_check) into v_q, v_c from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update' and cmd = 'UPDATE' and permissive = 'PERMISSIVE'
     and roles = '{authenticated}'::name[];
  if v_q is null or v_q <> v_c or v_q not in ('70527913ba9b5ec53f96b9ff69e5da94', 'bdf40f1e9fef9aae4e769d43df2a1af5') then
    raise exception 'c0_precondition_failed: unexpected sales_opportunities_update expression - nothing changed' using errcode = 'P0001';
  end if;
end;
$c0_pre$;

alter policy sales_opportunities_update on public.sales_opportunities
  using ((( SELECT app.can_module('sales_opportunities'::text, 'edit'::text) AS can_module) AND (stage <> ALL (ARRAY['won'::text, 'cancelled'::text]))))
  with check ((( SELECT app.can_module('sales_opportunities'::text, 'edit'::text) AS can_module) AND (stage <> ALL (ARRAY['won'::text, 'cancelled'::text]))));

do $c0_post$
declare v_n int; v_q text; v_c text;
begin
  select count(*) into v_n from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and cmd in ('UPDATE', 'ALL');
  select md5(qual), md5(with_check) into v_q, v_c from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update'
     and cmd = 'UPDATE' and permissive = 'PERMISSIVE' and roles = '{authenticated}'::name[];  -- §390 nit: TO/PERMISSIVE drift is visible
  if v_n <> 1 or v_q is distinct from 'bdf40f1e9fef9aae4e769d43df2a1af5' or v_c is distinct from 'bdf40f1e9fef9aae4e769d43df2a1af5'
     or not (select relrowsecurity from pg_class where oid = 'public.sales_opportunities'::regclass) then
    raise exception 'c0_postcondition_failed: policy state not as designed - rolled back' using errcode = 'P0001';
  end if;
end;
$c0_post$;
