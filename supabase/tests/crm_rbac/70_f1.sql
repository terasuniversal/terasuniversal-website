-- Sales Timeline F1 matrix: who may write each sales_activity (timeline) entry, before (stage E) and after (stage G)
-- 20261201160000_sales_activity_insert_module_parity. Local Docker fixture only; synthetic data. Runs inside the stage
-- transaction after 10_seed.sql .. 50_m11.sql. Usage: select * from rbac_test.f1('<E|G>'); select rbac_test.f1_repro('<E|G>');
-- Each probe runs as the persona (JWT claims + SET LOCAL ROLE) in a subtransaction that is always rolled back.
-- "Flow" cases do what the app does: the entity change first, then its timeline entry, in two statements.
-- Codes: A allowed (every statement succeeds, the last affects >= 1 row) | D denied (error or 0 rows).
-- Persona order: SA LS SS MD CE FS MG RD VO NG IN OP AN
\set ON_ERROR_STOP on

-- Training Operations shape (Editor + Custom Training modules, no Sales). Code OP so it cannot collide with T1's TO.
insert into rbac_test.persona values
 ('OP', 'aaaaaaaa-0000-4000-8000-0000000000a1', 'editor', true, true,
  '{"schedules":"edit","participants":"edit","attendance":"edit","assessment":"edit","trainers":"edit","assessors":"edit","courses":"view"}', 'Training Ops shape (F1 checks)');
insert into auth.users (id, email, aud, role, raw_user_meta_data)
select uid, lower(code) || '@rbac.invalid', 'authenticated', 'authenticated', jsonb_build_object('full_name', 'RBAC ' || code)
from rbac_test.persona where code = 'OP';
alter table public.profiles disable trigger user;
update public.profiles p set role = x.role, is_active = x.active, access_control_enabled = x.acl
from rbac_test.persona x where x.uid = p.id and x.code = 'OP';
alter table public.profiles enable trigger user;
insert into public.staff_module_access (user_id, module_key, access_level)
select x.uid, m.key, m.value #>> '{}' from rbac_test.persona x, jsonb_each(x.modules) m where x.code = 'OP';

-- Synthetic Sales records (written as the fixture owner, before any persona claim).
create table rbac_test.f1ids (k text primary key, id uuid);
do $f1seed$
declare v_l1 uuid; v_o1 uuid; v_l2 uuid; v_o2 uuid; v_l3 uuid; v_o3 uuid; v_qd uuid; v_qs uuid; v_c1 uuid;
  v_sa uuid := 'aaaaaaaa-0000-4000-8000-000000000001';
begin
  perform rbac_test.claims('SA');
  v_o1 := rbac_test.new_opp('F1 Lead One');  select lead_metadata_id into v_l1 from public.sales_opportunities where id = v_o1;
  v_o2 := rbac_test.new_opp('F1 Lead Two');  select lead_metadata_id into v_l2 from public.sales_opportunities where id = v_o2;
  v_o3 := rbac_test.new_opp('F1 Lead Won');  select lead_metadata_id into v_l3 from public.sales_opportunities where id = v_o3;
  update public.sales_lead_metadata set status = 'new', qualification_changed_by = null, follow_up_at = null where id in (v_l1, v_l2);
  update public.sales_lead_metadata set status = 'won', won_at = now() where id = v_l3;
  update public.sales_opportunities set stage = 'qualified', company_id = null where id in (v_o1, v_o2);
  update public.sales_opportunities set stage = 'won', won_at = now() where id = v_o3;
  insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by) values (v_o1, 'F1 Sdn Bhd', 'draft', v_sa) returning id into v_qd;
  insert into public.sales_quotations (opportunity_id, customer_company_name, status, created_by) values (v_o1, 'F1 Sdn Bhd', 'draft', v_sa) returning id into v_qs;
  update public.sales_quotations set status = 'sent', sent_at = now() where id = v_qs;
  insert into public.companies (company_name) values ('F1 Linked Sdn Bhd') returning id into v_c1;
  insert into rbac_test.f1ids values ('L1', v_l1), ('O1', v_o1), ('L2', v_l2), ('O2', v_o2), ('L3', v_l3), ('O3', v_o3),
    ('QD', v_qd), ('QS', v_qs), ('C1', v_c1), ('SA', v_sa);
  perform set_config('request.jwt.claims', '', true);
end;
$f1seed$;
grant select on rbac_test.f1ids to anon, authenticated;

-- Replace {L1} {O1} ... with the fixture ids.
create or replace function rbac_test.f1_sql(p text) returns text language plpgsql as $$
declare r record; s text := p;
begin
  for r in select k, id from rbac_test.f1ids loop s := replace(s, '{' || r.k || '}', quote_literal(r.id::text) || '::uuid'); end loop;
  return s;
end $$;

-- Runs every statement as the persona; ok:<row count of the last statement> or err:<sqlstate>:<message>.
create or replace function rbac_test.f1_probe(p_code text, p_stmts text[]) returns text language plpgsql as $$
declare s text; n bigint := 0; v_stmts text[] := '{}';
begin
  -- ids are substituted as the fixture owner, before the role switch (the persona has no EXECUTE on rbac_test helpers)
  foreach s in array p_stmts loop v_stmts := v_stmts || rbac_test.f1_sql(s); end loop;
  begin
    perform rbac_test.claims(p_code);
    execute format('set local role %I', case p_code when 'AN' then 'anon' else 'authenticated' end);
    foreach s in array v_stmts loop
      execute s;
      get diagnostics n = row_count;
      if n = 0 then exit; end if;
    end loop;
    raise exception using errcode = 'RB000', message = n::text;
  exception
    when sqlstate 'RB000' then return 'ok:' || sqlerrm;
    when others then return 'err:' || sqlstate || ':' || left(sqlerrm, 120);
  end;
end $$;

create table rbac_test.f1_cases (id text primary key, descr text, stmts text[], pre text, post text);
-- Timeline insert template pieces.
create or replace function rbac_test.f1_ins(p_type text, p_lead text, p_opp text default 'null', p_q text default 'null', p_actor text default 'auth.uid()') returns text
language sql immutable as $$
  select format('insert into public.sales_activity (lead_metadata_id, opportunity_id, quotation_id, type, note, actor_id, metadata) values (%s, %s, %s, %L, %L, %s, %L::jsonb)',
                p_lead, p_opp, p_q, p_type, 'F1 ' || p_type, p_actor, '{}');
$$;

insert into rbac_test.f1_cases values
-- Flows the app performs (entity change, then its timeline entry). E: only Admin-level personas; G: + Sales Staff shapes.
 ('L01', 'lead status change + status_changed', array['update public.sales_lead_metadata set status = ''contacted'' where id = {L1}', rbac_test.f1_ins('status_changed', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('L02', 'lead assign + assigned', array['update public.sales_lead_metadata set assigned_to = auth.uid() where id = {L1}', rbac_test.f1_ins('assigned', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('L03', 'lead follow-up + followup_scheduled', array['update public.sales_lead_metadata set follow_up_at = now() + interval ''2 days'' where id = {L1}', rbac_test.f1_ins('followup_scheduled', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('L04', 'lead priority + priority_changed', array['update public.sales_lead_metadata set priority = ''high'' where id = {L1}', rbac_test.f1_ins('priority_changed', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('L05', 'lead qualification + qualification_changed', array['update public.sales_lead_metadata set qualification_status = ''qualified'', qualification_reason = ''other'', disqualification_reason = null, qualification_changed_at = now(), qualification_changed_by = auth.uid() where id = {L1}', rbac_test.f1_ins('qualification_changed', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('L06', 'lead temperature + temperature_changed', array['update public.sales_lead_metadata set temperature = ''warm'' where id = {L1}', rbac_test.f1_ins('temperature_changed', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('L07', 'lead lost + lost', array['update public.sales_lead_metadata set status = ''lost'', lost_reason = ''other'' where id = {L1}', rbac_test.f1_ins('lost', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('O01', 'opportunity stage + status_changed', array['update public.sales_opportunities set stage = ''negotiation'' where id = {O1}', rbac_test.f1_ins('status_changed', '{L1}', '{O1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('O02', 'opportunity assign + assigned', array['update public.sales_opportunities set assigned_to = auth.uid() where id = {O1}', rbac_test.f1_ins('assigned', '{L1}', '{O1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('O03', 'opportunity company link + company_linked', array['update public.sales_opportunities set company_id = {C1} where id = {O1}', rbac_test.f1_ins('company_linked', '{L1}', '{O1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('Q01', 'quotation sent + quotation_sent', array['update public.sales_quotations set status = ''sent'', sent_at = now() where id = {QD}', rbac_test.f1_ins('quotation_sent', '{L1}', '{O1}', '{QD}')], 'AADDDDDDDDDDD', 'AAAAADDDDDDDD'),
 ('Q02', 'draft quotation + quotation_created', array[rbac_test.f1_ins('quotation_created', '{L1}', '{O1}', '{QD}')], 'AADDDDDDDDDDD', 'AAAAADDDDDDDD'),
 ('Q03', 'draft revision + quotation_revised', array[rbac_test.f1_ins('quotation_revised', '{L1}', '{O1}', '{QD}')], 'AADDDDDDDDDDD', 'AAAAADDDDDDDD'),
-- The edit right alone (entries without a state rule, written without the change): only holders of the module edit right.
 ('P01', 'temperature_changed written directly (no state rule)', array[rbac_test.f1_ins('temperature_changed', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('P02', 'lead assigned written directly (no state rule)', array[rbac_test.f1_ins('assigned', '{L1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
 ('P03', 'opportunity assigned written directly (no state rule)', array[rbac_test.f1_ins('assigned', '{L1}', '{O1}')], 'AADDDDDDDDDDD', 'AAAADDDDDDDDD'),
-- Spoofing: an entry that does not describe the record's real state is refused after F1, for every persona.
 ('X01', 'won entry on a lead that is not won', array[rbac_test.f1_ins('won', '{L1}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X02', 'lost entry on a lead that is not lost', array[rbac_test.f1_ins('lost', '{L1}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X03', 'qualification_changed without changing the qualification', array[rbac_test.f1_ins('qualification_changed', '{L1}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X04', 'followup_scheduled with no follow-up set', array[rbac_test.f1_ins('followup_scheduled', '{L1}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X05', 'status_changed on a won lead', array[rbac_test.f1_ins('status_changed', '{L3}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X06', 'opportunity status_changed on a won opportunity', array[rbac_test.f1_ins('status_changed', '{L3}', '{O3}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X07', 'company_linked with no linked company', array[rbac_test.f1_ins('company_linked', '{L1}', '{O1}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X08', 'quotation_sent on a draft quotation', array[rbac_test.f1_ins('quotation_sent', '{L1}', '{O1}', '{QD}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X09', 'quotation_created on a sent quotation', array[rbac_test.f1_ins('quotation_created', '{L1}', '{O1}', '{QS}')], 'AADDDDDDDDDDD', 'DDDDDDDDDDDDD'),
-- Identity and context: never allowed.
 ('X10', 'actor_id of somebody else', array[rbac_test.f1_ins('note_added', '{L1}', 'null', 'null', 'gen_random_uuid()')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X11', 'opportunity of another lead', array[rbac_test.f1_ins('status_changed', '{L1}', '{O2}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X12', 'quotation of another lead', array[rbac_test.f1_ins('quotation_created', '{L2}', '{O2}', '{QD}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
-- RPC-only financial / outcome entries: never writable directly.
 ('X13', 'opportunity_won (RPC only)', array[rbac_test.f1_ins('opportunity_won', '{L1}', '{O1}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X14', 'quotation_accepted (RPC only)', array[rbac_test.f1_ins('quotation_accepted', '{L1}', '{O1}', '{QS}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X15', 'invoice_paid (RPC only)', array[rbac_test.f1_ins('invoice_paid', '{L1}', '{O1}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X16', 'payment_recorded (RPC only)', array[rbac_test.f1_ins('payment_recorded', '{L1}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X17', 'receipt_issued (RPC only)', array[rbac_test.f1_ins('receipt_issued', '{L1}', '{O1}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
 ('X18', 'contact_details_updated (RPC only)', array[rbac_test.f1_ins('contact_details_updated', '{L1}')], 'DDDDDDDDDDDDD', 'DDDDDDDDDDDDD'),
-- Unchanged rules.
 -- Role Default Editors (RD) keep the released catalog defaults for notes and tasks (unchanged by F1).
 ('U01', 'note_added (lead) unchanged', array[rbac_test.f1_ins('note_added', '{L1}')], 'AAAADDDADDDDD', 'AAAADDDADDDDD'),
 ('U02', 'company_created stays Admin + Companies Edit', array[rbac_test.f1_ins('company_created', '{L1}', '{O1}')], 'ADDDDDDDDDDDD', 'ADDDDDDDDDDDD'),
 ('U03', 'training_handoff_created stays Admin + Schedules Edit', array[rbac_test.f1_ins('training_handoff_created', '{L1}', '{O1}')], 'ADDDDDDDDDDDD', 'ADDDDDDDDDDDD'),
 ('U04', 'task_created unchanged', array[rbac_test.f1_ins('task_created', '{L1}')], 'AAAAADDADDDDD', 'AAAAADDADDDDD');

create or replace function rbac_test.f1(p_stage text) returns table (pass int, fail int) language plpgsql as $$
declare c record; codes text[] := array['SA','LS','SS','MD','CE','FS','MG','RD','VO','NG','IN','OP','AN'];
  i int; e text; got text; res text; grid text; np int := 0; nf int := 0; exp_s text;
begin
  for c in select * from rbac_test.f1_cases order by id loop
    exp_s := case when p_stage = 'G' then c.post else c.pre end; grid := '';
    for i in 1..13 loop
      e := substr(exp_s, i, 1);
      res := rbac_test.f1_probe(codes[i], c.stmts);
      got := rbac_test.classify(res);
      grid := grid || got;
      if got = e then np := np + 1; else nf := nf + 1; raise notice 'FAIL F1 % % % expected % got % (%)', p_stage, c.id, codes[i], e, got, res; end if;
    end loop;
    raise notice 'GRID F1 % % % | %', p_stage, c.id, grid, c.descr;
  end loop;
  raise notice 'TOTAL F1 % pass=% fail=%', p_stage, np, nf;
  return query select np, nf;
end $$;

-- The reported bug, end to end, as the Sales Staff persona: the change is saved; its timeline entry is refused (E) or
-- recorded (G). One subtransaction, always rolled back.
create or replace function rbac_test.f1_repro(p_stage text) returns text language plpgsql as $$
declare n_q int; n_t int; c_q text; c_t text; v_q text; n_tl int; out text;
  s_uq text := rbac_test.f1_sql('update public.sales_lead_metadata set qualification_status = ''qualified'', qualification_reason = ''other'', disqualification_reason = null, qualification_changed_at = now(), qualification_changed_by = auth.uid() where id = {L1}');
  s_iq text := rbac_test.f1_sql(rbac_test.f1_ins('qualification_changed', '{L1}'));
  s_ut text := rbac_test.f1_sql('update public.sales_lead_metadata set temperature = ''warm'' where id = {L1}');
  s_it text := rbac_test.f1_sql(rbac_test.f1_ins('temperature_changed', '{L1}'));
  s_rd text := rbac_test.f1_sql('select qualification_status || ''/'' || temperature from public.sales_lead_metadata where id = {L1}');
  s_tl text := rbac_test.f1_sql('select count(*) from public.sales_activity where lead_metadata_id = {L1} and type in (''qualification_changed'', ''temperature_changed'')');
begin
  begin
    perform rbac_test.claims('SS');
    set local role authenticated;
    execute s_uq;
    get diagnostics n_q = row_count;
    begin execute s_iq; c_q := 'recorded'; exception when others then c_q := 'refused ' || sqlstate; end;
    execute s_ut;
    get diagnostics n_t = row_count;
    begin execute s_it; c_t := 'recorded'; exception when others then c_t := 'refused ' || sqlstate; end;
    execute s_rd into v_q;
    execute s_tl into n_tl;
    out := format('qualification update rows=%s timeline=%s | temperature update rows=%s timeline=%s | saved=%s | timeline rows=%s', n_q, c_q, n_t, c_t, v_q, n_tl);
    raise exception using errcode = 'RB000', message = out;
  exception when sqlstate 'RB000' then out := sqlerrm;
  end;
  raise notice 'F1REPRO % %', p_stage, out;
  if p_stage = 'E' then
    perform rbac_test.ck('F1 repro E: Sales Staff change saved, timeline refused 42501 (the reported bug)',
      out = 'qualification update rows=1 timeline=refused 42501 | temperature update rows=1 timeline=refused 42501 | saved=qualified/warm | timeline rows=0', out);
  else
    perform rbac_test.ck('F1 repro G: Sales Staff change saved and both timeline entries recorded',
      out = 'qualification update rows=1 timeline=recorded | temperature update rows=1 timeline=recorded | saved=qualified/warm | timeline rows=2', out);
  end if;
  return out;
end $$;
