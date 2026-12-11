-- SF-UX02 Q1 T-28 part 2: after M-Q1d. Every output key is compared with the stored report; the only keys allowed to
-- change are funnel.lead_count (-2: both intake leads) and funnel.qualified_count (-1: the non-archived intake lead).
-- Any other difference fails (N639-1: HOLD).
\set ON_ERROR_STOP on
do $t28b$
declare v_changed text; v_n int; v_same boolean;
begin
  insert into q1t.t28 values ('after', q1t.report());
  select string_agg(coalesce(b.path, a.path) || ':' || coalesce(b.val, '<none>') || '->' || coalesce(a.val, '<none>'), ', ' order by coalesce(b.path, a.path)),
         count(*)
    into v_changed, v_n
  from (select * from q1t.flat((select report from q1t.t28 where k = 'before'))) b
  full join (select * from q1t.flat((select report from q1t.t28 where k = 'after'))) a on a.path = b.path
  where a.val is distinct from b.val;
  raise notice 'T28 changed keys: %', coalesce(v_changed, '<none>');
  perform q1t.check('T-28 exactly two output keys changed (funnel/lead_count, funnel/qualified_count)',
    v_n = 2 and v_changed ~ '^/funnel/lead_count:\d+->\d+, /funnel/qualified_count:\d+->\d+$', coalesce(v_changed, '<none>'));
  perform q1t.check('T-28 lead_count -2 and qualified_count -1',
    ((select report #>> '{funnel,lead_count}' from q1t.t28 where k = 'before')::int - (select report #>> '{funnel,lead_count}' from q1t.t28 where k = 'after')::int) = 2
    and ((select report #>> '{funnel,qualified_count}' from q1t.t28 where k = 'before')::int - (select report #>> '{funnel,qualified_count}' from q1t.t28 where k = 'after')::int) = 1);
  select count(*) into v_n from q1t.flat((select report from q1t.t28 where k = 'before'));
  perform q1t.check('T-28 number of compared output keys', v_n > 50, v_n || ' keys');
end $t28b$;