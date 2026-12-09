-- ROLLBACK for supabase/migrations/20261210130000_sfux02_c3b_void_and_revise.sql (SF-UX02 Phase C M-C3b).
-- Approval: OWNER-CRM-GO-C-LOCAL-v2-20261209. Restores the seven replaced functions to their exact pre-M-C3b bodies
-- (the wave 1 state; md5 asserted) and removes the two functions M-C3b introduced (the reverse_won_opportunity core and
-- void_and_revise_invoice), so the function set equals the pre-M-C3b state. The M-C3a columns and any rows written
-- through them are kept (forward-only, no DROP COLUMN): after rollback void_and_revise_invoice_id falls back under the
-- R8 lock of guard_quotation_lifecycle and replaces_invoice_id is no longer written by any function.
-- Guarded: every function must hold the M-C3b body or already the pre-M-C3b body (re-run = no-op). Anything else = STOP.
-- RB-1 (Website §392): after a real void & revise, the opportunity stays won with its accepted quotation cancelled until
-- the revision is accepted. The wave 1 functions can neither re-accept nor reverse such an opportunity
-- (accepted_quotation_not_found), so rolling back while one is waiting would strand it. The pre-block therefore counts
-- won opportunities that carry a void & revise marker and have no accepted quotation, and aborts with nothing changed
-- when the count is > 0, unless the Owner-approved override is set in the same transaction:
--   set local app.c3b_rollback_allow_stranded = 'owner_approved';
-- Recovery before a rollback: finish each waiting revision (send, accept) - see
-- crm-bugs/sf-ux02/phase-c/RB1_ROLLBACK_RECOVERY_RUNBOOK_20261209.md.
set local lock_timeout = '15s';

do $c3b_rbk_pre$
declare
  v_pairs text[][] := array[
    ['app.guard_sales_revenue_mutation()', '2b8eb2d59473c549ee80a0d43ebbd2fc', '8e44cd61066cb9c2c45ec4820b732657'],
    ['app.guard_quotation_lifecycle()', '491ed0145c49b701152ccaddba9310e1', '2b7131780dc950a5c918e51a7eb31466'],
    ['app.enforce_invoice_financial_immutability()', '0a6ea11584e4068021493a56412662e1', 'f253080193e9fb90a762d70271e8ddb9'],
    ['public.reverse_won_opportunity(uuid,text)', '1231e84c050b4b2cecbc1a896b734719', '6f4a55a5fdf5cd358d8a6ab39327c23c'],
    ['public.create_quotation_revision(uuid,uuid)', '9c6c204813aa2daf67a7221ce40ee88a', '0d2867cc77752187055746b34b7aafc4'],
    ['public.accept_quotation_unguarded(uuid)', '884eac7f2a31c698136be2b0a42f527d', 'a7ae9008d29216029884d64a4e491ef7'],
    ['public.create_invoice_from_quotation_unguarded(uuid)', 'c078c0e7499cd7a905b112e4b62aec01', 'b5ea704727d1531fcf94daad9c71c9ce']];
  v_md5 text;
  v_stranded int := 0;
  i int;
begin
  -- RB-1: no void & revise family may be waiting for its revision (unless the Owner-approved override is set).
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sales_quotations' and column_name = 'void_and_revise_invoice_id') then
    execute $q$
      select count(distinct m.opportunity_id)::int
      from public.sales_quotations m
      join public.sales_opportunities o on o.id = m.opportunity_id
      where m.void_and_revise_invoice_id is not null
        and o.stage = 'won'
        and not exists (select 1 from public.sales_quotations a where a.opportunity_id = m.opportunity_id and a.status = 'accepted')
    $q$ into v_stranded;
  end if;
  if v_stranded > 0 and coalesce(current_setting('app.c3b_rollback_allow_stranded', true), '') <> 'owner_approved' then
    raise exception 'c3b_rollback_precondition_failed: % won opportunities are waiting for their void & revise revision - nothing changed', v_stranded using errcode = 'P0001';
  end if;
  for i in 1 .. array_length(v_pairs, 1) loop
    v_md5 := md5(pg_get_functiondef(to_regprocedure(v_pairs[i][1])));
    if v_md5 is distinct from v_pairs[i][2] and v_md5 is distinct from v_pairs[i][3] then
      raise exception 'c3b_rollback_precondition_failed: unexpected % body - nothing changed', v_pairs[i][1] using errcode = 'P0001';
    end if;
  end loop;
  if to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)') is not null
     and md5(pg_get_functiondef(to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)'))) is distinct from 'ca0759705ebf6b76f2db65a09674d3ca' then
    raise exception 'c3b_rollback_precondition_failed: unexpected reverse_won_opportunity core - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.void_and_revise_invoice(uuid,text)') is not null
     and md5(pg_get_functiondef(to_regprocedure('public.void_and_revise_invoice(uuid,text)'))) is distinct from 'fba86c4459296b89c509fdb3d9e8c249' then
    raise exception 'c3b_rollback_precondition_failed: unexpected void_and_revise_invoice - nothing changed' using errcode = 'P0001';
  end if;
end;
$c3b_rbk_pre$;
CREATE OR REPLACE FUNCTION app.guard_sales_revenue_mutation()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_transition text := current_setting('app.sales_revenue_transition', true);
begin
  if tg_table_name = 'sales_quotations' and tg_op = 'INSERT' then
    if new.status = 'accepted' and (v_transition is distinct from 'accept' or current_user <> 'postgres') then
      raise exception 'quotation_acceptance_requires_governed_rpc' using errcode = 'P0001';
    end if;
    if new.status = 'cancelled' and (v_transition is distinct from 'reverse' or current_user <> 'postgres') then
      raise exception 'quotation_cancellation_requires_governed_rpc' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'sales_quotations' and tg_op = 'UPDATE' then
    if old.status = 'accepted' then
      if new.opportunity_id is distinct from old.opportunity_id
         or new.total is distinct from old.total
         or new.accepted_at is distinct from old.accepted_at then
        raise exception 'accepted_quotation_immutable' using errcode = 'P0001';
      end if;

      if new.status is distinct from old.status
         and not (new.status = 'cancelled' and v_transition = 'reverse' and current_user = 'postgres') then
        raise exception 'accepted_quotation_transition_requires_governed_rpc' using errcode = 'P0001';
      end if;
    elsif new.status = 'accepted' and (v_transition is distinct from 'accept' or current_user <> 'postgres') then
      raise exception 'quotation_acceptance_requires_governed_rpc' using errcode = 'P0001';
    -- M-C1: 'void' (void_quotation) admits only sent -> cancelled; 'reverse' keeps its existing reach.
    elsif new.status = 'cancelled'
          and not (current_user = 'postgres'
                   and (v_transition = 'reverse' or (v_transition = 'void' and old.status = 'sent'))) then
      raise exception 'quotation_cancellation_requires_governed_rpc' using errcode = 'P0001';
    end if;
  end if;

  if tg_table_name = 'sales_opportunities' and tg_op = 'INSERT' then
    if new.stage = 'won' and (v_transition is distinct from 'accept' or current_user <> 'postgres') then
      raise exception 'opportunity_won_requires_governed_rpc' using errcode = 'P0001';
    end if;
    if new.stage = 'cancelled' and (v_transition is distinct from 'reverse' or current_user <> 'postgres') then
      raise exception 'opportunity_cancellation_requires_governed_rpc' using errcode = 'P0001';
    end if;
  elsif tg_table_name = 'sales_opportunities' and tg_op = 'UPDATE' then
    if new.stage = 'won' and old.stage is distinct from 'won'
       and (v_transition is distinct from 'accept' or current_user <> 'postgres') then
      raise exception 'opportunity_won_requires_governed_rpc' using errcode = 'P0001';
    end if;

    if old.stage = 'won' and new.stage is distinct from old.stage
       and not (new.stage = 'cancelled' and v_transition = 'reverse' and current_user = 'postgres') then
      raise exception 'won_opportunity_transition_requires_governed_rpc' using errcode = 'P0001';
    end if;

    if old.stage = 'won' and new.won_at is distinct from old.won_at then
      raise exception 'won_at_is_immutable' using errcode = 'P0001';
    end if;

    if new.stage = 'cancelled' and (v_transition is distinct from 'reverse' or current_user <> 'postgres') then
      raise exception 'opportunity_cancellation_requires_governed_rpc' using errcode = 'P0001';
    end if;
    if old.stage = 'cancelled' and new.stage is distinct from old.stage then
      raise exception 'cancelled_opportunity_is_terminal' using errcode = 'P0001';
    end if;
  end if;

  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.guard_quotation_lifecycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  -- D89-3: the exact operational columns that may change after draft. Everything else is locked (R8), including
  -- columns added later. M-C1 adds cancelled_by (written only by a transition into cancelled, R4).
  c_operational constant text[] := array['status', 'sent_at', 'accepted_at', 'rejected_at', 'superseded_at',
    'cancelled_at', 'rejection_reason', 'cancellation_reason', 'cancelled_by', 'is_test', 'updated_at'];
  v_transition boolean;
  v_actor uuid;
begin
  -- R1 (D89-3): clients never write quotations directly; the governed RPCs are the only write path.
  if current_user <> 'postgres' then
    raise exception 'quotation_direct_write_forbidden' using errcode = '42501';
  end if;

  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' then
      raise exception 'quotation_must_start_as_draft' using errcode = 'P0001';
    end if;
    -- R2: a new quotation carries no lifecycle history.
    if num_nonnulls(new.sent_at, new.accepted_at, new.rejected_at, new.superseded_at, new.cancelled_at,
                    new.rejection_reason, new.cancellation_reason, new.cancelled_by) > 0 then
      raise exception 'quotation_lifecycle_field_forbidden' using errcode = 'P0001';
    end if;
    return new;
  end if;

  -- R7 (D89-1): identity never changes, not even on a draft.
  if new.id is distinct from old.id
     or new.opportunity_id is distinct from old.opportunity_id
     or new.quotation_no is distinct from old.quotation_no
     or new.revision_no is distinct from old.revision_no
     or new.parent_quotation_id is distinct from old.parent_quotation_id
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'quotation_identity_immutable' using errcode = 'P0001';
  end if;

  -- R3 (D-W2-12 A): only the transitions the governed workflows perform. No reopening, nothing back to draft, and no
  -- sent to expired (no workflow writes expired). M-C1: sent -> cancelled (void_quotation).
  v_transition := new.status is distinct from old.status;
  if v_transition and (old.status, new.status) not in (
       ('draft', 'sent'), ('sent', 'accepted'), ('sent', 'rejected'), ('sent', 'superseded'), ('sent', 'cancelled'),
       ('rejected', 'superseded'), ('expired', 'superseded'), ('accepted', 'cancelled')) then
    raise exception 'quotation_status_transition_forbidden' using errcode = 'P0001';
  end if;

  -- R4: each lifecycle field changes only in its own transition, and that transition must set it.
  if (new.sent_at is distinct from old.sent_at and not (old.status = 'draft' and new.status = 'sent'))
     or (new.accepted_at is distinct from old.accepted_at and not (v_transition and new.status = 'accepted'))
     or ((new.rejected_at is distinct from old.rejected_at or new.rejection_reason is distinct from old.rejection_reason)
         and not (v_transition and new.status = 'rejected'))
     or (new.superseded_at is distinct from old.superseded_at and not (v_transition and new.status = 'superseded'))
     or ((new.cancelled_at is distinct from old.cancelled_at or new.cancellation_reason is distinct from old.cancellation_reason
          or new.cancelled_by is distinct from old.cancelled_by)
         and not (v_transition and new.status = 'cancelled')) then
    raise exception 'quotation_lifecycle_field_forbidden' using errcode = 'P0001';
  end if;
  if v_transition and (
       (new.status = 'sent' and (new.sent_at is null or new.sent_at is not distinct from old.sent_at))
    or (new.status = 'accepted' and (new.accepted_at is null or new.accepted_at is not distinct from old.accepted_at))
    or (new.status = 'rejected' and (new.rejected_at is null or new.rejected_at is not distinct from old.rejected_at
                                     or coalesce(btrim(new.rejection_reason), '') = ''))
    or (new.status = 'superseded' and (new.superseded_at is null or new.superseded_at is not distinct from old.superseded_at))
    or (new.status = 'cancelled' and (new.cancelled_at is null or new.cancelled_at is not distinct from old.cancelled_at
                                      or coalesce(btrim(new.cancellation_reason), '') = ''))
    or (old.status = 'sent' and new.status = 'cancelled' and new.cancelled_by is null)) then
    raise exception 'quotation_lifecycle_field_forbidden' using errcode = 'P0001';
  end if;

  -- R5: a timestamp that changes is written now, inside this transaction: not before it started, not in the future.
  if (new.sent_at is distinct from old.sent_at and new.sent_at not between now() and clock_timestamp())
     or (new.accepted_at is distinct from old.accepted_at and new.accepted_at not between now() and clock_timestamp())
     or (new.rejected_at is distinct from old.rejected_at and new.rejected_at not between now() and clock_timestamp())
     or (new.superseded_at is distinct from old.superseded_at and new.superseded_at not between now() and clock_timestamp())
     or (new.cancelled_at is distinct from old.cancelled_at and new.cancelled_at not between now() and clock_timestamp())
     or (new.updated_at is distinct from old.updated_at
         and (new.updated_at is null or new.updated_at not between now() and clock_timestamp()
              or (old.status <> 'draft' and not v_transition))) then
    raise exception 'quotation_timestamp_invalid' using errcode = 'P0001';
  end if;

  -- R6: is_test only follows its opportunity (W2-M3 propagation, which audits it).
  if new.is_test is distinct from old.is_test
     and new.is_test is distinct from (select o.is_test from public.sales_opportunities o where o.id = new.opportunity_id) then
    raise exception 'quotation_is_test_not_propagated' using errcode = 'P0001';
  end if;

  -- R8 (D-W2-11 A, D89-1 A, D89-2 A+): after draft, every column outside the operational list is locked.
  if old.status <> 'draft' and (to_jsonb(new) - c_operational) is distinct from (to_jsonb(old) - c_operational) then
    raise exception 'quotation_header_immutable_after_draft' using errcode = 'P0001';
  end if;

  if v_transition and new.status = 'accepted' then
    -- R10 (B5 for every path, D-W2-12b): the W2-M2 expiry rule, Malaysia date; a NULL valid_until never expires.
    if new.valid_until is not null and new.valid_until < (now() at time zone 'Asia/Kuala_Lumpur')::date then
      raise exception 'quotation_expired' using errcode = 'P0001';
    end if;
  end if;
  -- R9: into sent (items lock from here on, A5) or accepted (the figure invoiced), by any path including maintenance SQL
  -- that uses the governed acceptance marker: the items must add up to the header subtotal at that moment (A-1, LC-2).
  if v_transition and new.status in ('sent', 'accepted') then
    perform app.quotation_assert_items_consistent(new.id, new.subtotal);
  end if;

  -- R11: every status transition is audited in this transaction by an identified actor. log_event_as_service refuses a
  -- NULL actor (audit_actor_required), and any audit failure aborts the transition. A transition into cancelled also
  -- records the reason and the cancelling user (C-8).
  if v_transition then
    v_actor := auth.uid();
    perform public.log_event_as_service(
      v_actor, (select p.email from public.profiles p where p.id = v_actor), 'update'::public.audit_action,
      'sales_quotations', new.id::text, 'quotation status ' || old.status || ' -> ' || new.status,
      jsonb_build_object('quotation_id', new.id, 'quotation_no', new.quotation_no, 'revision_no', new.revision_no,
        'status_from', old.status, 'status_to', new.status, 'subtotal', new.subtotal, 'total', new.total,
        'db_role', current_user, 'source', 'trg_guard_quotation_lifecycle')
      || case when new.status = 'cancelled'
           then jsonb_build_object('cancellation_reason', new.cancellation_reason, 'cancelled_by', new.cancelled_by)
           else '{}'::jsonb end);
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION app.enforce_invoice_financial_immutability()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_trusted boolean := coalesce(current_setting('app.invoice_trusted_write', true), '') = 'on';
begin
  if new.quotation_id is distinct from old.quotation_id
     or new.opportunity_id is distinct from old.opportunity_id
     or new.company_id is distinct from old.company_id
     or new.quotation_number_snapshot is distinct from old.quotation_number_snapshot
     or new.customer_company_name is distinct from old.customer_company_name
     or new.customer_contact_name is distinct from old.customer_contact_name
     or new.customer_registration_no is distinct from old.customer_registration_no
     or new.customer_email is distinct from old.customer_email
     or new.customer_phone is distinct from old.customer_phone
     or new.training_service_address_snapshot is distinct from old.training_service_address_snapshot
     or new.currency is distinct from old.currency
     or new.subtotal is distinct from old.subtotal
     or new.discount_amount is distinct from old.discount_amount
     or new.taxable_amount is distinct from old.taxable_amount
     or new.tax_rate is distinct from old.tax_rate
     or new.tax_amount is distinct from old.tax_amount
     or new.grand_total is distinct from old.grand_total
     or new.sst_applicable is distinct from old.sst_applicable
     or new.tax_label_snapshot is distinct from old.tax_label_snapshot
     or new.tax_basis_snapshot is distinct from old.tax_basis_snapshot
     or new.sst_registration_number_snapshot is distinct from old.sst_registration_number_snapshot
     or new.sst_effective_date_snapshot is distinct from old.sst_effective_date_snapshot
  then
    raise exception 'invoice_financial_fields_immutable' using errcode = 'P0001';
  end if;

  if old.status <> 'draft' and (
       new.billing_name is distinct from old.billing_name
    or new.billing_company is distinct from old.billing_company
    or new.billing_registration_no is distinct from old.billing_registration_no
    or new.billing_address is distinct from old.billing_address
    or new.billing_email is distinct from old.billing_email
    or new.billing_phone is distinct from old.billing_phone
    or new.invoice_date is distinct from old.invoice_date
    or new.due_date is distinct from old.due_date
    or new.notes is distinct from old.notes
    or new.payment_terms is distinct from old.payment_terms
  ) then
    raise exception 'invoice_presentation_fields_immutable_after_issue' using errcode = 'P0001';
  end if;

  if not v_trusted and (
       new.status is distinct from old.status
    or new.amount_paid is distinct from old.amount_paid
    or new.balance_due is distinct from old.balance_due
    or new.issued_at is distinct from old.issued_at
    or new.paid_at is distinct from old.paid_at
    or new.cancelled_at is distinct from old.cancelled_at
  ) then
    raise exception 'invoice_system_fields_require_controlled_path' using errcode = 'P0001';
  end if;

  -- SF-UX02 M-C2 (C-3, C-5, N-08): cancellation_reason and cancelled_by are written only by the transition into
  -- cancelled, through the trusted path, and that transition must carry a 10..500 character reason and the cancelling
  -- user. This is a rule on the transition, not a table CHECK: rows cancelled before M-C2 keep no reason and stay
  -- writable by the trusted recompute/receipt paths (R-20).
  if (new.cancellation_reason is distinct from old.cancellation_reason or new.cancelled_by is distinct from old.cancelled_by)
     and not (v_trusted and old.status <> 'cancelled' and new.status = 'cancelled') then
    raise exception 'invoice_cancellation_fields_immutable' using errcode = 'P0001';
  end if;
  if old.status <> 'cancelled' and new.status = 'cancelled'
     and (char_length(btrim(coalesce(new.cancellation_reason, ''))) not between 10 and 500 or new.cancelled_by is null) then
    raise exception 'cancellation_reason_required' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.reverse_won_opportunity(p_opportunity_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
AS $function$
declare
  v_lead_metadata_id uuid;
  v_stage text;
  v_quotation_id uuid;
  v_invoice_status text;
  v_now timestamptz := now();
begin
  if not app.is_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_reason is null or length(trim(p_reason)) = 0 then
    raise exception 'reason_required' using errcode = 'P0001';
  end if;

  select lead_metadata_id, stage into v_lead_metadata_id, v_stage
  from public.sales_opportunities
  where id = p_opportunity_id
  for update;
  if v_lead_metadata_id is null then
    raise exception 'opportunity_not_found' using errcode = 'P0001';
  end if;
  if v_stage is distinct from 'won' then
    raise exception 'invalid_transition: only a won opportunity can be reversed (current stage: %)', v_stage using errcode = 'P0001';
  end if;

  -- Resolve and lock the canonical accepted quotation before checking any
  -- downstream rows. The unique index makes this a single-row invariant;
  -- the lock also keeps the relationship stable for the rest of the RPC.
  select id into v_quotation_id
  from public.sales_quotations
  where opportunity_id = p_opportunity_id and status = 'accepted'
  order by accepted_at desc nulls last, revision_no desc, id desc
  limit 1
  for update;
  if v_quotation_id is null then
    raise exception 'accepted_quotation_not_found' using errcode = 'P0001';
  end if;

  -- This scope does not cancel accounting or operational records. Once a
  -- downstream dependency exists, the commercial reversal must be handled by
  -- a later governed workflow instead of silently orphaning it.
  if exists (
    select 1
    from public.invoice_payments ip
    join public.invoices i on i.id = ip.invoice_id
    where i.opportunity_id = p_opportunity_id
      and ip.status in ('pending', 'successful')
  ) then
    raise exception 'payment_dependency_exists' using errcode = 'P0001',
      detail = 'A payment record exists for this opportunity; reversal requires a governed financial workflow.';
  end if;

  select status into v_invoice_status
  from public.invoices
  where opportunity_id = p_opportunity_id
    and status <> 'cancelled'
  order by created_at asc
  limit 1;
  if v_invoice_status is not null then
    raise exception 'invoice_dependency_exists' using errcode = 'P0001',
      detail = 'Cancel or reconcile the invoice through a governed financial workflow before reversing the opportunity.';
  end if;

  if exists (
    select 1
    from public.course_schedules cs
    where (cs.source_opportunity_id = p_opportunity_id
      or cs.source_quotation_id = v_quotation_id)
      and cs.deleted_at is null
      and cs.status <> 'cancelled'
  ) then
    raise exception 'training_handoff_dependency_exists' using errcode = 'P0001',
      detail = 'A training handoff exists for this opportunity; reverse the operational workflow first.';
  end if;

  if exists (
    select 1
    from public.schedule_participants sp
    join public.course_schedules cs on cs.id = sp.schedule_id
    where (cs.source_opportunity_id = p_opportunity_id
      or cs.source_quotation_id = v_quotation_id)
      and cs.deleted_at is null
      and sp.deleted_at is null
      and sp.registration_status <> 'cancelled'
  ) then
    raise exception 'registration_dependency_exists' using errcode = 'P0001',
      detail = 'An active training registration exists for this opportunity; reversal requires an operational workflow.';
  end if;

  perform set_config('app.sales_revenue_transition', 'reverse', true);
  update public.sales_quotations
  set status = 'cancelled', cancelled_at = v_now, cancellation_reason = trim(p_reason), updated_at = v_now
  where id = v_quotation_id;
  update public.sales_opportunities
  set stage = 'cancelled', cancelled_at = v_now, cancellation_reason = trim(p_reason), updated_at = v_now
  where id = p_opportunity_id;

  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id) values
    (v_lead_metadata_id, p_opportunity_id, v_quotation_id, 'quotation_cancelled', 'Accepted quotation cancelled: ' || trim(p_reason), auth.uid()),
    (v_lead_metadata_id, p_opportunity_id, null, 'opportunity_reversed', 'Won opportunity reversed: ' || trim(p_reason), auth.uid());
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_quotation_revision(p_source_quotation_id uuid, p_request_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
 SET lock_timeout TO '15s'
AS $function$
declare
  v_actor uuid;
  v_fingerprint text;
  v_replay uuid;
  v_opportunity uuid;
  v_quotation_no text;
  v_lead uuid;
  v_locked_opportunity uuid;
  v_status text;
  v_next integer;
  v_id uuid;
  v_new_no text;
  v_validity_days integer;
begin
  if not app.can_module('sales_quotations', 'edit') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_actor := auth.uid();
  if v_actor is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'unsupported_isolation_level' using errcode = 'P0001';
  end if;
  if p_source_quotation_id is null or p_request_id is null then
    raise exception 'invalid_input:request' using errcode = 'P0001';
  end if;

  v_fingerprint := app.quotation_request_fingerprint('revise', p_source_quotation_id, '{}'::jsonb, '[]'::jsonb);
  v_replay := app.quotation_reserve_request(v_actor, p_request_id, 'revise', v_fingerprint);
  if v_replay is not null then
    return v_replay;
  end if;

  select q.opportunity_id, q.quotation_no into v_opportunity, v_quotation_no
  from public.sales_quotations q where q.id = p_source_quotation_id;
  if v_opportunity is null then
    raise exception 'quotation_not_found' using errcode = 'P0001';
  end if;

  select o.lead_metadata_id into v_lead from public.sales_opportunities o where o.id = v_opportunity for update;
  if not found then
    raise exception 'opportunity_not_found' using errcode = 'P0001';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(v_quotation_no, 0));
  perform 1 from public.sales_quotations q where q.quotation_no = v_quotation_no order by q.id for update;

  -- Every row of the family hangs off the opportunity locked above. This is what makes "opportunity first" a total
  -- order for replace/send/accept/revise; a family spread over several opportunities would break it, so refuse.
  if exists (select 1 from public.sales_quotations q where q.quotation_no = v_quotation_no and q.opportunity_id is distinct from v_opportunity) then
    raise exception 'quotation_family_opportunity_mismatch' using errcode = 'P0001';
  end if;

  select q.opportunity_id, q.status into v_locked_opportunity, v_status
  from public.sales_quotations q where q.id = p_source_quotation_id;
  if v_locked_opportunity is distinct from v_opportunity or not found then
    raise exception 'quotation_opportunity_changed' using errcode = 'P0001';
  end if;
  if v_status not in ('sent', 'rejected', 'expired') then
    raise exception 'invalid_transition: only a sent, rejected or expired quotation can be revised (current status: %)', v_status using errcode = 'P0001';
  end if;

  select coalesce(max(q.revision_no), 0) + 1 into v_next from public.sales_quotations q where q.quotation_no = v_quotation_no;

  perform 1 from public.sales_quotation_items i where i.quotation_id = p_source_quotation_id order by i.sort_order, i.id for update;

  -- SF-UX02 B2-M3 (D-B2-9): validity of the active Document Settings version; 30 days when none exists.
  select s.quotation_validity_days into v_validity_days
  from public.document_settings_versions s order by s.version_no desc limit 1;
  v_validity_days := coalesce(v_validity_days, 30);

  insert into public.sales_quotations (
    opportunity_id, quotation_no, revision_no, parent_quotation_id, valid_until, currency, subtotal, discount,
    sst_applicable, sst_rate, sst_amount, tax_label_snapshot, tax_basis_snapshot, sst_registration_number_snapshot,
    sst_effective_date_snapshot, tax, total, terms, notes, customer_company_name, customer_contact_name,
    customer_registration_no, customer_email, customer_phone, billing_address, training_service_address, training_details, created_by
  )
  select s.opportunity_id, s.quotation_no, v_next, s.id, ((now() at time zone 'Asia/Kuala_Lumpur')::date + v_validity_days), s.currency, s.subtotal, s.discount,
         s.sst_applicable, s.sst_rate, s.sst_amount, s.tax_label_snapshot, s.tax_basis_snapshot,
         s.sst_registration_number_snapshot, s.sst_effective_date_snapshot, s.tax, s.total, s.terms, s.notes,
         s.customer_company_name, s.customer_contact_name, s.customer_registration_no, s.customer_email,
         s.customer_phone, s.billing_address, s.training_service_address, s.training_details, v_actor
  from public.sales_quotations s
  where s.id = p_source_quotation_id
  returning id, quotation_no into v_id, v_new_no;

  insert into public.sales_quotation_items (
    quotation_id, description, quantity, unit, unit_price, discount, sort_order,
    course_id, course_name_snapshot, hrdf_claim, package_includes_snapshot
  )
  select v_id, i.description, i.quantity, i.unit, i.unit_price, i.discount, i.sort_order,
         i.course_id, i.course_name_snapshot, i.hrdf_claim, i.package_includes_snapshot
  from public.sales_quotation_items i
  where i.quotation_id = p_source_quotation_id
  order by i.sort_order, i.id;

  -- Last: only now, with the revision and its items in place, is the source superseded.
  update public.sales_quotations
  set status = 'superseded', superseded_at = clock_timestamp(), updated_at = clock_timestamp()
  where id = p_source_quotation_id and status = v_status;
  if not found then
    raise exception 'invalid_transition: the quotation changed while it was being revised' using errcode = 'P0001';
  end if;

  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id)
  values (v_lead, v_opportunity, v_id, 'quotation_revised', v_new_no || ' revised', v_actor);

  update public.sales_quotation_requests set quotation_id = v_id
  where created_by = v_actor and request_id = p_request_id;

  -- A2: audited in the same transaction; an audit failure aborts the whole call.
  perform public.log_event_as_service(
    v_actor, (select p.email from public.profiles p where p.id = v_actor), 'create'::public.audit_action,
    'sales_quotations', v_id::text, v_new_no || ' revision ' || v_next || ' created',
    jsonb_build_object('quotation_id', v_id, 'source_quotation_id', p_source_quotation_id, 'quotation_no', v_new_no,
      'revision_no', v_next, 'source_status', v_status,
      'item_count', (select count(*) from public.sales_quotation_items i where i.quotation_id = v_id)));

  return v_id;
end;
$function$;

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

CREATE OR REPLACE FUNCTION public.create_invoice_from_quotation_unguarded(p_quotation_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'app'
AS $function$
declare
  v_quotation record;
  v_opportunity record;
  v_company record;
  v_invoice_id uuid;
  v_taxable numeric(12,2);
  v_actor uuid := auth.uid();
  v_actor_email text;
  v_due_days integer;
  v_payment_terms text;
begin
  if not app.can_module('invoices', 'edit') then
    raise exception 'not_authorized' using errcode = 'P0001';
  end if;
  select email into v_actor_email from public.profiles where id = v_actor;
  select * into v_quotation from public.sales_quotations where id = p_quotation_id for update;
  if v_quotation.id is null then raise exception 'quotation_not_found' using errcode = 'P0001'; end if;
  if v_quotation.status <> 'accepted' then raise exception 'quotation_not_accepted' using errcode = 'P0001'; end if;
  if exists (select 1 from public.invoices where quotation_id = p_quotation_id) then
    raise exception 'invoice_already_exists' using errcode = 'P0001';
  end if;
  select * into v_opportunity from public.sales_opportunities where id = v_quotation.opportunity_id;
  if v_opportunity.id is null then raise exception 'opportunity_not_found' using errcode = 'P0001'; end if;
  select * into v_company from public.companies where id = v_opportunity.company_id;
  v_taxable := round(v_quotation.subtotal - v_quotation.discount, 2);
  if round(v_taxable + v_quotation.tax, 2) <> round(v_quotation.total, 2) then
    raise exception 'quotation_totals_inconsistent' using errcode = 'P0001';
  end if;
  -- SF-UX02 B2-M3 (D-B2-3): the active Document Settings version; with none, the B1 literal and 7 days.
  select s.invoice_due_days, s.invoice_default_payment_terms into v_due_days, v_payment_terms
  from public.document_settings_versions s order by s.version_no desc limit 1;
  v_due_days := coalesce(v_due_days, 7);
  v_payment_terms := coalesce(v_payment_terms, 'Payment must be made within 7 days from the invoice date or before the commencement of the training, whichever is earlier. Kindly state the Invoice Number as the payment reference. Registration will only be confirmed upon receipt of full payment. Thank you for choosing Teras Universal Sdn. Bhd.');
  insert into public.invoices (
    quotation_id, quotation_number_snapshot, opportunity_id, company_id,
    customer_company_name, customer_contact_name, customer_registration_no,
    customer_email, customer_phone, training_service_address_snapshot,
    billing_name, billing_company, billing_registration_no, billing_address, billing_email, billing_phone,
    currency, subtotal, discount_amount, taxable_amount, tax_rate, tax_amount, grand_total,
    sst_applicable, tax_label_snapshot, tax_basis_snapshot,
    sst_registration_number_snapshot, sst_effective_date_snapshot,
    balance_due, notes, payment_terms, created_by, due_date
  ) values (
    p_quotation_id, v_quotation.quotation_no, v_quotation.opportunity_id, v_opportunity.company_id,
    coalesce(v_quotation.customer_company_name, v_opportunity.company_name, v_company.company_name),
    coalesce(v_quotation.customer_contact_name, v_opportunity.contact_person),
    coalesce(v_quotation.customer_registration_no, v_company.registration_no),
    coalesce(v_quotation.customer_email, v_opportunity.contact_email),
    coalesce(v_quotation.customer_phone, v_opportunity.contact_phone), v_quotation.training_service_address,
    coalesce(v_quotation.customer_contact_name, v_opportunity.contact_person, v_quotation.customer_company_name, v_opportunity.company_name, 'N/A'),
    coalesce(v_quotation.customer_company_name, v_opportunity.company_name, v_company.company_name),
    coalesce(v_quotation.customer_registration_no, v_company.registration_no),
    coalesce(v_quotation.billing_address, v_company.billing_address, v_company.address),
    coalesce(v_quotation.customer_email, v_opportunity.contact_email),
    coalesce(v_quotation.customer_phone, v_opportunity.contact_phone),
     v_quotation.currency, v_quotation.subtotal, v_quotation.discount, v_taxable,
     v_quotation.sst_rate, v_quotation.tax, v_quotation.total,
     v_quotation.sst_applicable,
     v_quotation.tax_label_snapshot, v_quotation.tax_basis_snapshot,
    v_quotation.sst_registration_number_snapshot, v_quotation.sst_effective_date_snapshot,
    v_quotation.total, v_quotation.notes, v_payment_terms, v_actor,
    ((now() at time zone 'Asia/Kuala_Lumpur')::date + v_due_days)
  ) returning id into v_invoice_id;
  insert into public.invoice_items (
    invoice_id, description, quantity, unit, unit_price, discount, sort_order,
    source_quotation_item_id, course_id_snapshot, course_name_snapshot, hrdf_claim, package_includes_snapshot
  ) select v_invoice_id, description, quantity, unit, unit_price, discount, sort_order,
    id, course_id, course_name_snapshot, hrdf_claim, package_includes_snapshot
    from public.sales_quotation_items where quotation_id = p_quotation_id order by sort_order;
  perform public.log_event_as_service(v_actor, v_actor_email, 'create'::audit_action, 'invoices', v_invoice_id::text,
    format('Invoice created from quotation %s', v_quotation.quotation_no),
    jsonb_build_object('invoice_id', v_invoice_id, 'quotation_id', p_quotation_id, 'snapshot_source', 'accepted_quotation'));
  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id)
    values (v_opportunity.lead_metadata_id, v_quotation.opportunity_id, p_quotation_id,
      'invoice_created', format('Draft invoice created from %s', v_quotation.quotation_no), v_actor);
  return v_invoice_id;
end;
$function$;

drop function if exists public.void_and_revise_invoice(uuid, text);
drop function if exists public.reverse_won_opportunity(uuid, text, text, uuid);

do $c3b_rbk_post$
declare
  v_pairs text[][] := array[
    ['app.guard_sales_revenue_mutation()', '2b8eb2d59473c549ee80a0d43ebbd2fc'],
    ['app.guard_quotation_lifecycle()', '491ed0145c49b701152ccaddba9310e1'],
    ['app.enforce_invoice_financial_immutability()', '0a6ea11584e4068021493a56412662e1'],
    ['public.reverse_won_opportunity(uuid,text)', '1231e84c050b4b2cecbc1a896b734719'],
    ['public.create_quotation_revision(uuid,uuid)', '9c6c204813aa2daf67a7221ce40ee88a'],
    ['public.accept_quotation_unguarded(uuid)', '884eac7f2a31c698136be2b0a42f527d'],
    ['public.create_invoice_from_quotation_unguarded(uuid)', 'c078c0e7499cd7a905b112e4b62aec01']];
  v_wrap oid := to_regprocedure('public.reverse_won_opportunity(uuid,text)');
  i int;
begin
  for i in 1 .. array_length(v_pairs, 1) loop
    if md5(pg_get_functiondef(to_regprocedure(v_pairs[i][1]))) is distinct from v_pairs[i][2] then
      raise exception 'c3b_rollback_postcondition_failed: % not restored - rolled back', v_pairs[i][1] using errcode = 'P0001';
    end if;
  end loop;
  if to_regprocedure('public.reverse_won_opportunity(uuid,text,text,uuid)') is not null
     or to_regprocedure('public.void_and_revise_invoice(uuid,text)') is not null
     or has_function_privilege('authenticated', v_wrap, 'EXECUTE') or has_function_privilege('anon', v_wrap, 'EXECUTE') then
    raise exception 'c3b_rollback_postcondition_failed: function set or ACL not restored - rolled back' using errcode = 'P0001';
  end if;
end;
$c3b_rbk_post$;