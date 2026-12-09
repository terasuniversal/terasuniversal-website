-- SF-UX02 Phase C M-C1 suite (void a sent quotation). Local Docker fixture only, synthetic data.
-- Runs after 10_c0_suite.sql in the same rolled-back transaction (reuses its personas and c0t helpers).
-- Every assertion states the M-C1 behaviour: on the baseline (RED) the void cases fail as expected (void_quotation
-- absent, 'void' marker unknown); after M-C1 (GREEN) all pass. Output: 'CHECK PASS|FAIL <label> (detail)'.
\set ON_ERROR_STOP on

create function c0t.c1_quote(p_status text) returns uuid language plpgsql as $$
declare v_lead uuid; v_opp uuid; v_q uuid; v_tag text := left(replace(gen_random_uuid()::text, '-', ''), 8);
begin
  perform c0t.claims('SA');
  v_lead := public.create_internal_sales_lead('C1 ' || v_tag, 'c1' || v_tag || '@c0.invalid', null, 'C1 Sdn Bhd', 'WAH', null, null, null, null);
  v_opp := public.convert_lead_to_opportunity(v_lead, 'C1 Opp ' || v_tag, current_date + 30, 100);
  v_q := public.create_quotation_with_items(v_opp, '{"valid_until":"2099-12-31"}'::jsonb, c0t.items()::jsonb, gen_random_uuid());
  if p_status <> 'draft' then perform public.mark_quotation_sent(v_q); end if;
  if p_status = 'accepted' then perform public.accept_quotation(v_q); end if;
  if p_status = 'rejected' then perform public.reject_quotation(v_q, 'C1 fixture'); end if;
  if p_status = 'superseded' then perform public.create_quotation_revision(v_q, gen_random_uuid()); end if;
  perform c0t.unclaim();
  return v_q;
end $$;

do $c1$
declare
  r text; q uuid; q2 uuid; s record; v_stage text; n_act int; n_aud int; v_aud jsonb; v_long text := repeat('x', 501);
  c_reason text := 'Customer withdrew the request';
begin
  -- R-01: a sales_quotations:edit holder voids a sent quotation (Sales and Finance TARGET_B)
  q := c0t.c1_quote('sent');
  v_stage := (select o.stage from public.sales_opportunities o join public.sales_quotations x on x.opportunity_id = o.id where x.id = q);
  r := c0t.run('SS', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  select x.status, x.cancelled_at is not null as at_set, x.cancellation_reason, (to_jsonb(x) ->> 'cancelled_by')::uuid as cancelled_by into s from public.sales_quotations x where x.id = q;
  perform c0t.check('R-01a SS voids sent quotation', r = 'rows:1' and s.status = 'cancelled' and s.at_set
    and s.cancellation_reason = c_reason and s.cancelled_by = 'cccccccc-0000-4000-8000-000000000004', r || ' status=' || coalesce(s.status, '-'));
  select count(*) into n_act from public.sales_activity where quotation_id = q and type = 'quotation_cancelled';
  perform c0t.check('R-01b one quotation_cancelled activity row', n_act = 1, 'n=' || n_act);
  select count(*), (array_agg(metadata))[1] into n_aud, v_aud from public.audit_logs where entity_type = 'sales_quotations' and entity_id = q::text and summary = 'quotation status sent -> cancelled';
  perform c0t.check('R-13 / C-8 transition audit carries reason and actor', n_aud = 1 and v_aud ->> 'cancellation_reason' = c_reason
    and v_aud ->> 'cancelled_by' = 'cccccccc-0000-4000-8000-000000000004', 'n=' || n_aud);
  perform c0t.check('R-01c opportunity stage untouched by void', (select o.stage from public.sales_opportunities o join public.sales_quotations x on x.opportunity_id = o.id where x.id = q) is not distinct from v_stage, coalesce(v_stage, '-'));
  q := c0t.c1_quote('sent');
  r := c0t.run('FT', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  perform c0t.check('R-01d Finance TARGET_B voids sent quotation', r = 'rows:1' and (select status from public.sales_quotations where id = q) = 'cancelled', r);
  -- N-10: second void of the same quotation: already_cancelled, no second activity/audit
  r := c0t.try('FT', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  perform c0t.check('N-10 void twice -> already_cancelled, no duplicate rows', r like 'err:P0001:already_cancelled%'
    and (select count(*) from public.sales_activity where quotation_id = q and type = 'quotation_cancelled') = 1
    and (select count(*) from public.audit_logs where entity_id = q::text and summary like '%-> cancelled') = 1, r);

  -- N-16: accepted quotation -> use_void_and_revise; it stays accepted
  q := c0t.c1_quote('accepted');
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  perform c0t.check('N-16a void accepted -> use_void_and_revise', r like 'err:P0001:use_void_and_revise%', r);
  perform c0t.check('N-16b accepted quotation unchanged', (select status from public.sales_quotations where id = q) = 'accepted');
  -- R-03 / N-02: draft, rejected, superseded -> invalid_transition
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, c0t.c1_quote('draft'), c_reason));
  perform c0t.check('R-03a void draft -> invalid_transition', r like 'err:P0001:invalid_transition%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, c0t.c1_quote('rejected'), c_reason));
  perform c0t.check('N-02a void rejected -> invalid_transition', r like 'err:P0001:invalid_transition%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, c0t.c1_quote('superseded'), c_reason));
  perform c0t.check('N-02b void superseded -> invalid_transition', r like 'err:P0001:invalid_transition%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, gen_random_uuid(), c_reason));
  perform c0t.check('N-02c void unknown id -> quotation_not_found', r like 'err:P0001:quotation_not_found%', r);

  -- Reason rules (10..500 after trim)
  q := c0t.c1_quote('sent');
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, q, 'too short'));
  perform c0t.check('R-01e reason under 10 chars refused', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, q, '   ' || 'short' || '      '));
  perform c0t.check('R-01f whitespace-padded short reason refused', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, q, v_long));
  perform c0t.check('R-01g reason over 500 chars refused', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, null)$s$, q));
  perform c0t.check('R-01h null reason refused', r like 'err:P0001:cancellation_reason_required%', r);
  r := c0t.try('SS', format($s$select public.void_quotation(%L, %L)$s$, q, '  ' || c_reason || '  '));
  perform c0t.check('R-01i reason is trimmed', r = 'rows:1', r);

  -- N-01 / R-12: View, Finance BASELINE (quotations view) and no-grant callers are refused before anything happens
  q := c0t.c1_quote('sent');
  r := c0t.try('VO', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  perform c0t.check('N-01a View-only refused', r like 'err:42501%', r);
  r := c0t.try('FB', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  perform c0t.check('N-01b Finance BASELINE refused', r like 'err:42501%', r);
  r := c0t.try('AD', format($s$select public.void_quotation(%L, %L)$s$, q, c_reason));
  perform c0t.check('N-01c Admin without sales_quotations edit refused', r like 'err:42501%', r);
  perform c0t.check('N-01d quotation still sent', (select status from public.sales_quotations where id = q) = 'sent');
  perform c0t.check('R-12 ACL: authenticated EXECUTE only, definer owned by postgres',
    to_regprocedure('public.void_quotation(uuid,text)') is not null
    and has_function_privilege('authenticated', to_regprocedure('public.void_quotation(uuid,text)'), 'EXECUTE')
    and not has_function_privilege('anon', to_regprocedure('public.void_quotation(uuid,text)'), 'EXECUTE')
    and not has_function_privilege('service_role', to_regprocedure('public.void_quotation(uuid,text)'), 'EXECUTE')
    and (select prosecdef and proowner::regrole::text = 'postgres' from pg_proc where oid = to_regprocedure('public.void_quotation(uuid,text)')));

  -- N-15: the 'void' marker is useless outside a definer function, and never reaches accepted or opportunities
  q := c0t.c1_quote('sent');
  perform set_config('app.sales_revenue_transition', 'void', true);
  r := c0t.try('SS', format($s$update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'direct attempt', cancelled_by = auth.uid() where id = %L$s$, q));
  perform set_config('app.sales_revenue_transition', '', true);
  perform c0t.check('N-15a authenticated + void marker direct UPDATE refused', r like 'err:42501:quotation_direct_write_forbidden%', r);
  begin
    perform c0t.claims('SA');
    perform set_config('app.sales_revenue_transition', 'void', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'maintenance attempt', cancelled_by = null where id = q;
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 50); end if;
  end;
  perform set_config('app.sales_revenue_transition', '', true); perform c0t.unclaim();
  perform c0t.check('N-12a sent -> cancelled without cancelled_by refused (definer path)', r like 'err:P0001:quotation_lifecycle_field_forbidden%', r);
  q2 := c0t.c1_quote('accepted');
  begin
    perform c0t.claims('SA');
    perform set_config('app.sales_revenue_transition', 'void', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'void on accepted', cancelled_by = auth.uid() where id = q2;
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60); end if;
  end;
  perform set_config('app.sales_revenue_transition', '', true); perform c0t.unclaim();
  perform c0t.check('N-15b void marker cannot cancel an accepted quotation', r like 'err:P0001:accepted_quotation_transition_requires_governed_rpc%', r);
  begin
    perform set_config('app.sales_revenue_transition', 'void', true);
    update public.sales_opportunities set stage = 'cancelled' where id = c0t.id('opp_p05');
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60); end if;
  end;
  perform set_config('app.sales_revenue_transition', '', true);
  perform c0t.check('N-15c void marker cannot cancel an opportunity', r like 'err:P0001:opportunity_cancellation_requires_governed_rpc%', r);
  q2 := c0t.c1_quote('draft');
  begin
    perform c0t.claims('SA');
    perform set_config('app.sales_revenue_transition', 'void', true);
    update public.sales_quotations set status = 'cancelled', cancelled_at = now(), cancellation_reason = 'draft attempt', cancelled_by = auth.uid() where id = q2;
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60); end if;
  end;
  perform set_config('app.sales_revenue_transition', '', true); perform c0t.unclaim();
  perform c0t.check('N-15d void marker cannot cancel a draft', r like 'err:P0001:quotation_%' and (select status from public.sales_quotations where id = q2) = 'draft', r);

  -- N-12: cancelled_by only moves in a transition into cancelled
  r := c0t.try('SS', format($s$update public.sales_quotations set cancelled_by = auth.uid() where id = %L$s$, q));
  perform c0t.check('N-12b authenticated direct write of cancelled_by refused', r like 'err:42501:quotation_direct_write_forbidden%', r);
  begin
    update public.sales_quotations set cancelled_by = 'cccccccc-0000-4000-8000-000000000001' where id = q;
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60); end if;
  end;
  perform c0t.check('N-12c maintenance write of cancelled_by on a sent quotation refused', r like 'err:P0001:quotation_lifecycle_field_forbidden%', r);
  q := (select x.id from public.sales_quotations x where x.status = 'cancelled' and to_jsonb(x) ->> 'cancelled_by' is not null limit 1);
  begin
    update public.sales_quotations set cancelled_by = 'cccccccc-0000-4000-8000-000000000001' where id = q;
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60); end if;
  end;
  perform c0t.check('N-12d cancelled_by on a cancelled quotation is immutable', r like 'err:P0001:%', r);
  begin
    insert into public.sales_quotations (opportunity_id, status, created_by, cancelled_by)
    values (c0t.id('opp_p05'), 'draft', 'cccccccc-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001');
    r := 'rows:1'; raise exception 'c1_undo';
  exception when others then if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60); end if;
  end;
  perform c0t.check('N-12e new quotation cannot carry cancelled_by', r like 'err:P0001:quotation_lifecycle_field_forbidden%', r);

  -- Unchanged neighbours: reject/accept/revision still work; the reverse path (accepted -> cancelled) still works.
  q := c0t.c1_quote('sent');
  r := c0t.try('SS', format($s$select public.reject_quotation(%L, 'C1 neighbour')$s$, q));
  perform c0t.check('REG-a reject_quotation unchanged', r = 'rows:1', r);
  r := c0t.try('SS', format($s$select public.accept_quotation(%L)$s$, q));
  perform c0t.check('REG-b accept_quotation unchanged', r = 'rows:1', r);
  q2 := c0t.c1_quote('accepted');
  begin
    perform c0t.claims('SA');
    perform public.reverse_won_opportunity((select opportunity_id from public.sales_quotations where id = q2), 'C1 reverse regression');
    r := 'ok'; raise exception 'c1_undo';
  exception when others then
    if sqlerrm <> 'c1_undo' then r := 'err:' || sqlstate || ':' || left(sqlerrm, 60);
    else r := 'ok'; end if;
  end;
  perform c0t.unclaim();
  perform c0t.check('REG-c reverse_won_opportunity (accepted -> cancelled, no cancelled_by yet) unchanged', r = 'ok', r);
end $c1$;
