-- SF-FT02 W2-M2: acceptance integrity (B5-ACC and D-W2-10 A).
-- Approvals: OWNER-CRM-W2-LOCAL-20261203 (B5) and OWNER-CRM-W2-D10-20261203 (D-W2-10 A). LOCAL AND DOCKER ONLY until a
-- separate GO.
-- Before: public.accept_quotation_unguarded accepted any sent quotation, even one whose validity date had passed (the
-- application blocked it, a direct RPC call did not), and never compared the items with the header it copies to the
-- invoice.
-- After: the same function, under the same locks, also refuses
--   quotation_expired                valid_until is before today in Malaysia time ((now() at time zone
--                                     'Asia/Kuala_Lumpur')::date); a NULL valid_until never expires (unchanged);
--   quotation_items_total_mismatch   the item total differs from the subtotal (app.quotation_assert_items_consistent,
--                                     created by W2-M1, the same check as sending).
-- Both checks run after the quotation row is locked FOR UPDATE and before app.sales_revenue_transition is set, so a
-- refused call changes nothing. Status, authorisation, lock order, writes, activity rows, signature, SECURITY DEFINER,
-- search_path and ACL are unchanged; the guarded wrapper public.accept_quotation is not touched. No data is changed:
-- the two expired sent quotations on Production stay as they are (D-W2-3 A).
-- Depends on W2-M1 (app.quotation_assert_items_consistent). Rollback restores the pre-state definition a60e0633:
-- docs/security/crm-rbac/20261203110000_w2_m2_accept_quotation_expiry.rollback.sql.

set local lock_timeout = '5s';

do $w2m2_pre$
begin
  if to_regprocedure('public.accept_quotation_unguarded(uuid)') is null
     or md5(pg_get_functiondef('public.accept_quotation_unguarded(uuid)'::regprocedure)) <> 'a60e0633611c98b9606afd4676b8121b' then
    raise exception 'w2_m2_precondition_failed: accept_quotation_unguarded is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.accept_quotation(uuid)'::regprocedure)) <> '7df1e78fde398a8e01f61a88f842176d' then
    raise exception 'w2_m2_precondition_failed: accept_quotation is not the reviewed definition - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('app.quotation_assert_items_consistent(uuid,numeric)') is null then
    raise exception 'w2_m2_precondition_failed: W2-M1 is not applied - nothing changed' using errcode = 'P0001';
  end if;
end;
$w2m2_pre$;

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
  v_valid_until date;
  v_subtotal numeric;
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

  select opportunity_id, status, valid_until, subtotal into v_locked_opportunity_id, v_status, v_valid_until, v_subtotal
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
  -- B5-ACC: valid through the whole of valid_until, Malaysia time.
  if v_valid_until is not null and v_valid_until < (now() at time zone 'Asia/Kuala_Lumpur')::date then
    raise exception 'quotation_expired' using errcode = 'P0001';
  end if;
  -- D-W2-10 A: the invoice copies these items, so they must add up to the header it copies.
  perform app.quotation_assert_items_consistent(p_quotation_id, v_subtotal);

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

do $w2m2_post$
begin
  if md5(pg_get_functiondef('public.accept_quotation_unguarded(uuid)'::regprocedure)) <> '884eac7f2a31c698136be2b0a42f527d' then
    raise exception 'w2_m2_postcondition_failed: unexpected accept_quotation_unguarded definition' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef('public.accept_quotation(uuid)'::regprocedure)) <> '7df1e78fde398a8e01f61a88f842176d'
     or has_function_privilege('anon', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.accept_quotation_unguarded(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.accept_quotation(uuid)', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.accept_quotation(uuid)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.accept_quotation(uuid)', 'EXECUTE') then
    raise exception 'w2_m2_postcondition_failed: unexpected wrapper or ACL' using errcode = 'P0001';
  end if;
end;
$w2m2_post$;
