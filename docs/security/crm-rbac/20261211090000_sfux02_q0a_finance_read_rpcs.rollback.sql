-- Rollback for 20261211090000_sfux02_q0a_finance_read_rpcs.sql (SF-UX02 Q0 M-Q0a). Removes only the four read RPCs
-- that migration added. Nothing else was changed by it, so nothing else is restored. Must not run after M-Q0b is
-- applied: Finance pages then depend on these RPCs, so the rollback refuses while the narrowed policy is in place.

do $pre$
begin
  if exists (select 1 from pg_policies
             where schemaname = 'public' and tablename = 'sales_opportunities' and policyname = 'sales_opportunities_select'
               and qual not like '%invoices%') then
    raise exception 'q0a_rollback_refused: sales_opportunities_select no longer admits invoices (M-Q0b applied); roll M-Q0b back first';
  end if;
end;
$pre$;

drop function if exists public.get_opportunity_refs(uuid[]);
drop function if exists public.get_quotation_customer_fallback(uuid);
drop function if exists public.list_quotable_opportunities(text, integer, integer);
drop function if exists public.get_sales_report_metrics(timestamptz, timestamptz);

do $post$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public'
               and p.proname in ('get_opportunity_refs', 'get_quotation_customer_fallback', 'list_quotable_opportunities', 'get_sales_report_metrics')) then
    raise exception 'q0a_rollback_postcondition_failed: a Q0a function is still present';
  end if;
end;
$post$;
