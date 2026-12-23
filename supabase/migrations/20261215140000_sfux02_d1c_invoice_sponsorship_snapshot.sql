-- SF-UX02 D1 M-D1c: invoices.sponsorship_snapshot and a re-pin of app.snapshot_invoice_issue()
-- (Production pin 4b35a452) that freezes sponsorship references at Issue.
-- Approval: OWNER GO D1-G2 LOCAL (as-received 5cd8cbd4) - LOCAL FILE ONLY until a separate GO-Staging / GO-Prod.
-- Design: D1 v1.1 sections 2.3, 2.4, 12.1 (C537-3 relink control) + v1.2.1 a5cbb886. Pins: D1-G1 baseline 75522259.
-- What changes in the trigger function (everything else is byte-for-byte the B2 m2 logic):
--   INSERT: sponsorship_snapshot forced NULL (like payment_block_snapshot).
--   draft -> issued/partially_paid/paid:
--     C537-3: if the invoice's quotation has a parent quotation, every non-cancelled commitment still linked to the
--       parent must also be linked to this quotation, else 'sponsorship_relink_required' (Issue fails, no effect).
--     Snapshot {"v":1,"commitments":[...]} of active AND closed (not cancelled) commitments linked to the invoice's
--       quotation, ordered (type, reference_no, id); none -> {"v":0}.
--   Any other UPDATE: sponsorship_snapshot joins the invoice_issue_snapshot_immutable clause.
--   v_version is now a record with an explicit column list (G2-0 C-3), not %rowtype + select *.
-- Not changed (pins checked below): issue_invoice(+_unguarded), create_invoice_from_quotation(+_unguarded),
--   void_and_revise_invoice, create_quotation_revision. The trigger trg_zz_invoice_issue_snapshot is not touched.
-- OWNER DECISION D1-G2 HOLD-1 option (b') (as-received 00ddb08f): Release 1 has no sponsored payment terms. No Document
--   Settings table, writer or reader is changed; the payment terms field is a later change under its own Production
--   reader and GO.
-- Lock order: issue_invoice holds the invoice row (UPDATE) while this trigger reads the links; link/unlink take the
--   invoice row FOR UPDATE first, so a link either commits before Issue reads it or sees the issued status (D1-T30).
--   The trigger then holds the linked commitments FOR SHARE, so update/close/cancel cannot change one between the
--   frozen check and the snapshot (D1-T12; found by the G2-2 concurrency design).
-- Rollback: docs/security/crm-rbac/20261215140000_sfux02_d1c_invoice_sponsorship_snapshot.rollback.sql.

set local lock_timeout = '5s';

do $d1c_pre$
declare v_bad text;
begin
  if coalesce(md5(pg_get_functiondef(to_regprocedure('app.snapshot_invoice_issue()'))), 'absent')
     not in ('4b35a4526786ac994382432a59364aea', 'ea0c99070bfcb8e2b850262e174d2489') then
    raise exception 'd1c_precondition_failed: app.snapshot_invoice_issue is not the reviewed state' using errcode = 'P0001';
  end if;
  select string_agg(s.sig, ', ') into v_bad
  from (values
    ('public.issue_invoice(uuid)', '738139964b03e48f6f7adbd39e853c68'),
    ('public.issue_invoice_unguarded(uuid)', 'f8d6981168bb4c73da71e9c2329f0dea'),
    ('public.create_invoice_from_quotation(uuid)', 'b13fa61fb26beab04c8c78588ec17ca2'),
    ('public.create_invoice_from_quotation_unguarded(uuid)', 'b5ea704727d1531fcf94daad9c71c9ce'),
    ('public.void_and_revise_invoice(uuid,text)', 'fba86c4459296b89c509fdb3d9e8c249'),
    ('public.create_quotation_revision(uuid,uuid)', '0d2867cc77752187055746b34b7aafc4')) as s(sig, md5)
  where to_regprocedure(s.sig) is null or md5(pg_get_functiondef(to_regprocedure(s.sig))) <> s.md5;
  if v_bad is not null then
    raise exception 'd1c_precondition_failed: issue-path functions not at the Production pin: %', v_bad using errcode = 'P0001';
  end if;
  if to_regclass('public.sponsorship_commitments') is null or to_regclass('public.sponsorship_commitment_quotations') is null then
    raise exception 'd1c_precondition_failed: M-D1b not applied' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t where t.tgrelid = 'public.invoices'::regclass and not t.tgisinternal
        and t.tgname = 'trg_zz_invoice_issue_snapshot' and t.tgfoid = 'app.snapshot_invoice_issue()'::regprocedure) <> 1 then
    raise exception 'd1c_precondition_failed: trg_zz_invoice_issue_snapshot' using errcode = 'P0001';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public'
        and ((table_name = 'invoices' and (column_name, data_type, is_nullable) in
               (('quotation_id', 'uuid', 'NO'), ('status', 'text', 'NO'), ('payment_block_snapshot', 'jsonb', 'YES'),
                ('document_settings_version_id', 'uuid', 'YES'), ('issued_by', 'uuid', 'YES'), ('issued_by_name_snapshot', 'text', 'YES')))
          or (table_name = 'sales_quotations' and (column_name, data_type, is_nullable) in (('parent_quotation_id', 'uuid', 'YES')))
          or (table_name = 'document_settings_versions' and (column_name, data_type) in
               (('id', 'uuid'), ('version_no', 'integer'), ('owner_attested', 'boolean'), ('bank_accounts', 'jsonb'))))) <> 11 then
    raise exception 'd1c_precondition_failed: required columns' using errcode = 'P0001';
  end if;
  -- An existing column must already be the reviewed type (re-run safety).
  if exists (select 1 from information_schema.columns where table_schema = 'public'
             and table_name = 'invoices' and column_name = 'sponsorship_snapshot' and data_type <> 'jsonb') then
    raise exception 'd1c_precondition_failed: column exists with an unexpected type' using errcode = 'P0001';
  end if;
end
$d1c_pre$;

alter table public.invoices add column if not exists sponsorship_snapshot jsonb;

do $d1c_chk$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.invoices'::regclass and conname = 'invoices_sponsorship_snapshot_shape') then
    alter table public.invoices add constraint invoices_sponsorship_snapshot_shape
      check (sponsorship_snapshot is null
             or (jsonb_typeof(sponsorship_snapshot) = 'object' and (sponsorship_snapshot ->> 'v') in ('0', '1')));
  end if;
end
$d1c_chk$;

create or replace function app.snapshot_invoice_issue()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_uid uuid;
  v_version record;
  v_accounts jsonb := '[]'::jsonb;
  v_parent uuid;
  v_commitments jsonb := '[]'::jsonb;
begin
  if tg_op = 'INSERT' then
    if new.status is distinct from 'draft' then
      raise exception 'invoice_must_start_as_draft' using errcode = 'P0001';
    end if;
    new.document_settings_version_id := null;
    new.payment_block_snapshot := null;
    new.issued_by := null;
    new.issued_by_name_snapshot := null;
    new.sponsorship_snapshot := null;
    return new;
  end if;

  if old.status = 'draft' and new.status in ('issued', 'partially_paid', 'paid') then
    v_uid := auth.uid();
    new.issued_by := v_uid;
    new.issued_by_name_snapshot := null;
    if v_uid is not null then
      new.issued_by_name_snapshot := (select nullif(btrim(p.full_name), '') from public.profiles p where p.id = v_uid);
    end if;
    select s.id, s.version_no, s.owner_attested, s.bank_accounts
      into v_version
      from public.document_settings_versions s order by s.version_no desc limit 1;
    new.document_settings_version_id := v_version.id;
    if v_version.id is not null and v_version.owner_attested then
      select coalesce(jsonb_agg(jsonb_build_object(
               'bank_code', a.acct ->> 'bank_code',
               'bank_label', a.acct ->> 'bank_label',
               'account_holder', a.acct ->> 'account_holder',
               'account_number', a.acct ->> 'account_number',
               'qr', case when a.acct ->> 'qr_asset_key' = 'maybank_duitnow_v1' and (a.acct ->> 'qr_account_attested')::boolean
                          then jsonb_build_object(
                                 'key', 'maybank_duitnow_v1',
                                 'path', '/documents/payment/teras-universal-duitnow-qr-code.png',
                                 'sha256', '5c569f0e74f81d9df7babc93bb52c24242cb4f216e6182686dfdfc028cb54ac2')
                          else null end) order by a.ord), '[]'::jsonb)
        into v_accounts
      from jsonb_array_elements(v_version.bank_accounts) with ordinality as a(acct, ord)
      where (a.acct ->> 'show_on_payable')::boolean;
    end if;
    if jsonb_array_length(v_accounts) > 0 then
      new.payment_block_snapshot := jsonb_build_object('v', 1, 'version_no', v_version.version_no, 'accounts', v_accounts);
    else
      new.payment_block_snapshot := '{"v": 0}'::jsonb;
    end if;

    select q.parent_quotation_id into v_parent from public.sales_quotations q where q.id = new.quotation_id;
    -- D1-T12: hold every commitment linked to this quotation or its parent FOR SHARE (lock order invoice -> commitment,
    -- as in link and grant), so a concurrent update/close/cancel either commits before the snapshot reads it or waits
    -- and then sees the issued invoice (update -> commitment_frozen).
    perform 1 from public.sponsorship_commitments c
     where c.id in (select l.commitment_id from public.sponsorship_commitment_quotations l
                     where l.quotation_id = new.quotation_id or l.quotation_id = v_parent)
     order by c.id
     for share;

    -- D1 C537-3: a revision may not be issued while its parent still carries a link it does not.
    if v_parent is not null and exists (
         select 1 from public.sponsorship_commitment_quotations lp
         join public.sponsorship_commitments c on c.id = lp.commitment_id
         where lp.quotation_id = v_parent and c.status <> 'cancelled'
           and not exists (select 1 from public.sponsorship_commitment_quotations ln
                           where ln.quotation_id = new.quotation_id and ln.commitment_id = lp.commitment_id)) then
      raise exception 'sponsorship_relink_required' using errcode = 'P0001';
    end if;

    -- D1 snapshot (N539-1): active and closed commitments, deterministic order.
    select coalesce(jsonb_agg(jsonb_build_object(
             'type', c.commitment_type,
             'po_kind', c.po_kind,
             'sponsor_kind', c.sponsor_kind,
             'sponsor_name', c.sponsor_name,
             'sponsor_registration_no', c.sponsor_registration_no,
             'reference_no', c.reference_no,
             'issued_date', c.issued_date,
             'valid_until', c.valid_until,
             'expected_amount', l.expected_amount) order by c.commitment_type, c.reference_no, c.id), '[]'::jsonb)
      into v_commitments
      from public.sponsorship_commitment_quotations l
      join public.sponsorship_commitments c on c.id = l.commitment_id
     where l.quotation_id = new.quotation_id and c.status in ('active', 'closed');
    if jsonb_array_length(v_commitments) > 0 then
      new.sponsorship_snapshot := jsonb_build_object('v', 1, 'commitments', v_commitments);
    else
      new.sponsorship_snapshot := '{"v": 0}'::jsonb;
    end if;
    return new;
  end if;

  if new.document_settings_version_id is distinct from old.document_settings_version_id
     or new.payment_block_snapshot is distinct from old.payment_block_snapshot
     or new.issued_by is distinct from old.issued_by
     or new.issued_by_name_snapshot is distinct from old.issued_by_name_snapshot
     or new.sponsorship_snapshot is distinct from old.sponsorship_snapshot then
    raise exception 'invoice_issue_snapshot_immutable' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;

do $d1c_post$
begin
  if md5(pg_get_functiondef('app.snapshot_invoice_issue()'::regprocedure)) <> 'ea0c99070bfcb8e2b850262e174d2489' then
    raise exception 'd1c_postcondition_failed: snapshot_invoice_issue is not the reviewed post-state' using errcode = 'P0001';
  end if;
  if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig = array['search_path=""']
          from pg_proc p where p.oid = 'app.snapshot_invoice_issue()'::regprocedure) then
    raise exception 'd1c_postcondition_failed: definer/owner/search_path' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_trigger t where t.tgrelid = 'public.invoices'::regclass and not t.tgisinternal
        and t.tgname = 'trg_zz_invoice_issue_snapshot' and t.tgfoid = 'app.snapshot_invoice_issue()'::regprocedure) <> 1 then
    raise exception 'd1c_postcondition_failed: trigger' using errcode = 'P0001';
  end if;
  if (select count(*) from information_schema.columns where table_schema = 'public'
        and table_name = 'invoices' and column_name = 'sponsorship_snapshot' and data_type = 'jsonb' and is_nullable = 'YES') <> 1 then
    raise exception 'd1c_postcondition_failed: columns' using errcode = 'P0001';
  end if;
  if (select count(*) from pg_constraint where conrelid = 'public.invoices'::regclass
        and conname = 'invoices_sponsorship_snapshot_shape') <> 1 then
    raise exception 'd1c_postcondition_failed: constraints' using errcode = 'P0001';
  end if;
end
$d1c_post$;
