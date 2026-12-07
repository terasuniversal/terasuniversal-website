-- Rollback of 20261207110000_sfux02_b1_m2_document_attribution (SF-UX02 B1-M2).
-- Removes the two attribution triggers per table and their two functions. Run as ONE transaction as postgres, AFTER the
-- application rollback (the B1 app selects prepared_by_name_snapshot) and BEFORE the B1-M1 rollback.
-- The prepared_by_name_snapshot columns are deliberately KEPT: dropping them destroys the frozen names and needs a
-- backup and explicit Owner sign-off (CLAUDE.md §11 rule 5). The pre-B1 app ignores the columns. Re-applying B1-M2
-- after this rollback requires that separate, approved column-drop step first (M2's precondition refuses otherwise).
-- app.guard_quotation_lifecycle and app.enforce_invoice_financial_immutability were never changed by M2 and are not
-- touched here.
set local lock_timeout = '5s';

do $b1m2_rb$
begin
  if to_regprocedure('app.stamp_document_creator()') is null
     or to_regprocedure('app.guard_document_attribution()') is null
     or (select count(*) from pg_trigger t where not t.tgisinternal
           and t.tgname in ('trg_stamp_document_creator', 'trg_guard_document_attribution')
           and t.tgrelid in ('public.sales_quotations'::regclass, 'public.invoices'::regclass, 'public.receipts'::regclass)) <> 6 then
    raise exception 'b1_m2_rollback_refused: the B1-M2 objects are not all in place - nothing changed' using errcode = 'P0001';
  end if;
end;
$b1m2_rb$;

drop trigger trg_stamp_document_creator on public.sales_quotations;
drop trigger trg_stamp_document_creator on public.invoices;
drop trigger trg_stamp_document_creator on public.receipts;
drop trigger trg_guard_document_attribution on public.sales_quotations;
drop trigger trg_guard_document_attribution on public.invoices;
drop trigger trg_guard_document_attribution on public.receipts;
drop function app.stamp_document_creator();
drop function app.guard_document_attribution();

do $b1m2_rb_post$
begin
  if to_regprocedure('app.stamp_document_creator()') is not null
     or to_regprocedure('app.guard_document_attribution()') is not null
     or exists (select 1 from pg_trigger t where not t.tgisinternal
                  and t.tgname in ('trg_stamp_document_creator', 'trg_guard_document_attribution'))
     or md5(pg_get_functiondef('app.enforce_invoice_financial_immutability()'::regprocedure)) <> 'ea3ecd03a2e7c23719cfa04f2224daa7'
     or md5(pg_get_functiondef('app.guard_quotation_lifecycle()'::regprocedure)) <> 'c01b4557414f7e80c974b862e31805bd' then
    raise exception 'b1_m2_rollback_postcondition_failed' using errcode = 'P0001';
  end if;
end;
$b1m2_rb_post$;

-- OPTIONAL, separate approval only (backup of the three columns first, explicit Owner sign-off):
-- alter table public.sales_quotations drop column prepared_by_name_snapshot;
-- alter table public.invoices drop column prepared_by_name_snapshot;
-- alter table public.receipts drop column prepared_by_name_snapshot;
