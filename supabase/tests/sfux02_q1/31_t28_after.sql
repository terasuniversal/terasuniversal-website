-- SF-UX02 Q1 T-28 part 2: after M-Q1d v2. Every output key is compared with the stored report. The only keys allowed to
-- change are the five lead counts of D-Q1-4 (b) (GO-Q1-PR, N645-3):
--   /funnel/lead_count            -2 (both intake leads)
--   /funnel/qualified_count       -1 (the non-archived intake lead)
--   /lead_sources/4/total         -2 (the 'internal' entry)
--   /monthly_trend/<m>/leads      -2 (the month both intake leads were created in; one month only)
--   /owner_rows/<SS>/leads        -1 (the intake lead assigned to SS; the SS row stays because of its Sales lead)
-- Any other difference fails (HOLD).
\set ON_ERROR_STOP on
create function q1t.t28_num(p_k text, p_path text) returns int language sql stable as $$
  select f.val::int from q1t.flat((select report from q1t.t28 where k = p_k)) f where f.path = p_path
$$;
do $t28b$
declare
  v_changed text; v_n int; v_bad text; v_month text; v_owner text;
  c_allowed constant text := '^(/funnel/lead_count|/funnel/qualified_count|/lead_sources/4/total|/monthly_trend/[0-9]+/leads|/owner_rows/[0-9]+/leads)$';
begin
  insert into q1t.t28 values ('after', q1t.report());
  create temp table t28_diff on commit drop as
    select coalesce(b.path, a.path) as path, b.val as before_val, a.val as after_val
    from (select * from q1t.flat((select report from q1t.t28 where k = 'before'))) b
    full join (select * from q1t.flat((select report from q1t.t28 where k = 'after'))) a on a.path = b.path
    where a.val is distinct from b.val;
  select string_agg(d.path || ':' || coalesce(d.before_val, '<none>') || '->' || coalesce(d.after_val, '<none>'), ', ' order by d.path),
         count(*)
    into v_changed, v_n from t28_diff d;
  raise notice 'T28 changed keys: %', coalesce(v_changed, '<none>');
  select string_agg(d.path, ', ' order by d.path) into v_bad from t28_diff d where d.path !~ c_allowed;
  perform q1t.check('T-28 no output key outside the five allowed lead counts changed', v_bad is null, coalesce(v_bad, ''));
  perform q1t.check('T-28 exactly five output keys changed', v_n = 5, v_n || ' changed');

  perform q1t.check('T-28 funnel lead_count -2 and qualified_count -1',
    q1t.t28_num('before', '/funnel/lead_count') - q1t.t28_num('after', '/funnel/lead_count') = 2
    and q1t.t28_num('before', '/funnel/qualified_count') - q1t.t28_num('after', '/funnel/qualified_count') = 1);
  perform q1t.check('T-28 lead_sources entry 4 is internal and its total -2',
    (select report #>> '{lead_sources,3,source}' from q1t.t28 where k = 'after') = 'internal'
    and q1t.t28_num('before', '/lead_sources/4/total') - q1t.t28_num('after', '/lead_sources/4/total') = 2);
  select string_agg(d.path, ',') into v_month from t28_diff d where d.path ~ '^/monthly_trend/[0-9]+/leads$';
  perform q1t.check('T-28 one monthly_trend month leads -2',
    v_month is not null and v_month !~ ',' and q1t.t28_num('before', v_month) - q1t.t28_num('after', v_month) = 2, coalesce(v_month, '<none>'));
  select string_agg(d.path, ',') into v_owner from t28_diff d where d.path ~ '^/owner_rows/[0-9]+/leads$';
  perform q1t.check('T-28 the SS owner row leads -1 and the row stays',
    v_owner is not null and v_owner !~ ','
    and (select f.val from q1t.flat((select report from q1t.t28 where k = 'after')) f
         where f.path = regexp_replace(v_owner, '/leads$', '/owner_key')) = '"eeeeeeee-1000-4000-8000-000000000004"'
    and q1t.t28_num('before', v_owner) - q1t.t28_num('after', v_owner) = 1
    and q1t.t28_num('after', v_owner) >= 1, coalesce(v_owner, '<none>'));

  perform q1t.check('T-28 after: funnel lead_count = sum of monthly_trend leads = sum of lead_sources totals',
    (select (r #>> '{funnel,lead_count}')::int = (select sum((e ->> 'leads')::int) from jsonb_array_elements(r -> 'monthly_trend') e)
        and (r #>> '{funnel,lead_count}')::int = (select sum((e ->> 'total')::int) from jsonb_array_elements(r -> 'lead_sources') e)
     from (select report as r from q1t.t28 where k = 'after') x));
  select count(*) into v_n from q1t.flat((select report from q1t.t28 where k = 'before'));
  perform q1t.check('T-28 number of compared output keys', v_n > 50, v_n || ' keys');
end $t28b$;
