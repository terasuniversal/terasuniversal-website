-- Rollback of 20261203110000_w2_m2_accept_quotation_expiry (SF-FT02 W2-M2).
-- Restores public.accept_quotation_unguarded to a60e0633 exactly: no expiry or item-total check in the RPC (the
-- application expiry check remains). Run as ONE transaction as postgres, AFTER the application rollback. Refuses with
-- nothing changed unless the W2-M2 definition is in place. The wrapper public.accept_quotation is not touched.
set local lock_timeout = '5s';

do $rb$
begin
  if md5(pg_get_functiondef('public.accept_quotation_unguarded(uuid)'::regprocedure)) <> '884eac7f2a31c698136be2b0a42f527d' then
    raise exception 'w2_m2_rollback_refused: the W2-M2 definition is not in place - nothing changed' using errcode = 'P0001';
  end if;
end;
$rb$;

CREATE OR REPLACE FUNCTION public.accept_quotation_unguarded(p_quotation_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_opportunity_id uuid;
  v_locked_opportunity_id uuid;
  v_lead_metadata_id uuid;
  v_status text;
  v_opportunity_stage text;
  v_now timestamptz := now();
begin
  if not app.can_module('sales_quotations', 'edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select opportunity_id into v_opportunity_id
  from public.sales_quotations
  where id = p_quotation_id;
  if v_opportunity_id is null then
    raise exception 'quotation_not_found' using errcode = 'P0001';
  end if;

  select lead_metadata_id, stage into v_lead_metadata_id, v_opportunity_stage
  from public.sales_opportunities
  where id = v_opportunity_id
  for update;
  if v_lead_metadata_id is null then
    raise exception 'opportunity_not_found' using errcode = 'P0001';
  end if;
  if v_opportunity_stage in ('won', 'lost', 'cancelled') then
    raise exception 'invalid_transition: opportunity is already resolved (current stage: %)', v_opportunity_stage using errcode = 'P0001';
  end if;

  select opportunity_id, status into v_locked_opportunity_id, v_status
  from public.sales_quotations
  where id = p_quotation_id
  for update;
  if v_locked_opportunity_id is distinct from v_opportunity_id then
    raise exception 'quotation_opportunity_changed_during_acceptance' using errcode = 'P0001',
      detail = 'The quotation relationship changed while acceptance was being prepared; retry after reloading the quotation.';
  end if;
  if v_status is distinct from 'sent' then
    raise exception 'invalid_transition: only a sent quotation can be accepted (current status: %)', v_status using errcode = 'P0001';
  end if;

  perform set_config('app.sales_revenue_transition', 'accept', true);
  update public.sales_quotations
  set status = 'accepted', accepted_at = v_now, updated_at = v_now
  where id = p_quotation_id;
  update public.sales_opportunities
  set stage = 'won', won_at = v_now, updated_at = v_now
  where id = v_opportunity_id;
  update public.sales_lead_metadata
  set status = 'won', won_at = v_now, follow_up_at = null, updated_at = v_now
  where id = v_lead_metadata_id;

  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id) values
    (v_lead_metadata_id, v_opportunity_id, p_quotation_id, 'quotation_accepted', 'Quotation accepted', auth.uid()),
    (v_lead_metadata_id, v_opportunity_id, null, 'opportunity_won', 'Opportunity won', auth.uid()),
    (v_lead_metadata_id, null, null, 'won', 'Lead won (quotation accepted); pending sales follow-up cleared', auth.uid());
end;
$function$;

do $rb$
begin
  if md5(pg_get_functiondef('public.accept_quotation_unguarded(uuid)'::regprocedure)) <> 'a60e0633611c98b9606afd4676b8121b'
     or md5(pg_get_functiondef('public.accept_quotation(uuid)'::regprocedure)) <> '7df1e78fde398a8e01f61a88f842176d'
     or has_function_privilege('anon', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE') then
    raise exception 'w2_m2_rollback_failed: unexpected definition or ACL after the restore' using errcode = 'P0001';
  end if;
end;
$rb$;
