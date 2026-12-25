-- Restore, step 4b. Run on the RESTORED database, as the database owner, after the text saved in step 2 has been run.
-- It applies again everything the members deleted between the backup and the restore, then puts the ledger back.
-- It is one statement: if any part fails, nothing is changed, and it can be run again. Run twice, it changes nothing more.
--
-- Which rows are "since the backup": the saved ledger rows that the restored ledger does not hold. No time is typed in.
-- What each kind of row means here:
--   'account'                                    the account goes, with everything in it, and its sign-in.
--   'person' 'fact' 'link' 'task' 'project'
--   'request' 'photo'                            the record with that id goes (a person takes their notes, follow-ups,
--                                                history, routes, cards and photos with them).
--   'meeting'                                    the "met" history line with that id goes, and its meeting with it.
--   'unmerge'                                    a merge was undone. If the backup still holds the two as one, the undo
--                                                is applied again, so a later deletion of either one finds its record.
--   'merge'                                      NOT a deletion. A merge made since the backup is simply lost by the
--                                                restore: the two contacts are back as two. One case needs action: a
--                                                contact merged into another that the member then deleted. The member
--                                                no longer has it, so it goes. The candidates are the merges never
--                                                undone and no longer on record when step 2 ran. Each row names the
--                                                contact it went into (keep_id), and that one is followed: deleted since
--                                                (a 'person' row) means this one goes too; merged onward means the next
--                                                one is asked the same; otherwise the member still has it and it stays.
--                                                A row from before migration 13 names no contact: it goes, as it did.
do $$
declare
    r record; m record; n bigint; did text; k uuid; t timestamptz; nk uuid; nt timestamptz; fate text; hops int;
begin
    if to_regclass('cue_restore.erasures') is null or to_regclass('cue_restore.merges') is null then
        raise exception 'restore: run the text saved in step 2 first';
    end if;
    if not (select rolsuper or rolbypassrls from pg_roles where rolname = current_user) then
        raise exception 'restore: run this as the database owner; this login is held back by the row rules and would delete nothing';
    end if;
    alter table cue_restore.erasures add column if not exists keep_id uuid;   -- text saved by the step 2 file as it was before migration 13
    create table if not exists cue_restore.report(n bigserial primary key, kind text not null, record_id uuid not null, did text not null, at timestamptz not null default clock_timestamp());

    for r in select s.* from cue_restore.erasures s where not exists (select 1 from cue.erasures e where e.id = s.id) order by s.erased_at, s.id loop
        n := 0; did := null;
        case r.kind
            when 'account' then delete from cue.accounts where id = r.record_id; get diagnostics n = row_count; delete from auth.users where id = r.record_id;
            when 'person' then delete from cue.people where id = r.record_id; get diagnostics n = row_count;
            when 'fact' then delete from cue.facts where id = r.record_id; get diagnostics n = row_count;
            when 'link' then delete from cue.links where id = r.record_id; get diagnostics n = row_count;
            when 'task' then delete from cue.tasks where id = r.record_id; get diagnostics n = row_count;
            when 'project' then delete from cue.projects where id = r.record_id; get diagnostics n = row_count;
            when 'request' then delete from cue.requests where id = r.record_id; get diagnostics n = row_count;
            when 'photo' then delete from cue.photos where id = r.record_id; get diagnostics n = row_count;
            when 'meeting' then delete from cue.events where id = r.record_id and kind = 'met'; get diagnostics n = row_count;
            when 'unmerge' then
                select * into m from cue.merges where gone_id = r.record_id;
                if found then
                    perform set_config('cue.account_id', m.owner_id::text, true);
                    if cue.undo_merge(m.id) is null then raise exception 'restore: the undo of merge % could not be applied again', m.id; end if;
                    perform set_config('cue.account_id', '', true);
                    did := 'undo applied again';
                else did := 'nothing to do: the two are already separate'; end if;
            when 'merge' then did := 'not a deletion: see the end of this report';
            else raise exception 'restore: the ledger holds a kind of row this procedure does not know: %. Bring the procedure up to date first.', r.kind;
        end case;
        insert into cue_restore.report(kind, record_id, did) values (r.kind, r.record_id, coalesce(did, case when n > 0 then 'deleted again' else 'nothing to do: not in the backup' end));
    end loop;

    for r in select distinct on (s.record_id) s.record_id, s.keep_id, s.erased_at from cue_restore.erasures s
              where s.kind = 'merge' and not exists (select 1 from cue.erasures e where e.id = s.id)
                and not exists (select 1 from cue_restore.erasures u where u.kind = 'unmerge' and u.record_id = s.record_id and u.erased_at > s.erased_at)
                and not exists (select 1 from cue_restore.merges live where live.gone_id = s.record_id)
              order by s.record_id, s.erased_at desc loop
        k := r.keep_id; t := r.erased_at; hops := 0;
        fate := case when k is null then 'gone' end;
        while fate is null loop
            hops := hops + 1;
            if hops > 50 then raise exception 'restore: the merges that start at % do not come to an end', r.record_id; end if;
            if exists (select 1 from cue_restore.erasures d where d.kind = 'person' and d.record_id = k and d.erased_at > t) then
                fate := 'gone';                                                     -- the contact it went into was deleted afterwards
            else
                select s2.keep_id, s2.erased_at into nk, nt from cue_restore.erasures s2
                 where s2.kind = 'merge' and s2.record_id = k and s2.erased_at > t
                   and not exists (select 1 from cue_restore.erasures u where u.kind = 'unmerge' and u.record_id = k and u.erased_at > s2.erased_at)
                 order by s2.erased_at desc limit 1;
                if not found then fate := 'kept';                                   -- still the member's own contact
                elsif exists (select 1 from cue_restore.merges live where live.gone_id = k) then fate := 'kept';   -- merged onward, and that merge is still on record
                elsif nk is null then fate := 'gone';                               -- merged onward before the ledger said where: as before
                else k := nk; t := nt; end if;                                      -- merged onward: ask the same of the next one
            end if;
        end loop;
        n := 0;
        if fate = 'gone' then delete from cue.people where id = r.record_id; get diagnostics n = row_count; end if;
        insert into cue_restore.report(kind, record_id, did) values ('merge', r.record_id,
            case when fate = 'kept' then 'left: what it was merged into is still the member''s' when n > 0 then 'deleted: merged into a contact the member no longer has' else 'nothing to do: not in the backup' end);
    end loop;

    insert into cue.erasures(id, kind, record_id, erased_at, expires_at, keep_id)
    select id, kind, record_id, erased_at, expires_at, keep_id from cue_restore.erasures on conflict (id) do nothing;
end $$
