-- Rollback of SF-UX02 Phase C M-C1: restore the Staging-baseline bodies of app.guard_quotation_lifecycle
-- (c01b4557414f7e80c974b862e31805bd) and app.guard_sales_revenue_mutation (135756c621a3f329230643a353af9439), and remove
-- public.void_quotation(uuid, text). sales_quotations.cancelled_by and its index are KEPT (forward-only; no DROP COLUMN).
-- A quotation already voided keeps status cancelled; under the restored guards its row stays locked as before.
-- Guarded: both guard bodies must be the M-C1 bodies or already the baseline (re-run = no-op). Anything else = STOP.

set local lock_timeout = '15s';

do $c1_rb_pre$
begin
  if md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) not in ('491ed0145c49b701152ccaddba9310e1', 'c01b4557414f7e80c974b862e31805bd')
     or md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure)) not in ('2b8eb2d59473c549ee80a0d43ebbd2fc', '135756c621a3f329230643a353af9439') then
    raise exception 'c1_rollback_precondition_failed: unexpected guard bodies - nothing changed' using errcode = 'P0001';
  end if;
end;
$c1_rb_pre$;

drop function if exists public.void_quotation(uuid, text);
CREATE OR REPLACE FUNCTION app.guard_quotation_lifecycle()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  -- D89-3: the exact operational columns that may change after draft. Everything else is locked (R8), including
  -- columns added later.
  c_operational constant text[] := array['status', 'sent_at', 'accepted_at', 'rejected_at', 'superseded_at',
    'cancelled_at', 'rejection_reason', 'cancellation_reason', 'is_test', 'updated_at'];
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
                    new.rejection_reason, new.cancellation_reason) > 0 then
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
  -- sent to expired (no workflow writes expired).
  v_transition := new.status is distinct from old.status;
  if v_transition and (old.status, new.status) not in (
       ('draft', 'sent'), ('sent', 'accepted'), ('sent', 'rejected'), ('sent', 'superseded'),
       ('rejected', 'superseded'), ('expired', 'superseded'), ('accepted', 'cancelled')) then
    raise exception 'quotation_status_transition_forbidden' using errcode = 'P0001';
  end if;

  -- R4: each lifecycle field changes only in its own transition, and that transition must set it.
  if (new.sent_at is distinct from old.sent_at and not (old.status = 'draft' and new.status = 'sent'))
     or (new.accepted_at is distinct from old.accepted_at and not (v_transition and new.status = 'accepted'))
     or ((new.rejected_at is distinct from old.rejected_at or new.rejection_reason is distinct from old.rejection_reason)
         and not (v_transition and new.status = 'rejected'))
     or (new.superseded_at is distinct from old.superseded_at and not (v_transition and new.status = 'superseded'))
     or ((new.cancelled_at is distinct from old.cancelled_at or new.cancellation_reason is distinct from old.cancellation_reason)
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
                                      or coalesce(btrim(new.cancellation_reason), '') = ''))) then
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
  -- NULL actor (audit_actor_required), and any audit failure aborts the transition.
  if v_transition then
    v_actor := auth.uid();
    perform public.log_event_as_service(
      v_actor, (select p.email from public.profiles p where p.id = v_actor), 'update'::public.audit_action,
      'sales_quotations', new.id::text, 'quotation status ' || old.status || ' -> ' || new.status,
      jsonb_build_object('quotation_id', new.id, 'quotation_no', new.quotation_no, 'revision_no', new.revision_no,
        'status_from', old.status, 'status_to', new.status, 'subtotal', new.subtotal, 'total', new.total,
        'db_role', current_user, 'source', 'trg_guard_quotation_lifecycle'));
  end if;
  return new;
end;
$function$
;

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
    elsif new.status = 'cancelled' and (v_transition is distinct from 'reverse' or current_user <> 'postgres') then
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
$function$
;

do $c1_rb_post$
begin
  if md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> 'c01b4557414f7e80c974b862e31805bd'
     or md5(pg_get_functiondef('app.guard_sales_revenue_mutation()'::regprocedure)) <> '135756c621a3f329230643a353af9439'
     or to_regprocedure('public.void_quotation(uuid,text)') is not null then
    raise exception 'c1_rollback_postcondition_failed: baseline not restored - rolled back' using errcode = 'P0001';
  end if;
end;
$c1_rb_post$;