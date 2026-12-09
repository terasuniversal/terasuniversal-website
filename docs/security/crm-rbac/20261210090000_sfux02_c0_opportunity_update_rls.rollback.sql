-- Rollback of SF-UX02 Phase C M-C0: restore the RBAC M-04 expression of sales_opportunities_update, so holders of
-- sales_quotations:edit can again UPDATE open opportunities directly (BL-SFUX02-OPP-RLS exposure returns).
-- ALTER POLICY in place (same name, no window without a policy). Guarded: exactly one UPDATE/ALL policy, RLS enabled,
-- USING = WITH CHECK holding the M-C0 expression (md5 bdf40f1e9fef9aae4e769d43df2a1af5) or already the M-04 expression
-- (re-run = no-op). Anything else = STOP, nothing changed. Post-assertion: md5 70527913ba9b5ec53f96b9ff69e5da94.

set local lock_timeout = '15s';

do $c0_rb_pre$
declare v_n int; v_q text; v_c text;
begin
  if not (select relrowsecurity from pg_class where oid = 'public.sales_opportunities'::regclass) then
    raise exception 'c0_rollback_precondition_failed: RLS not enabled - nothing changed' using errcode = 'P0001';
  end if;
  select count(*) into v_n from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and cmd in ('UPDATE', 'ALL');
  select md5(qual), md5(with_check) into v_q, v_c from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update' and cmd = 'UPDATE' and permissive = 'PERMISSIVE'
     and roles = '{authenticated}'::name[];
  if v_n <> 1 or v_q is null or v_q <> v_c or v_q not in ('bdf40f1e9fef9aae4e769d43df2a1af5', '70527913ba9b5ec53f96b9ff69e5da94') then
    raise exception 'c0_rollback_precondition_failed: unexpected policy state - nothing changed' using errcode = 'P0001';
  end if;
end;
$c0_rb_pre$;

alter policy sales_opportunities_update on public.sales_opportunities
  using (((( SELECT app.can_module('sales_opportunities'::text, 'edit'::text) AS can_module) OR ( SELECT app.can_module('sales_quotations'::text, 'edit'::text) AS can_module)) AND (stage <> ALL (ARRAY['won'::text, 'cancelled'::text]))))
  with check (((( SELECT app.can_module('sales_opportunities'::text, 'edit'::text) AS can_module) OR ( SELECT app.can_module('sales_quotations'::text, 'edit'::text) AS can_module)) AND (stage <> ALL (ARRAY['won'::text, 'cancelled'::text]))));

do $c0_rb_post$
declare v_q text; v_c text;
begin
  select md5(qual), md5(with_check) into v_q, v_c from pg_policies
   where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_update'
     and cmd = 'UPDATE' and permissive = 'PERMISSIVE' and roles = '{authenticated}'::name[];  -- §390 nit: TO/PERMISSIVE drift is visible
  if v_q is distinct from '70527913ba9b5ec53f96b9ff69e5da94' or v_c is distinct from '70527913ba9b5ec53f96b9ff69e5da94' then
    raise exception 'c0_rollback_postcondition_failed: policy not restored - rolled back' using errcode = 'P0001';
  end if;
end;
$c0_rb_post$;
