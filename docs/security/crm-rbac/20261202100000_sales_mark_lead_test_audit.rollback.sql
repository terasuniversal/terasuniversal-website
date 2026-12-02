-- Rollback of 20261202100000_sales_mark_lead_test_audit (SF-FT02 W1 B1, O-1).
-- Restores public.mark_lead_test_unguarded to the exact pre-migration definition (md5(pg_get_functiondef) 3637c045...,
-- Production and Staging 2 Dec 2026). CREATE OR REPLACE keeps owner and grants, so the ACL is unchanged. Audit rows
-- already written are kept (audit history is never deleted). Run in one transaction; application rollback first.

set local lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.mark_lead_test_unguarded(p_lead_metadata_id uuid, p_is_test boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if app.current_role() <> 'super_admin' then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_lead_metadata_id is null then
    raise exception 'invalid_input' using errcode = 'P0001';
  end if;
  update public.sales_lead_metadata
  set is_test = coalesce(p_is_test, false),
      updated_at = now()
  where id = p_lead_metadata_id;
  if not found then
    raise exception 'lead_not_found' using errcode = 'P0001';
  end if;
end;
$function$;

do $o1_rb$
begin
  if md5(pg_get_functiondef('public.mark_lead_test_unguarded(uuid,boolean)'::regprocedure)) <> '3637c045180110685c6f2b2f2994393c' then
    raise exception 'sfft02_o1_rollback_failed: definition not restored exactly' using errcode = 'P0001';
  end if;
  if has_function_privilege('authenticated', 'public.mark_lead_test_unguarded(uuid,boolean)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mark_lead_test_unguarded(uuid,boolean)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.mark_lead_test(uuid,boolean)', 'EXECUTE') then
    raise exception 'sfft02_o1_rollback_failed: unexpected ACL' using errcode = 'P0001';
  end if;
end;
$o1_rb$;
