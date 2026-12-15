-- SF-UX02 D1: B2 issue-snapshot parity. M-D1c re-pins app.snapshot_invoice_issue(); every invoice column the B2 trigger
-- wrote before must come out identical, with and without D1, for each Document Settings shape. Runs after 10_seed.sql in
-- a rolled-back transaction; run.sh compares the PARITY lines of both runs (no repo suite covered the B2 trigger).
-- Volatile values (ids, numbers, timestamps, salts) are normalised; sponsorship_snapshot (new in D1c) is excluded.
\set ON_ERROR_STOP on
create function d1t.issue_shape(p_label text) returns void language plpgsql as $$
declare d jsonb; v jsonb;
begin
  d := d1t.deal(true, true);
  perform d1t.issue((d ->> 'inv')::uuid);
  select to_jsonb(i) - array['id', 'invoice_no', 'quotation_id', 'opportunity_id', 'created_at', 'updated_at', 'issued_at',
                             'created_by', 'updated_by', 'issued_by', 'sponsorship_snapshot', 'lead_metadata_id']
    into v from public.invoices i where i.id = (d ->> 'inv')::uuid;
  raise notice 'PARITY % %', p_label,
    regexp_replace(regexp_replace(regexp_replace(v::text,
      '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'U', 'g'),
      '[0-9]{4}-[0-9]{2}-[0-9]{2}[T ][0-9:.+]+', 'T', 'g'),
      '"[A-Z]{2,5}-[0-9]{4,}-[0-9A-Z-]+"|[Dd]1 ?[0-9a-f]{8}', 'N', 'g');
end $$;

select d1t.issue_shape('P1 no settings version');
select d1t.keep('SA', $s$select public.save_document_settings_version(0, 30, 'D1 parity QT terms', 14, 'D1 parity payment terms',
  '[]'::jsonb, false, 'D1 parity version two')::text$s$) like 'val:%' as p2_saved \gset
\echo PARITY P2 saved :p2_saved
select d1t.issue_shape('P2 version without bank accounts');
select d1t.keep('SA', $s$select public.save_document_settings_version(1, 45, 'D1 parity QT terms 3', 21, 'D1 parity payment terms 3',
  '[{"bank_code":"maybank","bank_label":"Maybank","account_holder":"D1 Parity Sdn Bhd","account_number":"111122223333","show_on_payable":true,"qr_account_attested":true},
    {"bank_code":"cimb","bank_label":"CIMB","account_holder":"D1 Parity Sdn Bhd","account_number":"444455556666","show_on_payable":true,"qr_account_attested":false}]'::jsonb,
  true, 'D1 parity version three')::text$s$) like 'val:%' as p3_saved \gset
\echo PARITY P3 saved :p3_saved
select d1t.issue_shape('P3 attested, two accounts, Maybank QR');
select d1t.keep('SA', $s$select public.save_document_settings_version(2, 45, 'D1 parity QT terms 4', 21, 'D1 parity payment terms 4',
  '[{"bank_code":"maybank","bank_label":"Maybank","account_holder":"D1 Parity Sdn Bhd","keep_current":true,"show_on_payable":false,"qr_account_attested":false}]'::jsonb,
  true, 'D1 parity version four')::text$s$) like 'val:%' as p4_saved \gset
\echo PARITY P4 saved :p4_saved
select d1t.issue_shape('P4 attested, one account hidden on payable');
