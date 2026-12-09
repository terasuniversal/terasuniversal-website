-- Rollback of 20261208120000_sfux02_b2_m3_settings_driven_defaults (SF-UX02 B2-M3).
-- Restores the two LIVE definitions verbatim (generated from the M3 file by reverting exactly its two changes; body md5
-- re-checked below: 1d834d57... and f478524d..., the values M3's precondition required). Run as ONE transaction as
-- postgres, BEFORE the B2-M2 and B2-M1 rollbacks. The application rollback is independent: the B1 app never reads the
-- settings. CREATE OR REPLACE keeps owner, SECURITY DEFINER, proconfig and ACL.
set local lock_timeout = '5s';

do $b2m3_rb$
begin
  if md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_invoice_from_quotation_unguarded(uuid)')), chr(13), '')) is distinct from '43d90e02cc2b65c329c6c758eabe3964'
     or md5(replace((select prosrc from pg_proc where oid = to_regprocedure('public.create_quotation_revision(uuid,uuid)')), chr(13), '')) is distinct from 'a8a814fb56ec0fbb9cd712a7fb0efb1c' then
    raise exception 'b2_m3_rollback_refused: the B2-M3 definitions are not in place - nothing changed' using errcode = 'P0001';
  end if;
end;
$b2m3_rb$;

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
  insert into public.invoices (
    quotation_id, quotation_number_snapshot, opportunity_id, company_id,
    customer_company_name, customer_contact_name, customer_registration_no,
    customer_email, customer_phone, training_service_address_snapshot,
    billing_name, billing_company, billing_registration_no, billing_address, billing_email, billing_phone,
    currency, subtotal, discount_amount, taxable_amount, tax_rate, tax_amount, grand_total,
    sst_applicable, tax_label_snapshot, tax_basis_snapshot,
    sst_registration_number_snapshot, sst_effective_date_snapshot,
    balance_due, notes, payment_terms, created_by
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
    v_quotation.total, v_quotation.notes, 'Payment must be made within 7 days from the invoice date or before the commencement of the training, whichever is earlier. Kindly state the Invoice Number as the payment reference. Registration will only be confirmed upon receipt of full payment. Thank you for choosing Teras Universal Sdn. Bhd.', v_actor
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

  insert into public.sales_quotations (
    opportunity_id, quotation_no, revision_no, parent_quotation_id, valid_until, currency, subtotal, discount,
    sst_applicable, sst_rate, sst_amount, tax_label_snapshot, tax_basis_snapshot, sst_registration_number_snapshot,
    sst_effective_date_snapshot, tax, total, terms, notes, customer_company_name, customer_contact_name,
    customer_registration_no, customer_email, customer_phone, billing_address, training_service_address, training_details, created_by
  )
  select s.opportunity_id, s.quotation_no, v_next, s.id, ((now() at time zone 'Asia/Kuala_Lumpur')::date + 30), s.currency, s.subtotal, s.discount,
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

do $b2m3_rb_post$
begin
  if md5(replace((select prosrc from pg_proc where oid = 'public.create_invoice_from_quotation_unguarded(uuid)'::regprocedure), chr(13), '')) <> '1d834d57131655aff545a4b8eda15229'
     or md5(replace((select prosrc from pg_proc where oid = 'public.create_quotation_revision(uuid,uuid)'::regprocedure), chr(13), '')) <> 'f478524d364bc82211eb288de1ead7e3'
     or md5(pg_get_functiondef('public.create_invoice_from_quotation_unguarded(uuid)'::regprocedure)) <> 'fb0ed37847107eeff8210db8bc7e4115'
     or md5(pg_get_functiondef('public.create_quotation_revision(uuid,uuid)'::regprocedure)) <> '3504ea9a90f0fd2f95e728b73cf712b0' then
    raise exception 'b2_m3_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$b2m3_rb_post$;
