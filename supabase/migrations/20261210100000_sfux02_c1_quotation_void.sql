-- SF-UX02 Phase C M-C1: void a SENT quotation (D-C-6, D-C-8, D-C-9; package v1 §C M-C1, addendum §383 C-5/C-8,
-- planning note 01). Approval: OWNER-CRM-GO-C-LOCAL-v2-20261209. LOCAL FILE ONLY until separate GO-Git/Staging/Prod.
-- Changes (one logical change: the sent -> cancelled quotation transition):
--  1. sales_quotations.cancelled_by (FK profiles, covering index).
--  2. app.guard_quotation_lifecycle: allows ('sent','cancelled'); cancelled_by joins the operational columns, may change
--     only in a transition into cancelled, and must be set by sent -> cancelled (C-5). accepted -> cancelled (the
--     reverse_won_opportunity path) does not require cancelled_by yet; M-C3b, which rewrites that path, makes it
--     mandatory there. The transition audit row now carries cancellation_reason and cancelled_by (C-8).
--  3. app.guard_sales_revenue_mutation: new transition marker 'void' admits ONLY sent -> cancelled, only inside a
--     SECURITY DEFINER function (current_user = postgres). 'reverse' stays exclusive to reverse_won_opportunity, and an
--     accepted quotation still refuses every status change except the 'reverse' path (I-1, R-02, N-15, N-16).
--  4. public.void_quotation(uuid, text): guard can_module('sales_quotations','edit'); reason btrim 10..500 chars;
--     row locked; sent -> cancelled with cancelled_at/reason/by; one sales_activity row. accepted -> use_void_and_revise,
--     cancelled -> already_cancelled (no second audit), anything else -> invalid_transition.
-- Guarded: the two trigger functions must hold the Staging baseline bodies (package §A1, note 01) or already the M-C1
-- bodies (re-run = no-op apart from CREATE OR REPLACE of identical bodies). Anything else = STOP, nothing changed.
-- Rollback: docs/security/crm-rbac/20261210100000_sfux02_c1_quotation_void.rollback.sql (column/index kept, forward-only).

set local lock_timeout = '15s';

do $c1_pre$
declare v_lc text; v_rv text;
begin
  if to_regprocedure('app.guard_quotation_lifecycle()') is null or to_regprocedure('app.guard_sales_revenue_mutation()') is null then
    raise exception 'c1_precondition_failed: guard functions absent - nothing changed' using errcode = 'P0001';
  end if;
  v_lc := md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure));
  v_rv := md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure));
  if v_lc not in ('c01b4557414f7e80c974b862e31805bd', '491ed0145c49b701152ccaddba9310e1') then
    raise exception 'c1_precondition_failed: unexpected guard_quotation_lifecycle body - nothing changed' using errcode = 'P0001';
  end if;
  if v_rv not in ('135756c621a3f329230643a353af9439', '2b8eb2d59473c549ee80a0d43ebbd2fc') then
    raise exception 'c1_precondition_failed: unexpected guard_sales_revenue_mutation body - nothing changed' using errcode = 'P0001';
  end if;
  -- Neighbouring sent-quotation RPCs (package §C M-C1): unchanged by M-C1, but void_quotation is designed against them.
  if md5(pg_get_functiondef(to_regprocedure('public.reject_quotation(uuid,text)'))) is distinct from '0bc4b8e949032c1d980bacb6a13b2459'
     or md5(pg_get_functiondef(to_regprocedure('public.mark_quotation_sent(uuid)'))) is distinct from 'ae245ef9a7fe8c2f9b2a7aeffefd19ad' then
    raise exception 'c1_precondition_failed: unexpected reject_quotation/mark_quotation_sent body - nothing changed' using errcode = 'P0001';
  end if;
  if to_regprocedure('public.void_quotation(uuid,text)') is not null then
    if md5(pg_get_functiondef(to_regprocedure('public.void_quotation(uuid,text)'))) <> '66fbf201c82088f51366fc7993e70571' then
      raise exception 'c1_precondition_failed: unexpected void_quotation present - nothing changed' using errcode = 'P0001';
    end if;
  end if;
end;
$c1_pre$;

alter table public.sales_quotations add column if not exists cancelled_by uuid references public.profiles(id);
create index if not exists idx_sales_quotations_cancelled_by on public.sales_quotations (cancelled_by) where cancelled_by is not null;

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

CREATE OR REPLACE FUNCTION public.void_quotation(p_quotation_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app'
 SET lock_timeout TO '15s'
AS $function$
declare
  v_reason text := btrim(coalesce(p_reason, ''));
  v_q record;
  v_lead_metadata_id uuid;
begin
  if not app.can_module('sales_quotations', 'edit') or auth.uid() is null then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if char_length(v_reason) < 10 or char_length(v_reason) > 500 then
    raise exception 'cancellation_reason_required' using errcode = 'P0001';
  end if;

  select q.id, q.status, q.opportunity_id into v_q from public.sales_quotations q where q.id = p_quotation_id for update;
  if not found then
    raise exception 'quotation_not_found' using errcode = 'P0001';
  end if;
  if v_q.status = 'accepted' then
    raise exception 'use_void_and_revise' using errcode = 'P0001';
  end if;
  if v_q.status = 'cancelled' then
    raise exception 'already_cancelled' using errcode = 'P0001';
  end if;
  if v_q.status <> 'sent' then
    raise exception 'invalid_transition: only a sent quotation can be voided (current status: %)', v_q.status using errcode = 'P0001';
  end if;

  perform set_config('app.sales_revenue_transition', 'void', true);
  update public.sales_quotations
     set status = 'cancelled', cancelled_at = now(), cancellation_reason = v_reason, cancelled_by = auth.uid(), updated_at = now()
   where id = p_quotation_id;
  perform set_config('app.sales_revenue_transition', '', true);

  select o.lead_metadata_id into v_lead_metadata_id from public.sales_opportunities o where o.id = v_q.opportunity_id;
  insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id)
  values (v_lead_metadata_id, v_q.opportunity_id, p_quotation_id, 'quotation_cancelled', 'Voided — ' || v_reason, auth.uid());
end;
$function$;

alter function public.void_quotation(uuid, text) owner to postgres;
revoke all on function public.void_quotation(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.void_quotation(uuid, text) to authenticated;

do $c1_post$
begin
  if md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> '491ed0145c49b701152ccaddba9310e1'
     or md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure)) <> '2b8eb2d59473c549ee80a0d43ebbd2fc'
     or md5(pg_get_functiondef('public.void_quotation(uuid,text)'::regprocedure)) <> '66fbf201c82088f51366fc7993e70571' then
    raise exception 'c1_postcondition_failed: function bodies not as designed - rolled back' using errcode = 'P0001';
  end if;
  if not has_function_privilege('authenticated', 'public.void_quotation(uuid,text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.void_quotation(uuid,text)', 'EXECUTE')
     or has_function_privilege('service_role', 'public.void_quotation(uuid,text)', 'EXECUTE')
     or (select proowner::regrole::text from pg_proc where oid = 'public.void_quotation(uuid,text)'::regprocedure) <> 'postgres'
     or not (select prosecdef from pg_proc where oid = 'public.void_quotation(uuid,text)'::regprocedure) then
    raise exception 'c1_postcondition_failed: void_quotation ownership/ACL not as designed - rolled back' using errcode = 'P0001';
  end if;
end;
$c1_post$;
