-- Rollback of SF-UX02 Q1 M-Q1b (20261212100000_sfux02_q1b_convert_core_extract.sql). Restores
-- convert_lead_to_opportunity_unguarded to the pinned pre-state (md5(pg_get_functiondef) 170b936e, O-1) and drops
-- convert_lead_to_opportunity_core. Refused while any function other than _unguarded still calls the core: roll back
-- M-Q1c (create_finance_quotation_intake) first. ACL, owner, SECURITY DEFINER and search_path of _unguarded are
-- unchanged by both directions. Re-running after a completed rollback is a no-op.

set local lock_timeout = '5s';

do $q1b_rbk$
declare
  c_sig constant text := 'public.convert_lead_to_opportunity_unguarded(uuid,text,date,numeric)';
  c_core_sig constant text := 'public.convert_lead_to_opportunity_core(uuid,text,date,numeric)';
  c_pre_md5 constant text := '170b936ebceecabb0fcd7f4add065bc6';
  c_new_body constant text := E'\nbegin\n'
                              || E'  if not (app.can_module(''sales_leads'', ''edit'') and app.can_module(''sales_opportunities'', ''edit'')) then\n'
                              || E'    raise exception ''forbidden'' using errcode = ''42501'';\n'
                              || E'  end if;\n'
                              || E'  return public.convert_lead_to_opportunity_core(p_lead_metadata_id, p_title, p_expected_close_date, p_estimated_value);\n'
                              || E'end;\n';
  c_pre_def constant text := $pre_def$CREATE OR REPLACE FUNCTION public.convert_lead_to_opportunity_unguarded(p_lead_metadata_id uuid, p_title text, p_expected_close_date date, p_estimated_value numeric)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_opportunity_id uuid;
  v_lead record;
begin
  if not (app.can_module('sales_leads', 'edit') and app.can_module('sales_opportunities', 'edit')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select * into v_lead from public.v_sales_lead_inbox where lead_metadata_id = p_lead_metadata_id;
  if v_lead is null then
    raise exception 'lead_not_found' using errcode = 'P0001';
  end if;

  if exists (select 1 from public.sales_opportunities where lead_metadata_id = p_lead_metadata_id) then
    raise exception 'opportunity_already_exists' using errcode = 'P0001';
  end if;

  insert into public.sales_opportunities (
    lead_metadata_id, company_name, contact_person, contact_email, contact_phone,
    title, programme, stage, created_by
  )
  values (
    p_lead_metadata_id, v_lead.company, v_lead.contact_name, v_lead.email, v_lead.phone,
    trim(p_title), v_lead.subject, 'qualified', auth.uid()
  )
  returning id into v_opportunity_id;

  update public.sales_opportunities
  set expected_close_date = p_expected_close_date,
      estimated_value = p_estimated_value
  where id = v_opportunity_id;

  update public.sales_lead_metadata
  set status = 'qualified', updated_at = now()
  where id = p_lead_metadata_id;

  insert into public.sales_activity (lead_metadata_id, opportunity_id, type, note, actor_id)
  values (p_lead_metadata_id, v_opportunity_id, 'opportunity_created', 'Converted to opportunity', auth.uid());

  return v_opportunity_id;
end;
$function$
$pre_def$;
  v_oid oid := to_regprocedure(c_sig);
  v_acl text;
begin
  if v_oid is null then
    raise exception 'q1b_rollback_refused: % does not exist' , c_sig using errcode = 'P0001';
  end if;
  if to_regprocedure(c_core_sig) is null then
    if md5(pg_get_functiondef(v_oid)) = c_pre_md5 then
      raise notice 'q1b rollback: already at the pre-state - nothing changed';
      return;
    end if;
    raise exception 'q1b_rollback_refused: core absent but % is not the pre-state' , c_sig using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p where p.prosrc like '%convert_lead_to_opportunity_core(%'
             and p.oid not in (v_oid, to_regprocedure(c_core_sig))) then
    raise exception 'q1b_rollback_refused: another function still calls the core - roll back M-Q1c first' using errcode = 'P0001';
  end if;
  if (select replace(p.prosrc, chr(13), '') from pg_proc p where p.oid = v_oid) <> c_new_body then
    raise exception 'q1b_rollback_refused: % is not the M-Q1b post-state' , c_sig using errcode = 'P0001';
  end if;
  select coalesce(p.proacl::text, '') into v_acl from pg_proc p where p.oid = v_oid;

  execute c_pre_def;
  execute format('drop function %s', c_core_sig);

  if md5(pg_get_functiondef(v_oid)) <> c_pre_md5
     or (select coalesce(p.proacl::text, '') from pg_proc p where p.oid = v_oid) <> v_acl
     or to_regprocedure(c_core_sig) is not null then
    raise exception 'q1b_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$q1b_rbk$;