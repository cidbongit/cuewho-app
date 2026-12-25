-- One row describing schema cue: a digest per kind of object, the grants in full, and the table count.
-- Run it on any database the migrations were applied to; two databases with the same row have the same schema.
-- One exception, found by the restore drill (25 December 2026): a database restored from a logical backup (a dump
-- written out and read back in) words three CHECK constraints with fewer brackets, with the same meaning. So `cons`
-- can differ after such a restore. `cons_flat` is the same digest taken with the brackets left out: it must be equal.
with cols as (select string_agg(format('%s.%s %s/%s %s %s', c.table_name, c.column_name, c.data_type, c.udt_name, c.is_nullable, coalesce(c.column_default,'-')), E'\n' order by c.table_name, c.ordinal_position) t from information_schema.columns c where c.table_schema='cue'),
cons as (select string_agg(format('%s %s %s', conrelid::regclass, contype, pg_get_constraintdef(oid)), E'\n' order by (conrelid::regclass::text || contype::text || pg_get_constraintdef(oid)) collate "C") t from pg_constraint where connamespace='cue'::regnamespace),
cons_flat as (select string_agg(format('%s %s %s', conrelid::regclass, contype, translate(pg_get_constraintdef(oid), '()', '')), E'\n' order by (conrelid::regclass::text || contype::text || translate(pg_get_constraintdef(oid), '()', '')) collate "C") t from pg_constraint where connamespace='cue'::regnamespace),
idx as (select string_agg(indexdef, E'\n' order by indexname) t from pg_indexes where schemaname='cue'),
pol as (select string_agg(format('%s %s %s %s %s %s %s', tablename, policyname, permissive, cmd, roles::text, qual, with_check), E'\n' order by tablename, policyname) t from pg_policies where schemaname='cue'),
trg as (select string_agg(pg_get_triggerdef(oid), E'\n' order by tgname) t from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace='cue'::regnamespace)),
fn as (select string_agg(pg_get_functiondef(oid), E'\n' order by proname) t from pg_proc where pronamespace='cue'::regnamespace),
rls as (select string_agg(format('%s %s %s', relname, relrowsecurity, relforcerowsecurity), E'\n' order by relname) t from pg_class where relnamespace='cue'::regnamespace and relkind='r'),
grants as (select string_agg(format('%s:%s:%s', c.relname, coalesce(r.rolname,'PUBLIC'), a.privilege_type), ' ' order by c.relname, coalesce(r.rolname,'PUBLIC'), a.privilege_type) t from pg_class c cross join lateral aclexplode(c.relacl) a left join pg_roles r on r.oid=a.grantee where c.relnamespace='cue'::regnamespace and c.relkind='r' and a.grantee <> c.relowner),
ns as (select string_agg(format('%s:%s', coalesce(r.rolname,'PUBLIC'), a.privilege_type), ' ' order by coalesce(r.rolname,'PUBLIC'), a.privilege_type) t from pg_namespace n cross join lateral aclexplode(n.nspacl) a left join pg_roles r on r.oid=a.grantee where n.nspname='cue' and a.grantee <> n.nspowner)
select md5(cols.t) cols, md5(cons.t) cons, md5(cons_flat.t) cons_flat, md5(idx.t) idx, md5(pol.t) pol, md5(trg.t) trg, md5(fn.t) fn, md5(rls.t) rls, grants.t as table_grants, ns.t as schema_grants,
  (select count(*) from pg_tables where schemaname='cue') as tables, (select count(*) from pg_policies where schemaname='cue') as policies
from cols,cons,cons_flat,idx,pol,trg,fn,rls,grants,ns
