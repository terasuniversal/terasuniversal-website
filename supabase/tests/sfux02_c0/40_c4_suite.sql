-- SF-UX02 Phase C C4 suite (paid / partially paid protection; no logic change). Local Docker fixture only, synthetic data.
-- Runs after 10_c0, 20_c1 and 30_c2 in the same rolled-back transaction (reuses c0t personas and the c2_* helpers).
-- C4 must give the SAME result with and without M-C2: every label here passes on both. K-01 (void vs payment, both
-- orders) is in run_c2.sh. N-07 proper (the replacement RPC) arrives with C3 / Wave 2; in Wave 1 N-07w covers every
-- existing path that could undo or replace an invoice that has a successful payment. Output: 'CHECK PASS|FAIL <label>'.
\set ON_ERROR_STOP on

do $c4$
declare
  r text; inv uuid; q uuid; o uuid; j jsonb; c_reason text := 'C4 paid-protection probe';
  p record;
begin
  -- Paid states built through the real RPCs: partially_paid (RM40 of RM100) and paid (RM100).
  for p in select * from (values ('partially_paid', 40::numeric), ('paid', 100::numeric)) v(state, amount) loop
    inv := c0t.c2_invoice(true); perform c0t.c2_pay(inv, p.amount);
    q := (select quotation_id from public.invoices where id = inv); o := (select opportunity_id from public.invoices where id = inv);
    perform set_config('app.invoice_trusted_write', '', true);
    j := c0t.c2_row(inv);
    perform c0t.check('C4-0 fixture ' || p.state, j ->> 'status' = p.state and (j ->> 'paid')::numeric = p.amount, j::text);

    -- R-05: no persona can void it, whatever the reason
    foreach r in array array['IA', 'SA', 'FB'] loop
      perform c0t.check('C4-R05 ' || p.state || ' void by ' || r || ' -> cannot_cancel_invoice_with_payments',
        c0t.try(r, c0t.c2_cancel(inv, c_reason)) like 'err:P0001:cannot_cancel_invoice_with_payments%');
    end loop;
    perform c0t.check('C4-R05 ' || p.state || ' void with no reason still refused for the payment first',
      c0t.try('IA', c0t.c2_cancel(inv, null)) like 'err:P0001:cannot_cancel_invoice_with_payments%');

    -- N-07w: no existing path undoes or replaces it
    r := c0t.try('SA', format($s$select public.reverse_won_opportunity(%L, %L)$s$, o, c_reason));
    perform c0t.check('C4-N07w-a ' || p.state || ' reverse_won_opportunity not executable by authenticated', r like 'err:42501:%', r);
    perform c0t.claims('SA');
    r := c0t.pg(format($s$select public.reverse_won_opportunity(%L, %L)$s$, o, c_reason));
    perform c0t.unclaim();
    perform c0t.check('C4-N07w-a2 ' || p.state || ' reverse_won_opportunity (owner path, Super Admin claims) refused on the downstream dependency', r like 'err:P0001:%dependency_exists%', r);
    r := c0t.try('SA', format($s$select public.create_invoice_from_quotation(%L)$s$, q));
    perform c0t.check('C4-N07w-b ' || p.state || ' second invoice from the same quotation refused', r like 'err:%', r);
    r := c0t.try('SA', format($s$select public.create_quotation_revision(%L, gen_random_uuid())$s$, q));
    perform c0t.check('C4-N07w-c ' || p.state || ' revision attempt leaves the quotation accepted and the invoice linked',
      (select status from public.sales_quotations where id = q) = 'accepted' and (select quotation_id from public.invoices where id = inv) = q, r);
    r := c0t.try('IA', format($s$update public.invoices set status = 'cancelled' where id = %L$s$, inv));
    perform c0t.check('C4-N07w-d ' || p.state || ' direct status write refused', r like 'err:%' or r = 'rows:0', r);

    j := c0t.c2_row(inv);
    perform c0t.check('C4-1 ' || p.state || ' invoice unchanged after every attempt', j ->> 'status' = p.state and (j ->> 'paid')::numeric = p.amount
      and j ->> 'reason' is null and not (j ->> 'at')::boolean, j::text);
  end loop;

  perform c0t.check('C4-INV no cancelled invoice carries a payment', not exists (select 1 from public.invoices where status = 'cancelled' and amount_paid > 0));
  perform c0t.check('C4-INV no successful payment on a cancelled invoice', not exists (select 1 from public.invoice_payments ip join public.invoices i on i.id = ip.invoice_id
    where i.status = 'cancelled' and ip.status = 'successful'));
end $c4$;
