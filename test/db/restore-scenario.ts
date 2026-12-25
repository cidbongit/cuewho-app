// The restore rehearsal's story, used twice: by the automated test (an in-process database) and by the drill on a real
// PostgreSQL with a real backup file (tools/restore-drill.ts). Two invented members and invented contacts.
export const A = '00000000-0000-4000-8000-0000000000a1', B = '00000000-0000-4000-8000-0000000000b1'
export type Run = {
  /** As the database owner. */ owner(text: string, params?: unknown[]): Promise<any[]>
  /** As the service, signed in as one member. */ as(acc: string, text: string, params?: unknown[]): Promise<any[]>
}
const uuid = () => crypto.randomUUID(), pause = () => new Promise(r => setTimeout(r, 8))   // each step gets its own moment in the ledger

export function story(run: Run) {
  const { owner, as } = run
  const person = async (acc: string, name: string) => { const id = uuid(); await as(acc, `insert into people(id, owner_id, display_name, notice_ref) values($1::uuid, $2::uuid, $3, 'n')`, [id, acc, name]); return id }
  const fact = async (acc: string, pid: string, body: string) => { const id = uuid(); await as(acc, `insert into facts(id, owner_id, person_id, kind, body, source_kind, provenance) values($1::uuid,$2::uuid,$3::uuid,'note',$4,'typed','entered')`, [id, acc, pid, body]); return id }
  const meeting = async (acc: string, pid: string) => { const id = uuid(); await as(acc, `insert into events(id, owner_id, person_id, kind, happened_at) values($1::uuid,$2::uuid,$3::uuid,'met',now())`, [id, acc, pid]); await as(acc, `insert into meetings(id, owner_id, event) values($1::uuid,$2::uuid,'Launch')`, [id, acc]); return id }
  const photo = async (acc: string, pid: string) => { const id = uuid(); await as(acc, `insert into photos(id, owner_id, kind, person_id, jpeg, bytes, width, height, notice_version, consented_at) values($1::uuid,$2::uuid,'contact',$3::uuid, decode('ffd8ff','hex') || decode(repeat('00', 5),'hex'), 8, 320, 320, 'n', now())`, [id, acc, pid]); return id }
  const erase = async (acc: string, kind: string, id: string) => { await pause(); await as(acc, 'select cue.erase_record($1, $2::uuid)', [kind, id]) }
  const merge = async (acc: string, keep: string, gone: string) => {
    await pause()
    const v = async (id: string) => Number((await owner('select version from cue.people where id = $1', [id]))[0].version)
    return (await as(acc, 'select cue.merge_people($1::uuid, $2::uuid, $3::bigint, $4::bigint, $5::text::jsonb, $6::text::jsonb) as r', [keep, gone, await v(keep), await v(gone), '{}', '[]']))[0].r.merge as string
  }
  const undo = async (acc: string, mid: string) => { await pause(); await as(acc, 'select cue.undo_merge($1::uuid)', [mid]) }
  const there = async (table: string, id: string) => (await owner(`select 1 from cue.${table} where id = $1`, [id])).length === 1

  return {
    /** What exists when the backup is taken. */
    async before() {
      for (const [id, name] of [[A, 'Founder A'], [B, 'Founder B']]) await owner(`insert into cue.accounts(id,subject_key,display_name,notice_version,accepted_at,status,photos) values($1::uuid,$1::text,$2,'n',now(),'active',true)`, [id, name])
      const i: Record<string, string> = {}
      i.stay = await person(A, 'Stays Untouched'); i.stayFact = await fact(A, i.stay, 'kept note')
      i.oldGone = await person(A, 'Deleted Before The Backup'); await erase(A, 'person', i.oldGone)
      i.del = await person(A, 'Deleted After'); i.delFact = await fact(A, i.del, 'goes with the person')
      i.half = await person(A, 'Keeps One Note'); i.halfKept = await fact(A, i.half, 'this note stays'); i.halfGone = await fact(A, i.half, 'this note is deleted after')
      i.k1 = await person(A, 'Kept Then Deleted'); i.g1 = await person(A, 'Merged Into The Deleted One'); i.g1Fact = await fact(A, i.g1, 'deleted with the contact it was merged into')
      i.k2 = await person(A, 'Kept Two'); i.g2 = await person(A, 'Only Merged, Never Deleted'); i.g2Fact = await fact(A, i.g2, 'the member still has this')
      i.k3 = await person(A, 'Kept Three'); i.k3Fact = await fact(A, i.k3, 'kept three own note'); i.g3 = await person(A, 'Merged Before The Backup'); i.g3Fact = await fact(A, i.g3, 'unmerged then deleted after the backup')
      i.k3Photo = await photo(A, i.k3); i.g3Photo = await photo(A, i.g3)                       // each has a photo: the merge sets the second aside
      i.m3 = await merge(A, i.k3, i.g3)                                                        // merged before the backup: the backup holds them as one
      i.k4 = await person(A, 'Kept Four'); i.g4 = await person(A, 'Merged And Unmerged')
      i.meetOn = await person(A, 'Has Meetings'); i.meetGone = await meeting(A, i.meetOn); i.meetKept = await meeting(A, i.meetOn)
      i.photoOn = await person(A, 'Has A Photo'); i.photoGone = await photo(A, i.photoOn)
      // three chains of two merges each, all made after the backup (tidy-up, 25 December)
      i.c1 = await person(A, 'Chain First'); i.c1Fact = await fact(A, i.c1, 'still the member’s, inside the third'); i.c2 = await person(A, 'Chain Second'); i.c3 = await person(A, 'Chain Third')
      i.d1 = await person(A, 'Chain To A Deleted One'); i.d1Fact = await fact(A, i.d1, 'deleted with the third'); i.d2 = await person(A, 'Chain Middle'); i.d3 = await person(A, 'Chain End, Deleted')
      i.e1 = await person(A, 'Chain Then Undone'); i.e1Fact = await fact(A, i.e1, 'still the member’s, inside the second'); i.e2 = await person(A, 'Chain Undone Middle'); i.e3 = await person(A, 'Chain Undone End')
      i.bPerson = await person(B, 'Belongs To B'); i.bFact = await fact(B, i.bPerson, 'B note')
      return i
    },
    /** What the members do after the backup, before something goes wrong. */
    async after(i: Record<string, string>) {
      await erase(A, 'person', i.del)
      await erase(A, 'fact', i.halfGone)
      await merge(A, i.k1, i.g1); await erase(A, 'person', i.k1)                               // merged, then the kept contact deleted: both are gone for the member
      await merge(A, i.k2, i.g2)                                                               // merged and left merged
      await undo(A, i.m3); await erase(A, 'person', i.g3)                                      // the old merge undone, then that contact deleted
      const m4 = await merge(A, i.k4, i.g4); await undo(A, m4)                                 // merged and undone: nothing in the end
      await erase(A, 'meeting', i.meetGone); await erase(A, 'photo', i.photoGone)
      await merge(A, i.c2, i.c1); await merge(A, i.c3, i.c2)                                   // merged onward, nothing deleted: the member still has all of it
      await merge(A, i.d2, i.d1); await merge(A, i.d3, i.d2); await erase(A, 'person', i.d3)   // merged onward, then the last one deleted: all gone
      await merge(A, i.e2, i.e1); const me = await merge(A, i.e3, i.e2); await undo(A, me)     // merged onward, the second merge undone: nothing deleted
      i.late = await person(A, 'Added After The Backup')                                       // lost by any restore: said in step 7
      await pause(); await as(B, 'select cue.erase_account()')                                 // a member deletes their account
    },
    /** The state of the database, one plain fact per line. */
    async facts(i: Record<string, string>) {
      const f: Record<string, boolean> = {}
      f['an untouched contact and its note are there'] = await there('people', i.stay) && await there('facts', i.stayFact)
      f['a contact deleted before the backup is not there'] = !await there('people', i.oldGone)
      f['a contact deleted after the backup, and its note, are not there'] = !await there('people', i.del) && !await there('facts', i.delFact)
      f['a note deleted after the backup is not there; its contact and the other note are'] = !await there('facts', i.halfGone) && await there('people', i.half) && await there('facts', i.halfKept)
      f['a contact merged into one that was then deleted is not there, nor its note'] = !await there('people', i.k1) && !await there('people', i.g1) && !await there('facts', i.g1Fact)
      f['a contact that was only merged, never deleted, is there with its note'] = await there('people', i.k2) && await there('people', i.g2) && await there('facts', i.g2Fact)
      f['a contact unmerged and then deleted after the backup is not there, nor its note; the one it was merged into is, with its own note'] = !await there('people', i.g3) && !await there('facts', i.g3Fact) && await there('people', i.k3) && await there('facts', i.k3Fact)
      f['the photo a merge had set aside went with that contact; the kept contact’s photo is there, on it'] = !await there('photos', i.g3Photo) && (await owner('select 1 from cue.photos where id = $1 and person_id = $2', [i.k3Photo, i.k3])).length === 1
      f['a contact merged into a second that was merged into a third, none deleted, is there with its note'] = await there('people', i.c1) && await there('facts', i.c1Fact) && await there('people', i.c2) && await there('people', i.c3)
      f['a contact merged onward into one that was then deleted is not there, nor its note, nor the two it passed through'] = !await there('people', i.d1) && !await there('facts', i.d1Fact) && !await there('people', i.d2) && !await there('people', i.d3)
      f['a contact merged onward, with the second merge undone, is there with its note'] = await there('facts', i.e1Fact) && await there('people', i.e2) && await there('people', i.e3)
      f['two contacts merged and unmerged are both there'] = await there('people', i.k4) && await there('people', i.g4)
      f['a deleted meeting is not there; the other meeting is'] = !await there('events', i.meetGone) && await there('events', i.meetKept)
      f['a deleted photo is not there; its contact is'] = !await there('photos', i.photoGone) && await there('people', i.photoOn)
      f['a deleted account, its contacts and its sign-in are not there'] = !await there('accounts', B) && !await there('people', i.bPerson) && (await owner('select 1 from auth.users where id = $1', [B])).length === 0
      f['the other account is there'] = await there('accounts', A)
      return f
    },
  }
}
