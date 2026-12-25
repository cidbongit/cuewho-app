# Test record: repair 5, second batch (the service)

25 December 2026. Service only: no database change, no site change, no new notice. The second of three batches of
the minor findings of the independent review of Stage 2.

## What was wrong, and what is now so

| Finding | Now |
|---|---|
| Text holding a NUL, half of a character pair, or a control character answered with a server error, or was stored | Refused plainly (422): "That text holds a character CueWho cannot keep." A tab and ordinary line ends are still fine. Checked in every name and value of a request, at any depth |
| A path that was not properly written answered with a server error | "Not found" (404) |
| The same card id sent twice could answer with a server error | Refused plainly, for a contact's cards and for the member's own |
| A member whose own role, organisation or card label had a health word could not save their card | They can: those lines are the member's own work. Identity, card and account numbers are still refused. A contact's details are unchanged |
| The export left out the card colour, the notice accepted, and parts of what a merge holds | The account part gives the card colour, the photos switch and the notice accepted with its time. Each merge gives the other contact with its relationship, tie and status, the kept contact as it was before the merge with the numbers it dropped, and any route the merge took out with its note |
| A selfie could be added to a meeting of an archived contact, and another card to an archived contact | Both refused (E07). Made active in the same save, a card is taken |
| Another card for a contact, and a merge, did not ask for the notice in force | Both do (E19). An undo is never held up. Ordinary edits are as before |
| Two photo uploads, or two exports, at the same moment could both pass the hourly limit | The account row is held while each is counted, so they are counted one after the other |

## Not changed, and why

- **Two opposite routes after a merge** (A can introduce B, and B can introduce A). Both can be true, and telling
  which is stale needs the member. Left as it is.
- **Merging an archived or blocked contact.** Left allowed on purpose: the merge keeps "Do not contact".
- **A closed follow-up split from its history by an undo.** This is in the database's undo function. It is held
  for the next database change, with the question of recording which contact a merge went into.
- **The third write said to ignore the archived rule.** The review named three and I could identify two with
  confidence.

## What changed

`http.ts` (the two plain refusals), `routes/cards.ts`, `routes/people.ts`, `routes/account.ts` (one shared notice
check), `routes/merge.ts`, `routes/photos.ts`, `routes/export.ts`. Seven files.

## Checks

| Check | Result |
|---|---|
| Type check | clean |
| Unit, service and database tests | 612 passed, 63 files (was 605 in 62). Seven new, in `test/service/repair5.test.ts`; each was seen to fail first |
| Browser tests | 179 passed |
| Smoke run, real entry under Deno on PostgreSQL | 96 of 96 from source and from the staged bundle (38 files). Three new checks |

## Honest notes

1. **Counting one at a time is not tested.** The test database runs one request at a time, so two at once cannot
   be made there. The change is a row lock taken before the count.
2. **A pasted message with an invisible control character is now refused**, with a message that cannot point at a
   character the member cannot see. The screens will take such characters out before sending; that is in the
   third batch. Until then such a paste is refused where before it was stored.
3. **The screens still stop a health word in the member's own card.** The service now accepts it; the screen
   check changes in the third batch.
4. **The readable Excel export does not yet show the new lines.** The complete copy (JSON) does. Third batch.
5. No second reviewer read this branch.
6. **On the live address, a badly written path does not reach the service.** Checked after the deploy: Supabase's
   front door (Cloudflare) answers such a path itself with "400 Bad Request", before the service sees it. The
   service's own "Not found" answer is tested locally and is the second line of defence; it is not what a caller
   on the live address receives. The screens never write such a path.
7. **The deploy workflow fetches "latest" each run**, which is why GitHub's limit could stop it. Fixing the tool to
   one version would remove that lookup. Not changed; Felix's decision.

## Deployment

Approved by Felix at 03:00 on 25 December 2026 ("merge"). One step: the service. No migration and no site upload.

- **Service.** Merged into `main` (`7b52b4b`). The first run of the deploy-service workflow (03:01) failed before
  the deploy step: the step that fetches the Supabase command-line tool asked GitHub for the latest version and
  was refused ("rate limit exceeded"). Nothing was deployed by it; version 12 stayed active, checked. Felix ran the
  same run again and reported green at 03:09. Version 13 is active, deployed at 03:09:04 Lagos. All 33 deployed
  files are identical to `main` by sha256; `http.ts` holds both new refusals and `routes/merge.ts` the notice
  check. From the test site's origin, without signing in: health answers 200; reading people, making a merge and
  the export each answer 401 E13.
