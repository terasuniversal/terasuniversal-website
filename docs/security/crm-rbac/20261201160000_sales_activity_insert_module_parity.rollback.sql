-- Rollback of 20261201160000_sales_activity_insert_module_parity (Sales Timeline F1).
-- Restores app.can_insert_sales_activity exactly as 20261119180000 created it (prosrc md5 5187f87ecd02505152ef4013da98500c),
-- with the same owner and EXECUTE grants. The sales_activity policies were not changed by F1 and are not touched here.
-- After this rollback, Editors with Custom access can again update leads/opportunities/quotations while their timeline
-- entry is refused (the 29 Nov bug). Approval: OWNER-CRM-SALES-TIMELINE-20261129.

do $f1_rb_requires$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure('app.can_insert_sales_activity(text,uuid,uuid,uuid)'))
       is not distinct from '5187f87ecd02505152ef4013da98500c' then
    raise exception 'f1_rollback_precondition_failed: F1 is not applied (helper already the pre-F1 body) - nothing changed' using errcode = 'P0001';
  end if;
end;
$f1_rb_requires$;

set local lock_timeout = '5s';

create or replace function app.can_insert_sales_activity(
  p_type text,
  p_lead_metadata_id uuid,
  p_opportunity_id uuid,
  p_quotation_id uuid
)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_type is null or p_lead_metadata_id is null then
    return false;
  end if;

  -- context: lead
  if p_type in ('note_added', 'status_changed', 'won', 'lost', 'assigned', 'followup_scheduled', 'priority_changed', 'qualification_changed', 'temperature_changed') and p_opportunity_id is null and p_quotation_id is null then
    if not public.has_module_access_level('sales_leads', 'edit') then
      return false;
    end if;
    if p_type = 'note_added' then
      return app.has_min_role('editor'::public.user_role);
    end if;
    return app.is_admin();
  end if;

  -- context: opportunity
  if p_type in ('note_added', 'status_changed', 'assigned', 'company_linked', 'company_created') and p_opportunity_id is not null and p_quotation_id is null then
    if not public.has_module_access_level('sales_opportunities', 'edit') then
      return false;
    end if;
    if p_type = 'note_added' then
      if not app.has_min_role('editor'::public.user_role) then
        return false;
      end if;
    elsif not app.is_admin() then
      return false;
    end if;
    if p_type = 'company_created' and not public.has_module_access_level('companies', 'edit') then
      return false;
    end if;
    return exists (
      select 1
      from public.sales_opportunities o
      where o.id = p_opportunity_id
        and o.lead_metadata_id = p_lead_metadata_id
    );
  end if;

  -- context: quotation
  if p_type in ('quotation_created', 'quotation_sent', 'quotation_revised') and p_opportunity_id is not null and p_quotation_id is not null then
    if not public.has_module_access_level('sales_quotations', 'edit') then
      return false;
    end if;
    if not app.is_admin() then
      return false;
    end if;
    return exists (
      select 1
      from public.sales_quotations q
      join public.sales_opportunities o on o.id = q.opportunity_id
      where q.id = p_quotation_id
        and q.opportunity_id = p_opportunity_id
        and o.lead_metadata_id = p_lead_metadata_id
    );
  end if;

  -- context: task
  if p_type in ('task_created', 'task_completed', 'task_reopened', 'task_cancelled') then
    if not public.has_module_access_level('sales_tasks', 'edit') then
      return false;
    end if;
    if not app.has_min_role('editor'::public.user_role) then
      return false;
    end if;
    -- A task may reference a lead, an opportunity and/or a quotation; whichever is given must belong to the lead.
    if p_quotation_id is not null then
      return exists (
        select 1
        from public.sales_quotations q
        join public.sales_opportunities o on o.id = q.opportunity_id
        where q.id = p_quotation_id
          and (p_opportunity_id is null or q.opportunity_id = p_opportunity_id)
          and o.lead_metadata_id = p_lead_metadata_id
      );
    end if;
    if p_opportunity_id is not null then
      return exists (
        select 1
        from public.sales_opportunities o
        where o.id = p_opportunity_id
          and o.lead_metadata_id = p_lead_metadata_id
      );
    end if;
    return true;
  end if;

  -- context: training_handoff
  if p_type in ('training_handoff_created') and p_opportunity_id is not null then
    if not public.has_module_access_level('schedules', 'edit') then
      return false;
    end if;
    if not app.is_admin() then
      return false;
    end if;
    if p_quotation_id is not null then
      return exists (
        select 1
        from public.sales_quotations q
        join public.sales_opportunities o on o.id = q.opportunity_id
        where q.id = p_quotation_id
          and q.opportunity_id = p_opportunity_id
          and o.lead_metadata_id = p_lead_metadata_id
      );
    end if;
    return exists (
      select 1
      from public.sales_opportunities o
      where o.id = p_opportunity_id
        and o.lead_metadata_id = p_lead_metadata_id
    );
  end if;

  -- default deny: RPC-only types, unknown types and unsupported contexts.
  return false;
end;
$$;

alter function app.can_insert_sales_activity(text, uuid, uuid, uuid) owner to postgres;
-- The policy is evaluated as the calling role, so authenticated needs EXECUTE. Nobody else does: anon has no policy
-- that reaches it, and service_role and postgres bypass RLS. Revoke explicitly because this project carries default
-- privileges that could otherwise grant EXECUTE to new functions.
revoke all on function app.can_insert_sales_activity(text, uuid, uuid, uuid) from public, anon, service_role;
grant execute on function app.can_insert_sales_activity(text, uuid, uuid, uuid) to authenticated;

do $f1_rb_post$
begin
  if (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure('app.can_insert_sales_activity(text,uuid,uuid,uuid)'))
       is distinct from '5187f87ecd02505152ef4013da98500c' then
    raise exception 'f1_rollback_postcondition_failed: helper is not the pre-F1 body' using errcode = 'P0001';
  end if;
end;
$f1_rb_post$;
