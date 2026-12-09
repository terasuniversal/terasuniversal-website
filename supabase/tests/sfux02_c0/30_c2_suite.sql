-- SF-UX02 Phase C M-C2 suite (invoice void: mandatory reason + cancelling user). Local Docker fixture only, synthetic data.
-- Runs after 10_c0_suite.sql and 20_c1_suite.sql in the same rolled-back transaction (reuses personas and c0t helpers).
-- RED (M-C2 absent): the reason/actor cases fail; the existing refusals already pass. GREEN (M-C2): all pass.
-- Concurrency (K-01..K-03) needs separate sessions and lives in run_c2.sh. Output: 'CHECK PASS|FAIL <label> (detail)'.
\set ON_ERROR_STOP on

-- Two extra personas: an invoices=admin holder and an Editor on the role default (no per-module access control).
insert into c0t.persona values
 ('IA', 'cccccccc-0000-4000-8000-000000000007', 'editor', '{"invoices":"admin","sales_quotations":"view"}', 'Finance with invoices admin'),
 ('ED', 'cccccccc-0000-4000-8000-000000000008', 'editor', '{}', 'Editor Role Default (access control off)');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@c0.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'C0 ' || code) from c0t.persona where code in ('IA', 'ED');
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = true, access_control_enabled = (x.code <> 'ED')
from c0t.persona x where x.uid = p.id and x.code in ('IA', 'ED');
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from c0t.persona x, jsonb_each(x.modules) m where x.code in ('IA', 'ED');

-- An invoice (draft or issued, RM100) from an accepted quotation, created as SA through the real RPCs.
create function c0t.c2_invoice(p_issue boolean) returns uuid language plpgsql as $$
declare v_q uuid; v_inv uuid;
begin
  v_q := c0t.c1_quote('accepted');  -- leaves the claims cleared
  perform c0t.claims('SA');
  v_inv := public.create_invoice_from_quotation(v_q);
  if p_issue then perform public.issue_invoice(v_inv); end if;
  perform c0t.unclaim();
  return v_inv;
end $$;
create function c0t.c2_pay(p_inv uuid, p_amount numeric) returns void language plpgsql as $$
begin
  perform c0t.claims('SA');
  perform public.record_manual_payment(p_inv, 'bank_transfer', null, p_amount, current_date, 'C2-' || left(p_inv::text, 8), null, gen_random_uuid());
  perform c0t.unclaim();
end $$;
create function c0t.c2_row(p_inv uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('status', i.status, 'paid', i.amount_paid, 'at', i.cancelled_at is not null,
    'reason', to_jsonb(i) ->> 'cancellation_reason', 'by', to_jsonb(i) ->> 'cancelled_by') from public.invoices i where i.id = p_inv
$$;
create function c0t.c2_cancel(p_inv uuid, p_reason text) returns text language sql as $$
  select format('select public.cancel_invoice(%L, %L)', p_inv, p_reason)
$$;
-- Runs p_sql as postgres (the trusted-path owner) and returns 'ok' or 'err:<sqlstate>:<message prefix>'; always undone.
create function c0t.pg(p_sql text) returns text language plpgsql as $$
begin
  begin
    execute p_sql;
    raise exception 'c0_undo';
  exception when others then
    if sqlerrm = 'c0_undo' then return 'ok'; end if;
    return 'err:' || sqlstate || ':' || left(sqlerrm, 60);
  end;
end $$;

do $c2$
declare
  r text; inv uuid; j jsonb; n_act int; n_aud int; v_aud jsonb; v_note text;
  c_reason text := 'Issued to the wrong customer';
  u_fb text := 'cccccccc-0000-4000-8000-000000000002'; u_ia text := 'cccccccc-0000-4000-8000-000000000007';
begin
  -- R-04: draft by invoices=edit; issued needs invoices=admin (W2 R1-6 kept); reason and actor recorded.
  inv := c0t.c2_invoice(false);
  r := c0t.run('FB', c0t.c2_cancel(inv, c_reason)); j := c0t.c2_row(inv);
  perform c0t.check('R-04a invoices=edit voids a draft invoice; reason + actor stored', r = 'rows:1' and j ->> 'status' = 'cancelled'
    and (j ->> 'at')::boolean and j ->> 'reason' = c_reason and j ->> 'by' = u_fb, r || ' ' || (j - 'by')::text);
  inv := c0t.c2_invoice(true);
  r := c0t.try('FB', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('R-04b / N-04 invoices=edit voids an issued invoice -> cancel_issued_requires_admin', r like 'err:P0001:cancel_issued_requires_admin%', r);
  r := c0t.try('FB', c0t.c2_cancel(inv, null));
  perform c0t.check('R-04c precedence kept: invoices=edit + no reason on issued -> cancel_issued_requires_admin', r like 'err:P0001:cancel_issued_requires_admin%', r);
  r := c0t.run('IA', c0t.c2_cancel(inv, c_reason)); j := c0t.c2_row(inv);
  perform c0t.check('R-04d invoices=admin voids an issued unpaid invoice; reason + actor stored', r = 'rows:1' and j ->> 'status' = 'cancelled'
    and j ->> 'reason' = c_reason and j ->> 'by' = u_ia, r || ' ' || (j - 'by')::text);
  select count(*) into n_act from public.sales_activity where type = 'invoice_cancelled' and note like '%' || c_reason
    and opportunity_id = (select opportunity_id from public.invoices where id = inv);
  select count(*), (array_agg(metadata))[1] into n_aud, v_aud from public.audit_logs where entity_type = 'invoices' and entity_id = inv::text and summary like '%cancelled%';
  perform c0t.check('R-13 audit + activity carry the reason and the actor', n_act = 1 and n_aud = 1 and v_aud ->> 'reason' = c_reason
    and v_aud ->> 'cancelled_by' = u_ia, format('act=%s aud=%s', n_act, n_aud));
  -- N-10: second void -> already_cancelled, nothing duplicated
  r := c0t.try('IA', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('N-10 void twice -> already_cancelled, one audit row', r like 'err:P0001:already_cancelled%'
    and (select count(*) from public.audit_logs where entity_type = 'invoices' and entity_id = inv::text and summary like '%cancelled%') = 1, r);

  -- Reason rules: btrim 10..500, checked last (after every existing refusal)
  inv := c0t.c2_invoice(true);
  r := c0t.try('IA', c0t.c2_cancel(inv, null));
  perform c0t.check('R-04e no reason -> cancellation_reason_required', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('IA', c0t.c2_cancel(inv, 'too short'));
  perform c0t.check('R-04f 9-char reason -> cancellation_reason_required', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('IA', c0t.c2_cancel(inv, '    short      '));
  perform c0t.check('R-04g whitespace-padded short reason -> cancellation_reason_required', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('IA', c0t.c2_cancel(inv, repeat('x', 501)));
  perform c0t.check('R-04h 501-char reason -> cancellation_reason_required', r like 'err:P0001:cancellation_reason_required%', r);
  perform c0t.check('R-04i refused attempts left the invoice issued', c0t.c2_row(inv) ->> 'status' = 'issued');
  r := c0t.try('IA', c0t.c2_cancel(inv, repeat('y', 500)));
  perform c0t.check('R-04j 500-char reason accepted', r = 'rows:1', r);
  r := c0t.run('IA', c0t.c2_cancel(inv, '   Ten chars!   ')); j := c0t.c2_row(inv);
  perform c0t.check('R-04k 10 chars after trim accepted, stored trimmed', r = 'rows:1' and j ->> 'reason' = 'Ten chars!', r || ' ' || coalesce(j ->> 'reason', '-'));

  -- R-05: invoices with a successful payment are never voided (C4 covers the replacement path)
  inv := c0t.c2_invoice(true); perform c0t.c2_pay(inv, 40);
  r := c0t.try('IA', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('R-05a partially_paid -> cannot_cancel_invoice_with_payments', r like 'err:P0001:cannot_cancel_invoice_with_payments%'
    and c0t.c2_row(inv) ->> 'status' = 'partially_paid', r);
  r := c0t.try('IA', c0t.c2_cancel(inv, null));
  perform c0t.check('R-05b precedence kept: partially_paid + no reason -> cannot_cancel_invoice_with_payments', r like 'err:P0001:cannot_cancel_invoice_with_payments%', r);
  inv := c0t.c2_invoice(true); perform c0t.c2_pay(inv, 100);
  r := c0t.try('SA', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('R-05c paid (Super Admin) -> cannot_cancel_invoice_with_payments', r like 'err:P0001:cannot_cancel_invoice_with_payments%'
    and c0t.c2_row(inv) ->> 'status' = 'paid', r);

  -- R-06: a pending ToyyibPay attempt blocks the void
  inv := c0t.c2_invoice(true);
  insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by)
  values (gen_random_uuid(), inv, 'toyyibpay', 100, 'MYR', 'pending', 'C2BILL1', 'https://dev.toyyibpay.com/C2BILL1', 'cccccccc-0000-4000-8000-000000000001');
  r := c0t.try('IA', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('R-06 pending ToyyibPay attempt -> active_toyyibpay_attempt', r like 'err:P0001:active_toyyibpay_attempt%'
    and c0t.c2_row(inv) ->> 'status' = 'issued', r);

  -- N-03: no invoices edit -> refused (app guard mirrors this; see test:sfux02-c2)
  inv := c0t.c2_invoice(false);
  r := c0t.try('VO', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('N-03a View-only (invoices view) -> not_authorized', r like 'err:P0001:not_authorized%', r);
  r := c0t.try('SS', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('N-03b Sales Custom without invoices -> not_authorized', r like 'err:P0001:not_authorized%', r);
  r := c0t.try('ED', c0t.c2_cancel(inv, c_reason));
  perform c0t.check('N-03c Editor Role Default -> not_authorized', r like 'err:P0001:not_authorized%', r);
  perform c0t.check('N-03d refused attempts left the draft untouched', c0t.c2_row(inv) ->> 'status' = 'draft' and c0t.c2_row(inv) ->> 'reason' is null);

  -- N-08 / R-11: no direct write of the cancellation fields or the status by authenticated. The trusted-write GUC is
  -- transaction-local and the earlier cancel_invoice calls left it 'on' in this single suite transaction; a real API
  -- request is its own transaction, so clear it to test the real condition.
  perform set_config('app.invoice_trusted_write', '', true);
  r := c0t.try('IA', format($s$update public.invoices set cancellation_reason = 'Direct write attempt' where id = %L$s$, inv));
  perform c0t.check('N-08a authenticated direct UPDATE cancellation_reason refused', r like 'err:%' or r = 'rows:0', r);
  r := c0t.try('IA', format($s$update public.invoices set cancelled_by = %L where id = %L$s$, u_ia, inv));
  perform c0t.check('N-08b authenticated direct UPDATE cancelled_by refused', r like 'err:%' or r = 'rows:0', r);
  r := c0t.try('IA', format($s$update public.invoices set status = 'cancelled' where id = %L$s$, inv));
  perform c0t.check('R-11 authenticated direct UPDATE status -> cancelled refused', r like 'err:%' or r = 'rows:0', r);
  inv := (select id from public.invoices where to_jsonb(invoices) ->> 'cancelled_by' = u_ia limit 1);
  r := c0t.try('IA', format($s$update public.invoices set cancellation_reason = 'Rewritten afterwards' where id = %L$s$, inv));
  perform c0t.check('N-08c reason of a voided invoice cannot be rewritten by authenticated', (r like 'err:%' or r = 'rows:0') and inv is not null, r);

  -- Trigger rule (C-5), as the trusted-path owner: reason/actor only on the trusted transition into cancelled
  r := c0t.pg(format($s$select set_config('app.invoice_trusted_write', 'on', true); update public.invoices set cancellation_reason = 'Rewritten as postgres' where id = %L$s$, inv));
  perform c0t.check('N-08d trusted path cannot rewrite the reason after the void', r like 'err:P0001:invoice_cancellation_fields_immutable%', r);
  inv := c0t.c2_invoice(false);
  r := c0t.pg(format($s$select set_config('app.invoice_trusted_write', 'on', true); update public.invoices set status = 'cancelled', cancelled_at = now() where id = %L$s$, inv));
  perform c0t.check('N-08e trusted transition into cancelled without reason/actor -> cancellation_reason_required', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.pg(format($s$update public.invoices set cancellation_reason = 'Untrusted postgres write', cancelled_by = %L where id = %L$s$, u_ia, inv));
  perform c0t.check('N-08f untrusted write of the fields on a draft -> invoice_cancellation_fields_immutable', r like 'err:P0001:invoice_cancellation_fields_immutable%', r);

  -- R-20 (C-3): an invoice cancelled before M-C2 (no reason) stays writable by the trusted recompute path
  inv := c0t.c2_invoice(true);
  perform c0t.run('IA', c0t.c2_cancel(inv, c_reason));
  set local session_replication_role = replica;
  begin
    execute format($s$update public.invoices set cancellation_reason = null, cancelled_by = null where id = %L$s$, inv);
  exception when undefined_column then null;  -- RED: columns absent, the row is already a legacy one
  end;
  set local session_replication_role = origin;
  r := c0t.pg(format($s$insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by)
    values (gen_random_uuid(), %L, 'toyyibpay', 100, 'MYR', 'pending', 'C2LEG1', 'https://dev.toyyibpay.com/C2LEG1', 'cccccccc-0000-4000-8000-000000000001')$s$, inv));
  perform c0t.check('R-20a legacy cancelled invoice (no reason): recompute trigger rewrite still succeeds', r = 'ok' and c0t.c2_row(inv) ->> 'status' = 'cancelled', r);
  r := c0t.pg(format($s$alter table public.invoices add constraint c2_probe_reason check (status <> 'cancelled' or char_length(btrim(coalesce(cancellation_reason, ''))) between 10 and 500) not valid;
    insert into public.invoice_payments (id, invoice_id, payment_provider, amount, currency, status, provider_bill_code, payment_url, created_by)
    values (gen_random_uuid(), %L, 'toyyibpay', 100, 'MYR', 'pending', 'C2LEG2', 'https://dev.toyyibpay.com/C2LEG2', 'cccccccc-0000-4000-8000-000000000001')$s$, inv));
  perform c0t.check('R-20b C-3 evidence: the package NOT VALID CHECK would break that same rewrite (23514)', r like 'err:23514:%', r);
  perform c0t.check('R-20c no table CHECK on invoices for the reason (transition rule chosen)',
    not exists (select 1 from pg_constraint where conrelid = 'public.invoices'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%cancellation_reason%'));

  -- R-12: ACL unchanged (wrapper authenticated-only, unguarded body not executable by API roles)
  perform c0t.check('R-12 cancel_invoice ACL unchanged', has_function_privilege('authenticated', 'public.cancel_invoice(uuid,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.cancel_invoice(uuid,text)', 'EXECUTE')
    and not has_function_privilege('authenticated', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE')
    and not has_function_privilege('anon', 'public.cancel_invoice_unguarded(uuid,text)', 'EXECUTE'));
end $c2$;
