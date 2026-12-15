-- SF-UX02 D1 Release 1 suite: D1-T1..T29 except the two-session cases D1-T21 and D1-T30 (conc.sh). D1-T17 (Phase C /
-- W2 / Q1 / ONB-1 regression) and D1-T18 (rollback, fingerprint, fail-closed) are run by run.sh. Runs after
-- 10_seed.sql inside a rolled-back transaction. Every check is written for the post-state; in RED (D1 absent) the D1
-- checks FAIL and the invariant checks (T24 I-1, T26 QT-create pins, T29 companies) PASS.
\set ON_ERROR_STOP on
do $suite$
declare
  r text; r2 text; c0 text; c1 text; k0 text; k1 text; f0 text; f1 text; n0 int; n1 int;
  d jsonb; q uuid; q2 uuid; q3 uuid; inv uuid; inv2 uuid; ex uuid;
  c_lo uuid; c_po uuid; c_lpo uuid; c_hrd uuid; c_a uuid; c_b uuid; c_c uuid; c_x uuid; c_y uuid; c_t uuid;
  co0 int;
  c_u uuid; c_v uuid; q_u uuid; q_v uuid; q_w uuid; inv_u uuid; a0 text; l0 text; l1 text; u0 int; u1 int;
  j_lo jsonb := '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"ABC Sdn. Bhd.","reference_no":"LO-001","issued_date":"2026-12-01","valid_until":"2027-03-31","amount_limit":"5000.00"}';
begin
  select count(*) into co0 from public.companies;

  ---------------------------------------------------------------- T26 (both stages): QT-create RPCs untouched by D1
  perform d1t.check('D1-T26 create_quotation_with_items / replace_quotation_draft / create_finance_quotation_intake at the Production pins',
    md5(pg_get_functiondef('public.create_quotation_with_items(uuid,jsonb,jsonb,uuid)'::regprocedure)) = '9f18dc435e5d9b65aecc150eddeffb00'
    and md5(pg_get_functiondef('public.replace_quotation_draft(uuid,jsonb,jsonb,timestamp with time zone)'::regprocedure)) = 'c85628318de2ba794d2995c81cc38ead'
    and md5(pg_get_functiondef('public.create_finance_quotation_intake(jsonb,text,jsonb,jsonb,uuid,text)'::regprocedure)) = 'ecedcb80cb493e9d9e06a3134c125d05');
  perform d1t.check('D1-T26b issue path and Phase C functions at the Production pins',
    md5(pg_get_functiondef('public.issue_invoice(uuid)'::regprocedure)) = '738139964b03e48f6f7adbd39e853c68'
    and md5(pg_get_functiondef('public.issue_invoice_unguarded(uuid)'::regprocedure)) = 'f8d6981168bb4c73da71e9c2329f0dea'
    and md5(pg_get_functiondef('public.create_invoice_from_quotation_unguarded(uuid)'::regprocedure)) = 'b5ea704727d1531fcf94daad9c71c9ce'
    and md5(pg_get_functiondef('public.void_and_revise_invoice(uuid,text)'::regprocedure)) = 'fba86c4459296b89c509fdb3d9e8c249'
    and md5(pg_get_functiondef('public.create_quotation_revision(uuid,uuid)'::regprocedure)) = '0d2867cc77752187055746b34b7aafc4');

  ---------------------------------------------------------------- T1: create LO / PO / Local Order / HRD_GRANT
  r := d1t.mkc('SE', j_lo); c_lo := d1t.uid(r);
  perform d1t.check('D1-T1 Sales edit creates an LO -> id', c_lo is not null, r);
  r := d1t.mkc('FE', '{"commitment_type":"PO","po_kind":"purchase_order","sponsor_kind":"customer","sponsor_name":"Beta Works","reference_no":"PO 7781"}'); c_po := d1t.uid(r);
  perform d1t.check('D1-T1 Finance edit creates a PO (purchase order) -> id', c_po is not null, r);
  r := d1t.mkc('FE', '{"commitment_type":"PO","po_kind":"local_order","sponsor_kind":"government","sponsor_name":"Jabatan Contoh","reference_no":"LOCAL-ORDER-12"}'); c_lpo := d1t.uid(r);
  perform d1t.check('D1-T1 Finance edit creates a government Local Order (PO local_order) -> id', c_lpo is not null, r);
  r := d1t.mkc('SE', '{"commitment_type":"HRD_GRANT","sponsor_kind":"hrd_corp","sponsor_name":"HRD Corp","reference_no":"GRANT-2026-0001"}'); c_hrd := d1t.uid(r);
  perform d1t.check('D1-T1 Sales edit creates an HRD_GRANT -> id', c_hrd is not null, r);
  perform d1t.check('D1-T1 all active, stamped by the RPC, normalised keys generated',
    d1t.q(format('select count(*) from public.sponsorship_commitments where id in (%L,%L,%L,%L) and status = ''active'' and created_by is not null and reference_norm is not null',
                 c_lo, c_po, c_lpo, c_hrd)) = '4');
  r := d1t.mkc('SE', '{"commitment_type":"PO","sponsor_kind":"customer","sponsor_name":"Gamma","reference_no":"PO-1"}', false);
  perform d1t.check('D1-T1 PO without po_kind -> invalid_input:po_kind', r like 'err:P0001:invalid_input:po_kind%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","po_kind":"local_order","sponsor_kind":"customer","sponsor_name":"Gamma","reference_no":"LO-9"}', false);
  perform d1t.check('D1-T1 LO with po_kind -> invalid_input:po_kind', r like 'err:P0001:invalid_input:po_kind%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"customer","sponsor_name":"G","reference_no":"LO-9"}', false);
  perform d1t.check('D1-T1 sponsor_name of 1 character -> invalid_input:sponsor_name', r like 'err:P0001:invalid_input:sponsor_name%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"customer","sponsor_name":"Gamma","reference_no":"   "}', false);
  perform d1t.check('D1-T1 whitespace-only reference_no -> invalid_input:reference_no', r like 'err:P0001:invalid_input:reference_no%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"customer","sponsor_name":"Gamma","reference_no":"LO-9","issued_date":"2027-01-02","valid_until":"2027-01-01"}', false);
  perform d1t.check('D1-T1 valid_until before issued_date -> invalid_input:valid_until', r like 'err:P0001:invalid_input:valid_until%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"customer","sponsor_name":"Gamma","reference_no":"LO-9","amount_limit":"-1"}', false);
  perform d1t.check('D1-T1 negative amount_limit -> invalid_input:amount_limit', r like 'err:P0001:invalid_input:amount_limit%', r);

  ---------------------------------------------------------------- T29: D1 never creates a company
  r := d1t.mkc('SE', format('{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Delta","reference_no":"LO-77","sponsor_company_id":"%s"}', gen_random_uuid())::jsonb, false);
  perform d1t.check('D1-T29 unknown sponsor_company_id -> invalid_input:sponsor_company_id (no company created)', r like 'err:P0001:invalid_input:sponsor_company_id%', r);

  ---------------------------------------------------------------- T10: fixed-value contract, foreign keys refused
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Delta","reference_no":"LO-78","status":"closed"}', false);
  perform d1t.check('D1-T10 create with key status -> invalid_input:status', r like 'err:P0001:invalid_input:status%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Delta","reference_no":"LO-78","created_by":"d1000000-0000-4000-8000-000000000001"}', false);
  perform d1t.check('D1-T10 create with key created_by -> invalid_input:created_by', r like 'err:P0001:invalid_input:created_by%', r);
  r := d1t.upd('SE', c_lo, '{"is_test":true}', false);
  perform d1t.check('D1-T10 update with key is_test -> invalid_input:is_test', r like 'err:P0001:invalid_input:is_test%', r);
  r := d1t.upd('SE', c_lo, '{"status":"closed"}', false);
  perform d1t.check('D1-T10 update with key status -> invalid_input:status', r like 'err:P0001:invalid_input:status%', r);

  ---------------------------------------------------------------- T11: duplicate on normalised sponsor + reference
  r := d1t.mkc('FE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"abc sdn bhd","reference_no":"lo 001"}', false);
  perform d1t.check('D1-T11 same type, sponsor and reference after normalisation -> duplicate_commitment', r like 'err:P0001:duplicate_commitment%', r);
  r := d1t.mkc('FE', '{"commitment_type":"PO","po_kind":"purchase_order","sponsor_kind":"employer","sponsor_name":"ABC Sdn Bhd","reference_no":"LO-001"}', false);
  perform d1t.check('D1-T11 same sponsor and reference, other type -> allowed', d1t.uid(r) is not null, r);

  ---------------------------------------------------------------- T8: authorisation (writes)
  c0 := d1t.q('select count(*) from public.sponsorship_commitments');
  r := d1t.mkc('FN', j_lo || '{"reference_no":"LO-FN"}', false);
  perform d1t.check('D1-T8 Finance preset without the sponsorships grant: create -> 42501', r like 'err:42501:%', r);
  r := d1t.mkc('SV', j_lo || '{"reference_no":"LO-SV"}', false);
  perform d1t.check('D1-T8 sponsorships view only: create -> 42501', r like 'err:42501:%', r);
  r := d1t.cls('SV', c_po, false);
  perform d1t.check('D1-T8 sponsorships view only: close -> 42501', r like 'err:42501:%', r);
  r := d1t.mkc('TR', j_lo || '{"reference_no":"LO-TR"}', false);
  perform d1t.check('D1-T8 trainer with a grant: create -> 42501', r like 'err:42501:%', r);
  r := d1t.mkc('IN', j_lo || '{"reference_no":"LO-IN"}', false);
  perform d1t.check('D1-T8 inactive editor with grants: create -> 42501', r like 'err:42501:%', r);
  r := d1t.mkc('NA', j_lo || '{"reference_no":"LO-NA"}', false);
  perform d1t.check('D1-T8 legacy editor without access control: create -> 42501 (writes need can_module)', r like 'err:42501:%', r);
  r := d1t.mkc('ANON', j_lo || '{"reference_no":"LO-AN"}', false);
  perform d1t.check('D1-T8 anon: create -> 42501 (no EXECUTE)', r like 'err:42501:%', r);
  r := d1t.mkc('AN', j_lo || '{"reference_no":"LO-ADM"}', false);
  perform d1t.check('D1-T8 admin without the sponsorships grant: create -> 42501 (no automatic grant)', r like 'err:42501:%', r);
  perform d1t.check('D1-T8 refusals wrote nothing', c0 ~ '^[0-9]+$' and d1t.q('select count(*) from public.sponsorship_commitments') = c0, c0);

  ---------------------------------------------------------------- T9: cancel is Admin-only; gate before validation
  r := d1t.cnc('SE', c_po, 'Sponsor withdrew the order', false);
  perform d1t.check('D1-T9 Sales edit cancel -> 42501', r like 'err:42501:%', r);
  r := d1t.cnc('FE', c_po, 'Sponsor withdrew the order', false);
  perform d1t.check('D1-T9 Finance edit cancel -> 42501', r like 'err:42501:%', r);
  r := d1t.cnc('AN', c_po, 'Sponsor withdrew the order', false);
  perform d1t.check('D1-T9 admin without sponsorships edit cancel -> 42501', r like 'err:42501:%', r);
  r := d1t.cnc('AD', c_po, 'short', false);
  perform d1t.check('D1-T9 Admin cancel with a 5-character reason -> invalid_input:reason', r like 'err:P0001:invalid_input:reason%', r);
  r := d1t.mkc('FN', '{"bogus":1}', false);
  perform d1t.check('D1-T9 invalid input by a caller without rights -> 42501, not invalid_input', r like 'err:42501:%', r);
  r := d1t.cnc('FN', gen_random_uuid(), 'x', false);
  perform d1t.check('D1-T9 invalid cancel by a caller without rights -> 42501', r like 'err:42501:%', r);

  ---------------------------------------------------------------- T2: links, several commitments on one QT, one commitment on several QTs
  d := d1t.deal(false, false); q := (d ->> 'q')::uuid; perform d1t.put('q_main', q);
  n0 := d1t.acts(q, 'sponsorship_linked');
  r := d1t.lnk('SE', c_lo, q, 600); r2 := d1t.lnk('FE', c_hrd, q, 400);
  perform d1t.check('D1-T2 Sales and Finance link two commitments to one sent QT -> linked', r = 'val:linked' and r2 = 'val:linked', r || '/' || r2);
  perform d1t.check('D1-T2 two link rows with expected amounts and stamps',
    d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where quotation_id = %L and linked_by is not null and expected_amount in (600, 400)', q)) = '2');
  d := d1t.deal(false, false); q2 := (d ->> 'q')::uuid;
  r := d1t.lnk('SE', c_lo, q2, null);
  perform d1t.check('D1-T2 one commitment linked to a second QT (expected NULL allowed)', r = 'val:linked', r);
  r := d1t.lnk('SE', c_lo, q, null, false);
  perform d1t.check('D1-T2 linking the same pair twice -> already_linked', r like 'err:P0001:already_linked%', r);
  r := d1t.lnk('SP', c_po, q, null, false);
  perform d1t.check('D1-T8 link needs sales_quotations view as well -> 42501', r like 'err:42501:%', r);
  r := d1t.lnk('SE', c_po, q, -5, false);
  perform d1t.check('D1-T2 negative expected_amount -> invalid_input:expected_amount', r like 'err:P0001:invalid_input:expected_amount%', r);

  ---------------------------------------------------------------- T27: timeline activity types, minimum data
  perform d1t.check('D1-T27 link writes sponsorship_linked activity rows (no amount, no sponsor name)',
    d1t.acts(q, 'sponsorship_linked') = n0 + 2
    and not exists (select 1 from public.sales_activity a where a.quotation_id = q and a.type = 'sponsorship_linked'
                    and (a.note ilike '%ABC%' or a.note ilike '%HRD Corp%' or a.note ~ '[0-9]{3}' or a.metadata ?| array['amount', 'expected_amount', 'sponsor_name'])),
    (d1t.acts(q, 'sponsorship_linked') - n0)::text);

  ---------------------------------------------------------------- update rules (D1 v1.1 section 3)
  r := d1t.upd('SE', c_po, '{"sponsor_name":"Beta Works Sdn Bhd","notes":"PO received by email"}');
  perform d1t.check('D1-U1 update of an active, unfrozen commitment -> frozen=false', r = 'val:false', r);
  r := d1t.upd('SE', c_po, '{"po_kind":null}', false);
  perform d1t.check('D1-U2 update that breaks the PO rule -> invalid_input:po_kind', r like 'err:P0001:invalid_input:po_kind%', r);
  r := d1t.upd('SV', c_po, '{"notes":"x"}', false);
  perform d1t.check('D1-U3 view-only update -> 42501', r like 'err:42501:%', r);

  ---------------------------------------------------------------- T3 / T5 / T23: Issue snapshot, closed vs cancelled
  d := d1t.deal(true, true); q3 := (d ->> 'q')::uuid; inv := (d ->> 'inv')::uuid; perform d1t.put('inv_main', inv);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Zeta Corp","reference_no":"LO-Z"}'); c_a := d1t.uid(r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Alpha Corp","reference_no":"LO-A"}'); c_b := d1t.uid(r);
  r := d1t.mkc('SE', '{"commitment_type":"HRD_GRANT","sponsor_kind":"hrd_corp","sponsor_name":"HRD Corp","reference_no":"GRANT-B"}'); c_c := d1t.uid(r);
  r := d1t.mkc('SE', '{"commitment_type":"PO","po_kind":"purchase_order","sponsor_kind":"customer","sponsor_name":"Cancelled Co","reference_no":"PO-X"}'); c_x := d1t.uid(r);
  perform d1t.lnk('SE', c_a, q3, 100); perform d1t.lnk('SE', c_b, q3, 200); perform d1t.lnk('SE', c_c, q3, null); perform d1t.lnk('SE', c_x, q3, 50);
  r := d1t.cls('SE', c_a); r2 := d1t.cnc('AD', c_x);
  perform d1t.check('D1-T6 close active -> closed; D1-T9 Admin cancel -> cancelled', r = 'val:closed' and r2 = 'val:cancelled', r || '/' || r2);
  r := d1t.cls('SE', c_a, false);
  perform d1t.check('D1-T6 close twice -> commitment_not_active', r like 'err:P0001:commitment_not_active%', r);
  r := d1t.lnk('SE', c_x, q, null, false);
  perform d1t.check('D1-T23 a cancelled commitment cannot be linked -> commitment_not_active', r like 'err:P0001:commitment_not_active%', r);
  perform d1t.check('D1-T4 a draft invoice has no sponsorship snapshot', d1t.snap(inv) = '<null>', d1t.snap(inv));
  r := d1t.issue(inv);
  perform d1t.check('D1-T3 Issue with links -> issued', r = 'rows:1' and d1t.inv_status(inv) = 'issued' and d1t.snap(inv) like '{%', r);
  perform d1t.check('D1-T3 snapshot v=1, order (type, reference_no): HRD_GRANT/GRANT-B, LO/LO-A, LO/LO-Z',
    d1t.q(format('select sponsorship_snapshot ->> ''v'' from public.invoices where id = %L', inv)) = '1'
    and d1t.snap_refs(inv) = 'HRD_GRANT/GRANT-B,LO/LO-A,LO/LO-Z', d1t.snap_refs(inv));
  perform d1t.check('D1-T23 closed commitment snapshotted, cancelled commitment not', d1t.snap_refs(inv) not like '%PO-X%' and d1t.snap_refs(inv) like '%LO-Z%');
  perform d1t.check('D1-T3 snapshot carries the reviewed fields and expected_amount per link',
    d1t.q(format($f$select (e ->> 'expected_amount') || '|' || (e ->> 'sponsor_name') || '|' || (e ?& array['type','po_kind','sponsor_kind','sponsor_name','sponsor_registration_no','reference_no','issued_date','valid_until','expected_amount'])::text
                   from public.invoices i, jsonb_array_elements(i.sponsorship_snapshot -> 'commitments') e where i.id = %L and e ->> 'reference_no' = 'LO-A'$f$, inv)) = '200.00|Alpha Corp|true');
  -- OWNER DECISION HOLD-1 (b'): Release 1 snapshots carry no payment terms; the v=1 keys are exactly v and commitments.
  perform d1t.check('D1-T5 (b'') issued v=1 snapshot keys are exactly commitments, v (no terms key)',
    d1t.q(format('select string_agg(k, '','' order by k) from public.invoices i, jsonb_object_keys(i.sponsorship_snapshot) k where i.id = %L', inv)) = 'commitments,v',
    d1t.q(format('select string_agg(k, '','' order by k) from public.invoices i, jsonb_object_keys(i.sponsorship_snapshot) k where i.id = %L', inv)));

  -- Website section 1026 A-3: runtime negative check of the deferred key (name built at run time, so the static
  -- identifier grep over this file stays at 0 hits).
  perform d1t.check('D1-T5 (b'') issued v=1 snapshot has no deferred terms key (? operator = false)',
    d1t.q(format('select (sponsorship_snapshot -> ''commitments'' is not null)::text || ''|'' || (sponsorship_snapshot ? %L)::text from public.invoices where id = %L', 'sponsored' || '_terms', inv)) = 'true|false',
    d1t.q(format('select (sponsorship_snapshot -> ''commitments'' is not null)::text || ''|'' || (sponsorship_snapshot ? %L)::text from public.invoices where id = %L', 'sponsored' || '_terms', inv)));

  ---------------------------------------------------------------- T4: no commitments -> {"v":0}
  d := d1t.deal(true, true); inv2 := (d ->> 'inv')::uuid;
  r := d1t.issue(inv2);
  perform d1t.check('D1-T4 invoice without commitments -> {"v": 0}', r = 'rows:1' and d1t.snap(inv2) = '{"v": 0}', d1t.snap(inv2));
  perform d1t.check('D1-T4 payment block snapshot still written as before', d1t.q(format('select payment_block_snapshot::text from public.invoices where id = %L', inv2)) = '{"v": 0}');

  ---------------------------------------------------------------- frozen update after Issue
  r := d1t.upd('SE', c_b, '{"sponsor_name":"Alpha Corporation"}', false);
  perform d1t.check('D1-U4 sponsor_name change after an Issue that froze it -> commitment_frozen', r like 'err:P0001:commitment_frozen%', r);
  r := d1t.upd('SE', c_b, '{"notes":"LO original filed","valid_until":"2027-06-30"}', false);
  perform d1t.check('D1-U5 notes and valid_until still editable after Issue -> frozen=true', r = 'val:true', r);
  r := d1t.upd('SE', c_a, '{"notes":"x"}', false);
  perform d1t.check('D1-U6 update of a closed commitment -> commitment_not_active', r like 'err:P0001:commitment_not_active%', r);

  ---------------------------------------------------------------- T12: link / unlink after Issue
  r := d1t.lnk('SE', c_po, q3, null, false);
  perform d1t.check('D1-T12 link after Issue -> invoice_already_issued', r like 'err:P0001:invoice_already_issued%', r);
  r := d1t.unl('SE', c_b, q3, null, false);
  perform d1t.check('D1-T12 unlink after Issue -> invoice_already_issued', r like 'err:P0001:invoice_already_issued%', r);

  ---------------------------------------------------------------- T13: snapshot immutable, even on the trusted path
  r := d1t.as_('PG', format($s$select set_config('app.invoice_trusted_write', 'on', true); update public.invoices set sponsorship_snapshot = '{"v": 0}' where id = %L$s$, inv), false, false);
  perform d1t.check('D1-T13 change of sponsorship_snapshot after Issue (trusted write) -> invoice_issue_snapshot_immutable', r like 'err:P0001:invoice_issue_snapshot_immutable%', r);
  d := d1t.deal(true, true);
  r := d1t.as_('PG', format($s$update public.invoices set sponsorship_snapshot = '{"v": 0}' where id = %L$s$, d ->> 'inv'), false, false);
  perform d1t.check('D1-T13 setting sponsorship_snapshot on a draft -> invoice_issue_snapshot_immutable', r like 'err:P0001:invoice_issue_snapshot_immutable%', r);
  -- A full draft row copied from an existing draft invoice (other quotation), with a pre-filled snapshot.
  r := d1t.as_('PG', format($s$insert into public.invoices (quotation_id, invoice_no, status, sponsorship_snapshot, grand_total, amount_paid, balance_due)
       values (%L, 'D1-FAKE-' || left(gen_random_uuid()::text, 6), 'draft', '{"v":1}', 0, 0, 0)
       returning coalesce(sponsorship_snapshot::text, 'NULL')$s$, d1t.id('q_main')), true, false);
  perform d1t.check('D1-T13 an INSERT cannot pre-fill the snapshot (forced NULL by the trigger, or the row is refused by an existing constraint)',
    r = 'val:NULL' or r like 'err:23%', r);

  ---------------------------------------------------------------- T14: direct writes to the new tables are refused
  r := d1t.try('SE', $s$insert into public.sponsorship_commitments (commitment_type, sponsor_kind, sponsor_name, reference_no) values ('LO', 'employer', 'Direct', 'LO-D')$s$);
  perform d1t.check('D1-T14 direct INSERT commitments as Sales edit -> 42501', r like 'err:42501:%', r);
  r := d1t.try('AD', format('update public.sponsorship_commitments set status = ''closed'' where id = %L', c_po));
  perform d1t.check('D1-T14 direct UPDATE commitments as Admin -> 42501', r like 'err:42501:%', r);
  r := d1t.try('AD', format('delete from public.sponsorship_commitment_quotations where commitment_id = %L', c_lo));
  perform d1t.check('D1-T14 direct DELETE links as Admin -> 42501', r like 'err:42501:%', r);
  r := d1t.try('SE', format('insert into public.sponsorship_commitment_quotations (commitment_id, quotation_id) values (%L, %L)', c_po, q));
  perform d1t.check('D1-T14 direct INSERT links -> 42501', r like 'err:42501:%', r);
  r := d1t.try('AD', format('insert into public.invoice_operational_exemptions (invoice_id, reason, reference_no) values (%L, ''direct insert reason'', ''R'')', inv));
  perform d1t.check('D1-T14 direct INSERT exemptions as Admin -> 42501', r like 'err:42501:%', r);

  ---------------------------------------------------------------- T7 / T15: operational exemption, no money effect
  f0 := d1t.fin(inv); k0 := d1t.kpi();
  r := d1t.grant_('FE', inv, 'Sponsor LO received, attend first', 'LO-A', c_b, false);
  perform d1t.check('D1-T7 Finance edit (not admin) grant -> 42501', r like 'err:42501:%', r);
  r := d1t.grant_('AN', inv, 'Sponsor LO received, attend first', 'LO-A', c_b, false);
  perform d1t.check('D1-T7 admin without sponsorships edit grant -> 42501', r like 'err:42501:%', r);
  r := d1t.grant_('AD', inv, 'Sponsor LO received, attend first', 'LO-A', c_po, false);
  perform d1t.check('D1-T7 grant with a commitment not linked to the invoice QT -> invalid_input:commitment_id', r like 'err:P0001:invalid_input:commitment_id%', r);
  r := d1t.grant_('AD', d1t.id('q_main'), 'Sponsor LO received, attend first', 'LO-A', null, false);
  perform d1t.check('D1-T7 grant on an unknown invoice -> invoice_not_found', r like 'err:P0001:invoice_not_found%', r);
  r := d1t.grant_('AD', (d ->> 'inv')::uuid, 'Sponsor LO received, attend first', 'LO-A', null, false);
  perform d1t.check('D1-T7 grant on a draft invoice -> invoice_not_eligible', r like 'err:P0001:invoice_not_eligible%', r);
  r := d1t.grant_('AD', inv, 'Sponsor LO received, attend first', 'LO-A', c_b); ex := d1t.uid(r);
  perform d1t.check('D1-T7 Admin + sponsorships edit grants on an issued invoice -> id', ex is not null, r);
  r := d1t.grant_('AD', inv, 'Second exemption attempt here', 'LO-A', null, false);
  perform d1t.check('D1-T7 second active exemption -> exemption_already_active', r like 'err:P0001:exemption_already_active%', r);
  perform d1t.check('D1-T15 grant: grand_total, amount_paid, balance_due, status unchanged', ex is not null and d1t.fin(inv) = f0);
  r := d1t.val('IV', format('select count(*) from public.invoice_operational_exemptions where invoice_id = %L', inv));
  perform d1t.check('D1-T7 invoices-view user reads the exemption flag', r = 'val:1', r);
  r := d1t.val('IV', 'select count(*) from public.sponsorship_commitments');
  perform d1t.check('D1-T8 invoices-view user without sponsorships view reads 0 commitments', r = 'val:0', r);
  r := d1t.revoke_('AD', ex, 'short', false);
  perform d1t.check('D1-T7 revoke with a short reason -> invalid_input:reason', r like 'err:P0001:invalid_input:reason%', r);
  r := d1t.revoke_('AD', ex, 'Sponsor LO was withdrawn');
  perform d1t.check('D1-T7 Admin revokes -> revoked', r = 'val:revoked', r);
  r := d1t.revoke_('AD', ex, 'Sponsor LO was withdrawn', false);
  perform d1t.check('D1-T7 revoke twice -> exemption_not_active', r like 'err:P0001:exemption_not_active%', r);
  r := d1t.grant_('AD', inv, 'New LO received after revoke', 'LO-A2', null);
  perform d1t.check('D1-T7 a new exemption after revoke -> id', d1t.uid(r) is not null, r);
  perform d1t.check('D1-T15 grant/revoke/grant: financial columns still unchanged', ex is not null and d1t.fin(inv) = f0);
  perform d1t.check('D1-T16 commitments and exemptions leave every invoice and payment row unchanged (Collected / Outstanding / Billed)', ex is not null and d1t.kpi() = k0);

  ---------------------------------------------------------------- T24: I-1 with payments on a sponsored, exempted invoice
  r := d1t.pay(inv, 250);
  perform d1t.check('D1-T24 a payment on the sponsored invoice -> partially_paid, snapshot unchanged',
    r = 'rows:1' and d1t.inv_status(inv) = 'partially_paid' and d1t.snap_refs(inv) = 'HRD_GRANT/GRANT-B,LO/LO-A,LO/LO-Z', r);
  perform d1t.check('D1-T24 I-1 holds for every billable invoice', d1t.i1_violations() = 0, d1t.i1_violations()::text);

  ---------------------------------------------------------------- T25: expected amount per link reaches the invoice
  perform d1t.check('D1-T25 per invoice: one row per linked commitment with its expected amount or a labelled NULL',
    d1t.q(format($f$select string_agg(c.reference_no || '=' || coalesce(l.expected_amount::text, 'NULL'), ',' order by c.reference_no)
                   from public.invoices i join public.sponsorship_commitment_quotations l on l.quotation_id = i.quotation_id
                   join public.sponsorship_commitments c on c.id = l.commitment_id where i.id = %L$f$, inv)) = 'GRANT-B=NULL,LO-A=200.00,LO-Z=100.00,PO-X=50.00');

  ---------------------------------------------------------------- T22: is_test must match
  d := d1t.deal(false, false);
  r := d1t.as_('PG', format('set local session_replication_role = replica; update public.sales_quotations set is_test = true where id = %L; set local session_replication_role = origin', d ->> 'q'), false, true);
  r := d1t.lnk('SE', c_po, (d ->> 'q')::uuid, null, false);
  perform d1t.check('D1-T22 non-test commitment on a test QT -> commitment_test_mismatch', r like 'err:P0001:commitment_test_mismatch%', r);
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"customer","sponsor_name":"Test Sponsor","reference_no":"LO-T","is_test":true}'); c_t := d1t.uid(r);
  r := d1t.lnk('SE', c_t, (d ->> 'q')::uuid, 10);
  perform d1t.check('D1-T22 test commitment on a test QT -> linked', r = 'val:linked', r);

  ---------------------------------------------------------------- T28: usage RPC = manual calculation, no payer data yet
  d := d1t.deal(false, false);
  perform d1t.lnk('SE', c_po, (d ->> 'q')::uuid, 300);
  perform d1t.lnk('SE', c_po, q, 200);
  q2 := (d1t.deal(false, false) ->> 'q')::uuid;
  perform d1t.lnk('SE', c_po, q2, 999);
  r := d1t.as_('PG', format('set local session_replication_role = replica; update public.sales_quotations set status = ''cancelled'' where id = %L; set local session_replication_role = origin', q2), false, true);
  r := d1t.val('SV', format($s$select string_agg((e ->> 'expected_total') || '|' || (e ->> 'linked_quotations') || '|' || (e ->> 'payments_status') || '|' || coalesce(e ->> 'payments_total', 'null'), ',')
                           from jsonb_array_elements(public.get_sponsorship_commitment_usage(array[%L::uuid])) e$s$, c_po));
  perform d1t.check('D1-T28 usage: expected 500 over 2 non-cancelled QTs, payments shown as no_payer_data (not 0)', r = 'val:500.00|2|no_payer_data|null', r);
  perform d1t.check('D1-T28 usage equals the manual calculation',
    d1t.q(format('select sum(l.expected_amount) from public.sponsorship_commitment_quotations l join public.sales_quotations s on s.id = l.quotation_id where l.commitment_id = %L and s.status <> ''cancelled''', c_po)) = '500.00');
  r := d1t.val('SV', format('select jsonb_array_length(public.get_sponsorship_commitment_usage(array[%L::uuid]))', c_t));
  r2 := d1t.val('SV', format('select jsonb_array_length(public.get_sponsorship_commitment_usage(array[%L::uuid], true))', c_t));
  perform d1t.check('D1-T28 test commitments excluded by default, included on request', r = 'val:0' and r2 = 'val:1', r || '/' || r2);
  r := d1t.val('FN', format('select public.get_sponsorship_commitment_usage(array[%L::uuid])::text', c_po));
  perform d1t.check('D1-T28 usage without sponsorships view -> 42501', r like 'err:42501:%', r);

  ---------------------------------------------------------------- reads: RLS and list RPC agree
  r := d1t.val('SV', 'select count(*) from public.sponsorship_commitments');
  r2 := d1t.val('SV', $s$select public.list_sponsorship_commitments('{"limit":100}') ->> 'total'$s$);
  perform d1t.check('D1-R1 view-only reads the same set through RLS and the list RPC (test rows excluded by default)',
    r like 'val:%' and substr(r, 5)::int > 0 and substr(r, 5)::int = substr(r2, 5)::int + 1, r || '/' || r2);
  r := d1t.val('FN', 'select count(*) from public.sponsorship_commitments');
  r2 := d1t.val('FN', $s$select public.list_sponsorship_commitments('{}') ->> 'total'$s$);
  perform d1t.check('D1-R2 no sponsorships view: RLS 0 rows, list RPC 42501', r = 'val:0' and r2 like 'err:42501:%', r || '/' || r2);
  r := d1t.val('ANON', 'select count(*) from public.sponsorship_commitments');
  perform d1t.check('D1-R3 anon SELECT -> 42501', r like 'err:42501:%', r);
  r := d1t.val('SV', $s$select public.list_sponsorship_commitments('{"search":"abc%_(),\\"}') ->> 'total'$s$);
  perform d1t.check('D1-R4 list search with structural characters is sanitised (no error)', r like 'val:%', r);
  r := d1t.val('SV', format($s$select public.list_sponsorship_commitments('{"quotation_id":"%s"}') #>> '{items,0,link_expected_amount}'$s$, q2));
  perform d1t.check('D1-R5 list filtered by quotation returns the link expected amount', r = 'val:999.00', r);
  r := d1t.val('SV', $s$select public.list_sponsorship_commitments('{"status":"bogus"}') ->> 'total'$s$);
  perform d1t.check('D1-R6 list with an invalid status filter -> invalid_input:status', r like 'err:P0001:invalid_input:status%', r);
  r := d1t.val('NA', 'select count(*) from public.sponsorship_commitments');
  perform d1t.check('D1-R7 legacy editor without access control reads under the design predicate (has_any_module_access), writes refused above',
    r like 'val:%', r);

  ---------------------------------------------------------------- T19 / T20: void & revise and the relink control
  perform d1t.check('D1-H1 harness: triggers active (session_replication_role = origin) before the trigger-driven cases', current_setting('session_replication_role') = 'origin', current_setting('session_replication_role'));
  d := d1t.deal(true, true); q := (d ->> 'q')::uuid; inv := (d ->> 'inv')::uuid;
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Revise Co","reference_no":"LO-R1"}'); c_x := d1t.uid(r);
  r := d1t.mkc('SE', '{"commitment_type":"PO","po_kind":"purchase_order","sponsor_kind":"customer","sponsor_name":"Revise Co","reference_no":"PO-R2"}'); c_y := d1t.uid(r);
  perform d1t.lnk('SE', c_x, q, 700); perform d1t.lnk('SE', c_y, q, 300);
  perform d1t.issue(inv);
  r := d1t.as_('SA', format('select public.void_and_revise_invoice(%L, %L)', inv, 'Customer changed the course dates'), false, true);
  r2 := d1t.as_('SA', format('select public.create_quotation_revision(%L, gen_random_uuid())', q), false, true);
  q2 := (select s.id from public.sales_quotations s where s.parent_quotation_id = q order by s.revision_no desc limit 1);
  perform d1t.check('D1-T19 setup: void & revise and a revision of the QT', r = 'rows:1' and r2 = 'rows:1' and q2 is not null, r || '/' || r2);
  perform d1t.lnk('SE', c_x, q2, 700); perform d1t.lnk('SE', c_y, q2, 300);
  perform d1t.as_('SA', format('select public.mark_quotation_sent(%L)', q2), false, true);
  perform d1t.as_('SA', format('select public.accept_quotation(%L)', q2), false, true);
  perform d1t.as_('SA', format('select public.create_invoice_from_quotation(%L)', q2), false, true);
  inv2 := (select i.id from public.invoices i where i.quotation_id = q2);
  r := d1t.issue(inv2);
  perform d1t.check('D1-T19 carry-forward links -> revision invoice issues with the same references',
    r = 'rows:1' and d1t.snap_refs(inv2) = d1t.snap_refs(inv) and d1t.snap_refs(inv2) = 'LO/LO-R1,PO/PO-R2', r || ' ' || d1t.snap_refs(inv2));

  d := d1t.deal(true, true); q := (d ->> 'q')::uuid; inv := (d ->> 'inv')::uuid;
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Release Co","reference_no":"LO-RL"}'); c_x := d1t.uid(r);
  perform d1t.lnk('SE', c_x, q, 500);
  perform d1t.issue(inv);
  perform d1t.as_('SA', format('select public.void_and_revise_invoice(%L, %L)', inv, 'Customer changed the course dates'), false, true);
  perform d1t.as_('SA', format('select public.create_quotation_revision(%L, gen_random_uuid())', q), false, true);
  q2 := (select s.id from public.sales_quotations s where s.parent_quotation_id = q order by s.revision_no desc limit 1);
  perform d1t.as_('SA', format('select public.mark_quotation_sent(%L)', q2), false, true);
  perform d1t.as_('SA', format('select public.accept_quotation(%L)', q2), false, true);
  perform d1t.as_('SA', format('select public.create_invoice_from_quotation(%L)', q2), false, true);
  inv2 := (select i.id from public.invoices i where i.quotation_id = q2);
  r := d1t.issue(inv2);
  perform d1t.check('D1-T20 revision without the parent link -> sponsorship_relink_required, invoice stays draft',
    r like 'err:P0001:sponsorship_relink_required%' and d1t.inv_status(inv2) = 'draft', r);
  r := d1t.unl('SE', c_x, q, null, false);
  perform d1t.check('D1-T20 release on the voided parent without a reason -> invalid_input:reason', r like 'err:P0001:invalid_input:reason%', r);
  n0 := d1t.acts(q, 'sponsorship_unlinked');
  r := d1t.unl('SE', c_x, q, 'PO replaced by the sponsor');
  perform d1t.check('D1-T20 release with a reason on the voided parent -> unlinked, D1-T27 sponsorship_unlinked activity',
    r = 'val:unlinked' and d1t.acts(q, 'sponsorship_unlinked') = n0 + 1, r);
  r := d1t.issue(inv2);
  perform d1t.check('D1-T20 after the release the revision issues without that commitment -> {"v": 0}', r = 'rows:1' and d1t.snap(inv2) = '{"v": 0}', r || ' ' || d1t.snap(inv2));

  ---------------------------------------------------------------- unlink on a draft (normal path)
  d := d1t.deal(false, false);
  perform d1t.lnk('SE', c_b, (d ->> 'q')::uuid, null);
  r := d1t.unl('FE', c_b, (d ->> 'q')::uuid);
  perform d1t.check('D1-U7 unlink on a QT whose invoice is not issued -> unlinked (no reason needed)', r = 'val:unlinked', r);

  ---------------------------------------------------------------- T8: unlink authorisation (N-9, Owner GO a37d5dd5)
  -- Unlink needs Sponsorships edit AND Quotations view, as link does. Refused calls keep their effect (p_keep true), so
  -- a call that is not refused shows up in the "wrote nothing" checks below.
  d := d1t.deal(false, false); q_u := (d ->> 'q')::uuid;
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Unlink Gate Co","reference_no":"LO-UG1"}'); c_u := d1t.uid(r);
  perform d1t.lnk('SE', c_u, q_u, null);
  l0 := d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where commitment_id = %L and quotation_id = %L', c_u, q_u));
  u0 := d1t.acts(q_u, 'sponsorship_unlinked');
  a0 := d1t.q('select count(*) from public.audit_logs');
  r := d1t.unl('SP', c_u, q_u);
  perform d1t.check('D1-T8 unlink needs sales_quotations view as well -> 42501', r like 'err:42501:%', r);
  perform d1t.check('D1-T8 SP unlink refusal wrote nothing (link row, sponsorship_unlinked activity, audit rows)',
    l0 = '1'
    and d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where commitment_id = %L and quotation_id = %L', c_u, q_u)) = l0
    and d1t.acts(q_u, 'sponsorship_unlinked') = u0
    and d1t.q('select count(*) from public.audit_logs') = a0,
    l0 || '/' || u0 || '/' || a0);
  l0 := d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where commitment_id = %L and quotation_id = %L', c_u, q_u));
  u0 := d1t.acts(q_u, 'sponsorship_unlinked');
  a0 := d1t.q('select count(*) from public.audit_logs');
  r := d1t.unl('FN', c_u, q_u);
  perform d1t.check('D1-T8 quotations view without sponsorships edit: unlink -> 42501', r like 'err:42501:%', r);
  r := d1t.unl('SV', c_u, q_u);
  perform d1t.check('D1-T8 sponsorships view only: unlink -> 42501', r like 'err:42501:%', r);
  r := d1t.unl('TR', c_u, q_u);
  perform d1t.check('D1-T8 trainer with a grant: unlink -> 42501', r like 'err:42501:%', r);
  r := d1t.unl('IN', c_u, q_u);
  perform d1t.check('D1-T8 inactive editor with grants: unlink -> 42501', r like 'err:42501:%', r);
  r := d1t.unl('ANON', c_u, q_u);
  perform d1t.check('D1-T8 anon: unlink -> 42501 (no EXECUTE)', r like 'err:42501:%', r);
  perform d1t.check('D1-T8 other unlink refusals wrote nothing (link row, sponsorship_unlinked activity, audit rows)',
    l0 ~ '^[0-9]+$'
    and d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where commitment_id = %L and quotation_id = %L', c_u, q_u)) = l0
    and d1t.acts(q_u, 'sponsorship_unlinked') = u0
    and d1t.q('select count(*) from public.audit_logs') = a0,
    l0 || '/' || u0 || '/' || a0);
  -- Release on a voided parent (C537-3 path, reason given) is gated the same way.
  d := d1t.deal(true, true); q_v := (d ->> 'q')::uuid; inv_u := (d ->> 'inv')::uuid;
  r := d1t.mkc('SE', '{"commitment_type":"LO","sponsor_kind":"employer","sponsor_name":"Unlink Gate Co","reference_no":"LO-UG2"}'); c_v := d1t.uid(r);
  perform d1t.lnk('SE', c_v, q_v, null);
  perform d1t.issue(inv_u);
  perform d1t.as_('SA', format('select public.void_and_revise_invoice(%L, %L)', inv_u, 'Customer changed the course dates'), false, true);
  perform d1t.as_('SA', format('select public.create_quotation_revision(%L, gen_random_uuid())', q_v), false, true);
  q_w := (select s.id from public.sales_quotations s where s.parent_quotation_id = q_v order by s.revision_no desc limit 1);
  l1 := d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where commitment_id = %L and quotation_id = %L', c_v, q_v));
  u1 := d1t.acts(q_v, 'sponsorship_unlinked');
  a0 := d1t.q('select count(*) from public.audit_logs');
  r := d1t.unl('SP', c_v, q_v, 'PO replaced by the sponsor');
  perform d1t.check('D1-T8 release on a voided parent needs sales_quotations view -> 42501', r like 'err:42501:%', r);
  perform d1t.check('D1-T8 release refusal wrote nothing (voided parent set up, link row kept, no activity, no audit row)',
    q_w is not null and l1 = '1'
    and d1t.q(format('select count(*) from public.sponsorship_commitment_quotations where commitment_id = %L and quotation_id = %L', c_v, q_v)) = l1
    and d1t.acts(q_v, 'sponsorship_unlinked') = u1
    and d1t.q('select count(*) from public.audit_logs') = a0,
    coalesce(q_w::text, '<no revision>') || '/' || l1 || '/' || u1 || '/' || a0);

  ---------------------------------------------------------------- T29 / T24 (end): companies untouched, I-1 holds
  perform d1t.check('D1-T29 no company row created by any D1 call', (select count(*) from public.companies) = co0, co0::text);
  perform d1t.check('D1-T24 I-1 holds at the end of the suite', d1t.i1_violations() = 0, d1t.i1_violations()::text);
end
$suite$;
