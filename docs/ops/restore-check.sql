-- Restore, step 5. Run on the restored database after the replay. It must return NO rows.
-- Each row it returns is something the ledger says a member deleted that still exists.
-- Rows of kind 'merge' and 'unmerge' are not deletions and are not checked here.
select e.kind, e.record_id, e.erased_at from cue.erasures e
 where (e.kind = 'person' and exists (select 1 from cue.people x where x.id = e.record_id))
    or (e.kind = 'fact' and exists (select 1 from cue.facts x where x.id = e.record_id))
    or (e.kind = 'link' and exists (select 1 from cue.links x where x.id = e.record_id))
    or (e.kind = 'task' and exists (select 1 from cue.tasks x where x.id = e.record_id))
    or (e.kind = 'project' and exists (select 1 from cue.projects x where x.id = e.record_id))
    or (e.kind = 'request' and exists (select 1 from cue.requests x where x.id = e.record_id))
    or (e.kind = 'photo' and exists (select 1 from cue.photos x where x.id = e.record_id))
    or (e.kind = 'meeting' and exists (select 1 from cue.events x where x.id = e.record_id and x.kind = 'met'))
    or (e.kind = 'account' and (exists (select 1 from cue.accounts x where x.id = e.record_id) or exists (select 1 from auth.users x where x.id = e.record_id)))
 order by e.erased_at
