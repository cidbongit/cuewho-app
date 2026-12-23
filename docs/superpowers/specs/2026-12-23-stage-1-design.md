# CueWho web app Stage 1 design

Approved by Felix Alaita on 23 December 2026. This file is a copy of the approved document kept in Claude
(https://claude.ai/artifact/U3AvHkGijRb7sBySKr8Nz7). If the two differ, that document wins and this copy is corrected.

Stage 1 is the Personal pilot service at test.cuewho.com: real sign-in, private records and First Three Calls,
sized for the validation plan's Day 1 on 18 January 2027. It follows the rules of PRD revision 1.1 and uses lighter
machinery than the PRD proposes.

## What Stage 1 is

Stage 1 turns the Personal workspace of demo 1.1 into a service two founders can use on their own phones, then
twelve pilot members once the privacy checks are cleared. Teams, cards and photos come in later stages.

| Decision | Choice | Status |
|---|---|---|
| Baseline | Demo 1.1 and PRD 1.1 from the New Review folder | Agreed |
| Database, sign-in and storage | Supabase, London region, project `cuewho` | Created 23 Dec 2026 |
| Test address | test.cuewho.com on the existing Hostinger plan; cuewho.com stays untouched | Created 23 Dec 2026 |
| First users | Felix and Christiana, with invented or their own notes | Agreed |
| Reading of notes and questions | The demo's rules. No AI model, no stored audio | Agreed |
| Tagline | "You already know who to call." replaces "Start with who you know" | Agreed |
| Team price shown | NGN 75,000 a month for up to ten seats, as in the validation plan | Proposed |

## What you will be able to do

Everything below works for a signed-in member on a phone or laptop, with records kept in the service and not in
the browser. Practice mode stays as it is in the demo: invented people, no sign-in, nothing saved.

| Area | What works in Stage 1 | PRD flows |
|---|---|---|
| Account | Invitation-only sign-in by emailed code, sign out everywhere, practice mode | F01, F02 |
| My network | Add and edit people, evidence, private notes and who can introduce whom; duplicate warnings | F03, F04 |
| Capture | Type a note, paste one chosen message, or dictate where the phone can do it on-device. You review every field before anything is saved | F10, F17 |
| Follow-ups | Promises you owe and promises owed to you, due dates, done, skip, snooze, outcomes and replies | F10, F11 |
| Discover | "Who should I call first?" returns zero to three people with the evidence, gaps where evidence is missing, and the funding, review and mentoring rules of demo 1.1 | F05, F06, F18 |
| Unaided list | Before a search you can privately note who you would have called. The pilot counts whether CueWho named someone useful you missed | Validation plan G1 |
| Calls | Reorder, replace, dismiss and rate a shortlist; call brief; editable draft that you copy and send yourself | F07, F08 |
| Settings and trust | Corrections, export of your own records, deletion of one record or the whole account | F12 |

Stage 1 arrives as three releases. The dates are targets.

1. Release 1A, target 4 January 2027: sign-in, My network, typed and pasted capture, Follow-ups.
2. Release 1B, target 11 January 2027: Discover with First Three Calls, the unaided list, calls and drafts.
3. Release 1C, target 15 January 2027: dictation, export and deletion, the access tests and the independent review.

## What waits for later stages

| Held back | Stage | Reason |
|---|---|---|
| Card scan and meeting selfie (F13 to F16) | 2 | Both are uploads. They ship with the full upload safety checks, and the pilot does not need photos |
| Connections file preview and phone contact picker | 2 | PRD 1.1 treats live imports as a separate release approval |
| Introductions with two permissions (F09) | 3 | Built once, together with Teams, so the permission rules are the same in both |
| Teams workspace | 3 | Needed for the five firms from 1 March 2027, after gates G1 to G3 |
| Enterprise | Not scheduled | Stays a design reference in the demo |
| WhatsApp forwarding number, AI reading, reminders by message | Not scheduled | Deferred by PRD 1.1 until the pilot shows a need |

## How it is built

The chosen build keeps every rule in PRD 1.1 and changes only the machinery that enforces them.

| Approach | What it is | Trade-off | Verdict |
|---|---|---|---|
| A. The PRD stack as written | React, a Python service, PostgreSQL 18, a separate identity provider, containers and Terraform | The strongest long-term design. It cannot run on the Hostinger plan, needs someone to operate it, and is unlikely to be ready for 18 January | Keep as the target if the pilot passes |
| B. PRD rules, lighter build | Demo 1.1's screens, a small service layer on Supabase, the pack's database design | Ready sooner and cheap to run. Fewer moving parts to operate. Departs from the PRD in the four ways listed below | Chosen |
| C. Browser straight to the database | The screens read and write tables directly, with the database's own row rules as the only guard | Fastest to build. Breaks the PRD rule that every private read and write passes through the service, and matching would run in the browser | Rejected |

How a request travels in the chosen build:

1. The member signs in with a code sent to their email. Only invited addresses can sign in.
2. The screen sends each action to the CueWho service. It never talks to the database directly and keeps no private records in browser storage.
3. The service checks the session, works only as that member, and applies the same field checks as the demo.
4. The database repeats the ownership check on every row, so a mistake in the service still cannot expose another member's contacts.
5. Matching runs in the service using demo 1.1's rules, and each shortlist records the rule version that produced it.
6. Logs hold a trace number, the outcome and the time taken. They hold no questions, notes or names.

Where this departs from PRD 1.1:

| PRD 1.1 proposes | Stage 1 uses | Why | Cost of the difference |
|---|---|---|---|
| Python service | TypeScript service functions on Supabase | The demo's rules and its locked regression questions are already JavaScript, so they are reused, not ported | A later move to Python means porting the rules then, behind the same tests |
| React rewrite of the screens | Demo 1.1's own screens, with the storage layer replaced | The screens are already reviewed by both founders | A React rebuild remains a later choice |
| Separate identity provider with server-side sessions | Supabase sign-in | Invitations, emailed codes and session revocation are built in | The session token lives in the browser, which the PRD avoids. Private records still do not |
| PostgreSQL 18, containers, Terraform | Supabase's managed PostgreSQL 17 | The pack's database script uses nothing that needs version 18 | The script is applied to a disposable database first |

The invented test data and the pilot members' data never share a database. A second, separate project is created
for the pilot before anyone beyond the founders is invited.

## Data, sign-in and privacy rules

A member's network is visible to that member alone. Founder status, payment and administration give no access to
anyone else's contacts, as PRD 1.1 requires.

- **Records.** The pack's 18-table Personal design is used, with its account and session tables mapped to Supabase sign-in, plus the PRD's capture additions. Each row belongs to one member and the database enforces it.
- **Sign-in.** Emailed code, invited addresses only, adults only. A member can end every session from Settings.
- **Evidence.** A note supports a match only after the member approves it for matching. The default is off, as in demo 1.1.
- **Sensitive details.** Health, faith, ethnicity and politics are flagged at capture and blocked from saving.
- **Voice.** Dictation runs on the phone where the phone supports it. No audio is uploaded or stored. Where on-device dictation is unavailable, the app offers typing and does not switch to an outside speech service.
- **Retries and conflicts.** A capture carries a one-time key, so a retry cannot save twice. An edit carries the record's version, so two devices cannot silently overwrite each other.
- **Export.** A member's own records as one file, behind a private link that expires. No public address.
- **Deletion.** One record or the whole account, removed at once with a receipt.
- **Pilot counts.** The validation tracker receives codes and counts only. The service exposes no screen that lists members' contacts to anyone else.
- **Location.** Data sits in London. Moving personal data out of Nigeria is a point for Nigerian counsel before pilot members join.

Stage 1 takes no file uploads, so the upload safety checks first apply in Stage 2. The export file follows the
private, expiring link rule from that checklist now.

## How it is tested before you see it

| Check | What is run | Pass |
|---|---|---|
| Matching | The locked questions in the pack's regression file, on every change to the rules | Same decisions as demo 1.1, including a gap for the funding question |
| Isolation | Two separate accounts on two devices. One tries to read, search, export and delete the other's records | Nothing crosses, and a refused request reveals nothing about the other account |
| Sessions | A signed-out or revoked session retries a save | Refused, with the member's typed text kept on screen |
| Retries | The same capture sent twice, and the same record edited from two devices | One saved record; the second edit is told the record changed |
| Deletion | A record deleted on one device while open on another | Gone on both, and absent from the next export |
| Acceptance cases | The Personal cases in the pack's test register that Stage 1 covers, plus voice cases V-01, V-03, V-06 and V-07 | Each recorded as passed, failed or not run |
| Phones | Android first, then iPhone, on real devices | The founders complete a capture and a search unaided |
| Independent review | A reviewer who did not build the release reads the code and the access rules | Findings fixed or listed before the release is offered |

A release is offered for trial only with its test record attached, including anything that failed or was not run.

## What approval covers

Approving this document approves the Stage 1 scope, the chosen build and its four departures from PRD 1.1. It does
not approve inviting pilot members or loading anyone else's contacts.

Still open before the twelve pilot members join (ticked in the document, treated here as not yet done): Nigerian
counsel's view on registration, the notice and data held in London; the impact assessment; the frozen roster and
named scorer, privacy reviewer and deputy; founder decisions D1 to D5; name and mark clearance.

Answers recorded 23 December 2026:

- **Dictation.** The founders report that on-device dictation works on the pilot members' Android phones. Release 1C confirms it on those phones. Typing and pasting remain the fallback.
- **Sign-in sender.** Codes come from a cuewho.com address. This needs a mail service and mail records on cuewho.com, set up before release 1A is offered.
- **Monthly ceiling.** US$50 a month for the 90 days. Expected spend about US$20: two Supabase projects at about US$10 each, nothing extra on Hostinger, no AI or speech charges. Review if any month is forecast above US$35.
