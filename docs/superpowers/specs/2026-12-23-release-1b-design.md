# Release 1B design: First Three Calls for signed-in members

23 December 2026 · follows `2026-12-23-stage-1-design.md` (approved) · target 11 January 2027

## What it is for

Release 1A lets a member keep their network and promises. Release 1B answers the question CueWho exists for:
"Who should I call first?" A signed-in member asks about a real piece of work and gets zero to three people from
their own network, each with the evidence behind the suggestion, and can then prepare the call.

## What a member can do

| Area | In 1B |
|---|---|
| Ask | Type a question on Discover, optionally under a project. CueWho shows how it read the question (the help wanted and the needs) for the member to confirm or correct before searching |
| Unaided list | Before seeing results, the member may privately pick up to five people from their own network they would have called anyway. Optional, never shown to anyone else |
| Results | Zero to three people, each with the evidence used, and a named gap for every need nobody covers. Funding, review and mentoring follow demo 1.1's rules: a mentor or reviewer never counts as a funder |
| Shortlist | Reorder, replace, dismiss, save a call for later, undo the last change |
| Prepare | Call brief (why this person, what to ask, what to offer, how to open) and an editable message draft for WhatsApp or email. The member copies it and sends it themselves. CueWho sends nothing |
| Review | Two answers per question: was it useful, and did it name someone useful you had missed. Unanswered stays unknown |
| Projects | Create, rename and archive a project; see past questions and their revisions under it. Saved calls have their own tab |
| Out of date | If evidence behind a shortlist is edited, disputed or withdrawn, or a person is archived or blocked, the shortlist is marked out of date and offers "Run again" as a new revision |

Also in this build, from the founders' first use of 1A: "Email me a code" shows a waiting state and cannot be
pressed twice; a resend is offered after 60 seconds.

## What is not in 1B

- The two-permission introduction record (F09) stays in Stage 3. A question that asks for an introduction still
  names who in the member's network could make it, with a draft asking that person whether an introduction
  would be welcome. No permission is tracked yet.
- Dictation, export and deletion are release 1C. Card scan, selfie and imports are Stage 2.
- No AI model. Questions are read by demo 1.1's fixed rules, which match on the tags of evidence the member has
  approved for matching. A question about something no approved evidence mentions returns a gap, not a guess.

## Rules that apply

- Only evidence the member approved for matching can support a result, and only if confirmed or linked and
  dated within the last 365 days, as in demo 1.1. Private notes never support a result.
- Every shortlist records the rule version that produced it and the exact version of each piece of evidence used.
- The question, the unaided list, shortlists and drafts belong to the member alone, under the same account and
  row rules as 1A. Logs still hold only a trace number, route, status and time: never the question.
- Question text is checked like any other free text for identity, card and account numbers. See the decision below
  for the health, faith, ethnicity and politics lists.
- Edits carry the record's version; a retry of the same question with the same one-time key returns the stored result.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| A. The service does the matching, using demo 1.1's own functions generated unchanged from the demo file, and stores the result. The screen shows the service's answer | Keeps the approved rule that matching runs in the service. The locked regression questions run against exactly the code that serves members | Chosen |
| B. The screen does the matching (it already holds the rules and the member's records) and the service stores what it is sent | Less to build. The service would be recording results it cannot vouch for, and the approved design rules it out | Rejected |
| C. Rewrite the matching in new code | Cleaner code. No way to show it makes the same decisions as demo 1.1 except by re-deriving every rule | Rejected |

How A is built, in short: the pack's existing tables are used as designed (projects, requests, needs,
recommendations, citations, drafts, feedback). A third migration gives the restricted service login read, insert
and update on those tables, still with no delete. The unaided list is kept with the question it belongs to.

## Decision for Felix

**Health words in questions.** In notes about people, CueWho blocks health words outright (cancer, HIV, diabetes
and so on), because a note is about a person. A question is about the member's project, and a blanket block would
refuse "Who can advise on our sickle cell awareness campaign?" Proposed: questions and project names are checked
for identity numbers and for the faith, ethnicity and politics phrases (all of which describe a person), but not
for the health word list. Cost if wrong: a member could type a health detail about a named person into a question,
and it would be stored in their own private records.

## How it is tested before it is offered

- The 13 locked questions in the pack's regression file, run through the service against the practice network:
  same decision as demo 1.1 for each (clarify, gap or the same people in the same order).
- The 1A checks repeated for the new records: a second account cannot read, change or learn of another's
  questions, shortlists, drafts or projects; retries save once; a stale edit is refused.
- Out-of-date marking: editing or withdrawing evidence marks every shortlist that used it.
- Browser tests of the whole path signed in: ask, confirm, results, reorder, replace, dismiss, save, brief, draft, review.
- The entry file run under Deno, then an independent review of the whole branch before the release is offered,
  with the test record attached.

## What approval covers

Approving this covers the scope above and approach A. Applying the third migration to the live project and
publishing the new build are separate steps that will be asked for when the build is ready.
