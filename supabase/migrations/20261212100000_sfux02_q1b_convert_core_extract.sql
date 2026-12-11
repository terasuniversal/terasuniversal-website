-- SF-UX02 Q1 M-Q1b (Q1 L-1 v1.1 83fbfdc1 §3 L1-A, §4.1(1); readiness v1.1 6e589aab §2.1, §11 QC-5). One logical change:
-- the body of convert_lead_to_opportunity_unguarded moves, unchanged except for its single M-05 gate block, into a new
-- private convert_lead_to_opportunity_core; _unguarded keeps that gate and then returns the core's result. Sales
-- behaviour through convert_lead_to_opportunity and _unguarded is unchanged: same gate, same statements, same order.
-- The core has no gate and no EXECUTE for any client role; it exists so that create_finance_quotation_intake (M-Q1c)
-- can convert the lead it has just created itself in the same transaction, without granting Finance sales_leads or
-- sales_opportunities. M-05 pattern: the pre-state is pinned (md5(pg_get_functiondef) 170b936e, equal locally, on
-- Staging and on Production, O-1), the gate block must occur exactly once, owner/SECURITY DEFINER/search_path/ACL of
-- _unguarded are preserved, and every postcondition is checked before commit. Re-running is a no-op.
-- Rollback: docs/security/crm-rbac/20261212100000_sfux02_q1b_convert_core_extract.rollback.sql (refused while any
-- function other than _unguarded calls the core, i.e. roll back M-Q1c first).

set local lock_timeout = '5s';

do $q1b$
declare
  c_sig constant text := 'public.convert_lead_to_opportunity_unguarded(uuid,text,date,numeric)';
  c_core_sig constant text := 'public.convert_lead_to_opportunity_core(uuid,text,date,numeric)';
  c_pre_md5 constant text := '170b936ebceecabb0fcd7f4add065bc6';
  c_gate constant text := E'  if not (app.can_module(''sales_leads'', ''edit'') and app.can_module(''sales_opportunities'', ''edit'')) then\n'
                          || E'    raise exception ''forbidden'' using errcode = ''42501'';\n'
                          || E'  end if;\n\n';
  c_new_body constant text := E'\nbegin\n'
                              || E'  if not (app.can_module(''sales_leads'', ''edit'') and app.can_module(''sales_opportunities'', ''edit'')) then\n'
                              || E'    raise exception ''forbidden'' using errcode = ''42501'';\n'
                              || E'  end if;\n'
                              || E'  return public.convert_lead_to_opportunity_core(p_lead_metadata_id, p_title, p_expected_close_date, p_estimated_value);\n'
                              || E'end;\n';
  c_name_old constant text := 'FUNCTION public.convert_lead_to_opportunity_unguarded(';
  c_name_new constant text := 'FUNCTION public.convert_lead_to_opportunity_core(';
  c_path_old constant text := E' SET search_path TO ''public''\n';
  c_path_new constant text := E' SET search_path TO ''''\n';
  v_oid oid := to_regprocedure(c_sig);
  v_src text; v_def text; v_acl text; v_cfg text; v_core_def text; v_core_src text;
begin
  if v_oid is null then
    raise exception 'q1b_precondition_failed: % does not exist - nothing changed', c_sig using errcode = 'P0001';
  end if;
  select p.prosrc, coalesce(p.proacl::text, ''), coalesce(array_to_string(p.proconfig, ';'), '')
    into v_src, v_acl, v_cfg from pg_proc p where p.oid = v_oid;

  if to_regprocedure(c_core_sig) is not null then
    if replace(v_src, chr(13), '') = c_new_body then
      raise notice 'q1b: already applied - nothing changed';
      return;
    end if;
    raise exception 'q1b_precondition_failed: core exists but % is not the M-Q1b post-state - nothing changed', c_sig using errcode = 'P0001';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname = 'convert_lead_to_opportunity_core') then
    raise exception 'q1b_precondition_failed: unexpected convert_lead_to_opportunity_core overload - nothing changed' using errcode = 'P0001';
  end if;
  if md5(pg_get_functiondef(v_oid)) <> c_pre_md5 then
    raise exception 'q1b_precondition_failed: % is not the reviewed pre-state (O-1 170b936e) - nothing changed', c_sig using errcode = 'P0001';
  end if;
  if (length(v_src) - length(replace(v_src, c_gate, ''))) / length(c_gate) <> 1 then
    raise exception 'q1b_precondition_failed: gate block must occur exactly once - nothing changed' using errcode = 'P0001';
  end if;
  if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' from pg_proc p where p.oid = v_oid)
     or v_cfg <> 'search_path=public' or v_acl <> '{postgres=X/postgres}' then
    raise exception 'q1b_precondition_failed: % owner/definer/search_path/ACL differ from the reviewed pre-state', c_sig using errcode = 'P0001';
  end if;

  -- 1. The core: the same definition with the new name, without the gate block, search_path ''.
  v_def := pg_get_functiondef(v_oid);
  if (length(v_def) - length(replace(v_def, c_name_old, ''))) / length(c_name_old) <> 1
     or (length(v_def) - length(replace(v_def, c_path_old, ''))) / length(c_path_old) <> 1 then
    raise exception 'q1b_precondition_failed: unexpected definition header - nothing changed' using errcode = 'P0001';
  end if;
  v_core_def := replace(replace(replace(v_def, c_name_old, c_name_new), c_path_old, c_path_new), c_gate, '');
  execute v_core_def;
  execute format('alter function %s owner to postgres', c_core_sig);
  execute format('revoke all on function %s from public, anon, authenticated, service_role', c_core_sig);

  -- 2. _unguarded: same header, owner, SECURITY DEFINER, search_path and ACL; body = gate, then the core.
  execute replace(v_def, v_src, c_new_body);

  -- Postconditions.
  select p.prosrc into v_core_src from pg_proc p where p.oid = to_regprocedure(c_core_sig);
  if v_core_src is distinct from replace(v_src, c_gate, '') then
    raise exception 'q1b_postcondition_failed: core body is not the pre-state body minus the gate block' using errcode = 'P0001';
  end if;
  if not (select p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres' and p.proconfig = array['search_path=""']
                 and coalesce(p.proacl::text, '') = '{postgres=X/postgres}'
          from pg_proc p where p.oid = to_regprocedure(c_core_sig)) then
    raise exception 'q1b_postcondition_failed: core owner/definer/search_path/ACL' using errcode = 'P0001';
  end if;
  if not (select replace(p.prosrc, chr(13), '') = c_new_body and p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
                 and coalesce(array_to_string(p.proconfig, ';'), '') = v_cfg and coalesce(p.proacl::text, '') = v_acl
          from pg_proc p where p.oid = v_oid) then
    raise exception 'q1b_postcondition_failed: % body/owner/definer/search_path/ACL', c_sig using errcode = 'P0001';
  end if;
  if (select array_agg(p.oid::regprocedure::text order by 1) from pg_proc p
      where p.prosrc like '%convert_lead_to_opportunity_core(%' and p.oid <> to_regprocedure(c_core_sig))
     is distinct from array[c_sig::regprocedure::text] then
    raise exception 'q1b_postcondition_failed: the core must have exactly one caller (_unguarded)' using errcode = 'P0001';
  end if;
end;
$q1b$;
