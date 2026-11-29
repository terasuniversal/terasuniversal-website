-- Sales Timeline F1: timeline (sales_activity) INSERT rights follow the M-04 entity mutation rights.
-- Bug (Production, 29 Nov): M-04 (20261201120000) let Editors with Custom module access + Edit update leads,
-- opportunities and quotations (app.can_module), but app.can_insert_sales_activity (20261119180000) still required
-- app.is_admin() for the entry that records each change. The change was saved and its timeline entry was refused
-- (42501), so staff saw "Saved, but the timeline entry could not be recorded".
-- After (one function body; the sales_activity policies, grants, owner and signature are unchanged):
--  * lead context (status_changed, won, lost, assigned, followup_scheduled, priority_changed, qualification_changed,
--    temperature_changed): app.can_module('sales_leads','edit'), the right of sales_lead_metadata_update.
--  * opportunity context (status_changed, assigned, company_linked): app.can_module('sales_opportunities','edit'), the
--    right the app guards and sales_opportunities_update give the Opportunities module.
--  * quotation context (quotation_created, quotation_sent, quotation_revised): app.can_module('sales_quotations','edit'),
--    the right of sales_quotations_insert / sales_quotations_update.
--  * Each newly reachable entry must describe the record's actual state, so the wider right cannot be used to write a
--    misleading entry without the change itself: won/lost need the lead in that status, status_changed a lead that is
--    neither won nor lost, followup_scheduled a set follow-up, qualification_changed a qualification last changed by
--    the caller, an opportunity status_changed an open stage, company_linked a linked company, quotation_sent a sent
--    quotation, quotation_created / quotation_revised a draft quotation.
-- Unchanged: note_added (Editor + module Edit), company_created (Admin + Companies Edit, like companies_admin_insert),
-- training_handoff_created (Admin + Schedules Edit, like course_schedules_insert), task_* entries, context membership
-- (an opportunity or quotation must belong to the lead), actor_id = auth.uid() in the policy, and default deny, so the
-- RPC-only financial and outcome entries (opportunity_won/lost/reversed, quotation_accepted/rejected/cancelled,
-- invoice_*, payment_recorded, receipt_issued, registration_completed, lead_created, opportunity_created, proposal_sent,
-- contact_details_updated) stay impossible to write directly.
-- app.can_module already requires an active profile and Admin, or Editor+ with Custom module access, plus the grant.
-- Requires 20261201110000 (app.can_module) and 20261201120000 (M-04). Approval: OWNER-CRM-SALES-TIMELINE-20261129.

do $f1_requires$
begin
  if to_regprocedure('app.can_module(text,text)') is null then
    raise exception 'f1_precondition_failed: app.can_module missing - apply DB B (M-02) first; nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('app.can_insert_sales_activity(text,uuid,uuid,uuid)') is null
     or (select md5(p.prosrc) from pg_proc p where p.oid = to_regprocedure('app.can_insert_sales_activity(text,uuid,uuid,uuid)'))
        is distinct from '5187f87ecd02505152ef4013da98500c' then
    raise exception 'f1_precondition_failed: app.can_insert_sales_activity body is not the reviewed pre-state - nothing changed' using errcode = 'P0001';
  end if;
  if not exists (select 1 from pg_policies p
                 where p.schemaname = 'public' and p.tablename = 'sales_activity' and p.policyname = 'sales_activity_insert'
                   and p.cmd = 'INSERT' and p.permissive = 'PERMISSIVE' and array_to_string(p.roles, ',') = 'authenticated'
                   and p.with_check = $q$((actor_id = ( SELECT auth.uid() AS uid)) AND app.can_insert_sales_activity(type, lead_metadata_id, opportunity_id, quotation_id))$q$) then
    raise exception 'f1_precondition_failed: policy sales_activity.sales_activity_insert is not the reviewed pre-state - nothing changed' using errcode = 'P0001';
  end if;
  -- M-04 is what this aligns with: refuse to widen timeline rights where the entity rights were not widened.
  if not exists (select 1 from pg_policies p
                 where p.schemaname = 'public' and p.tablename = 'sales_lead_metadata' and p.policyname = 'sales_lead_metadata_update'
                   and p.qual = $q$( SELECT app.can_module('sales_leads'::text, 'edit'::text) AS can_module)$q$) then
    raise exception 'f1_precondition_failed: M-04 sales_lead_metadata_update is not applied - nothing changed' using errcode = 'P0001';
  end if;
end;
$f1_requires$;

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
as $function$
begin
  if p_type is null or p_lead_metadata_id is null then
    return false;
  end if;

  -- context: lead
  if p_type in ('note_added', 'status_changed', 'won', 'lost', 'assigned', 'followup_scheduled', 'priority_changed', 'qualification_changed', 'temperature_changed') and p_opportunity_id is null and p_quotation_id is null then
    if p_type = 'note_added' then
      if not public.has_module_access_level('sales_leads', 'edit') then
        return false;
      end if;
      return app.has_min_role('editor'::public.user_role);
    end if;
    -- F1: the right that updates the lead (sales_lead_metadata_update, M-04) records the change.
    if not app.can_module('sales_leads', 'edit') then
      return false;
    end if;
    return exists (
      select 1
      from public.sales_lead_metadata m
      where m.id = p_lead_metadata_id
        and case p_type
              when 'won' then m.status = 'won'
              when 'lost' then m.status = 'lost'
              when 'status_changed' then m.status not in ('won', 'lost')
              when 'followup_scheduled' then m.follow_up_at is not null
              when 'qualification_changed' then m.qualification_changed_by is not distinct from auth.uid()
              else true
            end
    );
  end if;

  -- context: opportunity
  if p_type in ('note_added', 'status_changed', 'assigned', 'company_linked', 'company_created') and p_opportunity_id is not null and p_quotation_id is null then
    if p_type = 'note_added' then
      if not public.has_module_access_level('sales_opportunities', 'edit') then
        return false;
      end if;
      if not app.has_min_role('editor'::public.user_role) then
        return false;
      end if;
    elsif p_type = 'company_created' then
      -- Unchanged: creating a company stays Admin + Companies Edit (companies_admin_insert).
      if not public.has_module_access_level('sales_opportunities', 'edit') then
        return false;
      end if;
      if not app.is_admin() then
        return false;
      end if;
      if not public.has_module_access_level('companies', 'edit') then
        return false;
      end if;
    elsif not app.can_module('sales_opportunities', 'edit') then
      -- F1: status_changed, assigned and company_linked follow the Opportunities edit right (M-04).
      return false;
    end if;
    return exists (
      select 1
      from public.sales_opportunities o
      where o.id = p_opportunity_id
        and o.lead_metadata_id = p_lead_metadata_id
        and case p_type
              when 'status_changed' then o.stage not in ('won', 'lost', 'cancelled')
              when 'company_linked' then o.company_id is not null
              else true
            end
    );
  end if;

  -- context: quotation
  if p_type in ('quotation_created', 'quotation_sent', 'quotation_revised') and p_opportunity_id is not null and p_quotation_id is not null then
    -- F1: the right that creates and updates quotations (sales_quotations_insert / _update, M-04).
    if not app.can_module('sales_quotations', 'edit') then
      return false;
    end if;
    return exists (
      select 1
      from public.sales_quotations q
      join public.sales_opportunities o on o.id = q.opportunity_id
      where q.id = p_quotation_id
        and q.opportunity_id = p_opportunity_id
        and o.lead_metadata_id = p_lead_metadata_id
        and case p_type
              when 'quotation_sent' then q.status = 'sent'
              else q.status = 'draft'
            end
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
$function$;

alter function app.can_insert_sales_activity(text, uuid, uuid, uuid) owner to postgres;
revoke all on function app.can_insert_sales_activity(text, uuid, uuid, uuid) from public, anon, service_role;
grant execute on function app.can_insert_sales_activity(text, uuid, uuid, uuid) to authenticated;

do $f1_post$
declare v_src text;
begin
  select p.prosrc into v_src from pg_proc p where p.oid = to_regprocedure('app.can_insert_sales_activity(text,uuid,uuid,uuid)');
  if v_src is null
     or position($q$app.can_module('sales_leads', 'edit')$q$ in v_src) = 0
     or position($q$app.can_module('sales_opportunities', 'edit')$q$ in v_src) = 0
     or position($q$app.can_module('sales_quotations', 'edit')$q$ in v_src) = 0
     or position($q$m.qualification_changed_by is not distinct from auth.uid()$q$ in v_src) = 0
     or position('-- default deny' in v_src) = 0 then
    raise exception 'f1_postcondition_failed: app.can_insert_sales_activity is not the intended body' using errcode = 'P0001';
  end if;
  if not (select p.prosecdef and p.proconfig = array['search_path=""'] and pg_get_userbyid(p.proowner) = 'postgres'
          from pg_proc p where p.oid = to_regprocedure('app.can_insert_sales_activity(text,uuid,uuid,uuid)')) then
    raise exception 'f1_postcondition_failed: security definer / search_path / owner changed' using errcode = 'P0001';
  end if;
  if has_function_privilege('anon', 'app.can_insert_sales_activity(text,uuid,uuid,uuid)', 'execute')
     or has_function_privilege('service_role', 'app.can_insert_sales_activity(text,uuid,uuid,uuid)', 'execute')
     or not has_function_privilege('authenticated', 'app.can_insert_sales_activity(text,uuid,uuid,uuid)', 'execute') then
    raise exception 'f1_postcondition_failed: EXECUTE grants are not anon=none, service_role=none, authenticated=yes' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = 'sales_activity') <> 2
     or not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = 'sales_activity' and p.policyname = 'sales_activity_insert'
                      and p.with_check = $q$((actor_id = ( SELECT auth.uid() AS uid)) AND app.can_insert_sales_activity(type, lead_metadata_id, opportunity_id, quotation_id))$q$) then
    raise exception 'f1_postcondition_failed: sales_activity policies changed' using errcode = 'P0001';
  end if;
end;
$f1_post$;
