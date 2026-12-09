-- SF-UX02 Phase C M-C3a: schema for void & revise (D-C-1, D-C-4, D-C-5 (a); package v1 §C M-C3a, addendum §383 C-7).
-- Approval: OWNER-CRM-GO-C-LOCAL-v2-20261209. LOCAL FILE ONLY until separate GO-Git/Staging/Prod. Schema only: the
-- functions that write these columns arrive in M-C3b, and M-C3b protects them. Ship M-C3a and M-C3b in the same window;
-- M-C3b refuses to install if either column was written in between.
--  1. invoices.replaces_invoice_id: the replacement invoice points at the invoice that void & revise cancelled. The
--     partial unique index allows one replacement per original and covers the FK (§13). invoices.quotation_id stays
--     UNIQUE (D-C-4): every invoice is still 1:1 with one quotation version.
--  2. sales_quotations.void_and_revise_invoice_id: the durable C-7 marker. Set only on the accepted quotation that void &
--     revise cancels, to the invoice cancelled with it. Accepting a revision in a won opportunity and linking the
--     replacement invoice read this id, never the reason text. A quotation voided by void_quotation (sent -> cancelled)
--     never carries it (N-13, N-14).
-- Rollback: none needed for data (forward-only; no DROP). M-C3b's rollback restores the functions.

set local lock_timeout = '15s';

alter table public.invoices add column if not exists replaces_invoice_id uuid references public.invoices(id);
create unique index if not exists uq_invoices_replaces_invoice_id on public.invoices (replaces_invoice_id)
  where replaces_invoice_id is not null;

alter table public.sales_quotations add column if not exists void_and_revise_invoice_id uuid references public.invoices(id);
create index if not exists idx_sales_quotations_void_and_revise_invoice_id on public.sales_quotations (void_and_revise_invoice_id)
  where void_and_revise_invoice_id is not null;

do $c3a_post$
begin
  if to_regclass('public.uq_invoices_replaces_invoice_id') is null
     or to_regclass('public.idx_sales_quotations_void_and_revise_invoice_id') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'invoices' and column_name = 'replaces_invoice_id')
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'sales_quotations' and column_name = 'void_and_revise_invoice_id')
     or not exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'invoices'
                    and indexdef ilike 'create unique index % (quotation_id)')
     or not (select indisunique from pg_index where indexrelid = 'public.uq_invoices_replaces_invoice_id'::regclass) then
    raise exception 'c3a_postcondition_failed: schema not as designed - rolled back' using errcode = 'P0001';
  end if;
end;
$c3a_post$;
