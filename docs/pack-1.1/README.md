# CueWho product and engineering companion

Private founder review · 22 December 2026 · revision 1.1
Use CueWho_PRD_v1.pdf for stable page references. The editable Word copy can repaginate in other editors.

## Start with a decision

1. Review page 2 and record founder decisions in Decision_log.csv. Use the walkthrough on page 7. The sign-off record is on page 90.
2. Flow_register.csv maps 33 product flows to the 66 logical views in Screen_register.csv. F covers Personal, W covers the workspace controls and transfers, T covers Teams and N covers Enterprise. C01–C06 are capture views within S23 and S08. Some views support several flows.
3. Acceptance_tests.csv retains the first 46 Personal checks and adds 39 cases. Start with synthetic records. Record the tester, build and restricted evidence reference in the test row. W-05 applies only to the review build. A, E and X are original Personal features, errors and cross-feature checks. Hyphenated IDs are new acceptance cases.
4. The local regression checks on sample data do not count as acceptance of a production service. The test register starts with every case marked “Not run”. Check actual phones, separate accounts and independent clients before accepting any live use.
5. The original Personal search comparison appears in Prototype_queries.csv. Read pages 27–29 before interpreting it. The four main Personal examples have extra scenarios in the unified guide.
6. Use Pilot_register.csv for the ten Personal questions only after the pilot and data controls have been approved. The complementary card, team and organisation measures on page 82 are proposals. No pilot result is assumed.

7. Pages 83–87 cover review, matching, four new views, contract extensions and eight release checks. Demo_regression.json records local results on fictional entries only. The historical CSV retains the earlier run.
8. Use the separate commercial plan before recruitment. The editable tracking page works locally. Export coded results to retain them. Billing, introductions and external communication are outside this pack.

## Scope of the engineering files

- CueWho_Personal.sql remains the original 18-table PostgreSQL design on pages 59–63. It grants no runtime permissions. It does not implement the new schema.
- API_examples.json shows the existing Personal request, response and conflict examples for pages 56–58. All identifiers are fictional.
- Schema_extensions.csv describes the additions on pages 64–67. Contract_register.csv covers the proposed commands on pages 68–70. Page 86 adds F17–18 schema and capture commands. Use page 71 for deletion and access clocks.
- Where the table groups two resources, implement and test each independently. Confirm the final types, migrations and OpenAPI definitions before client integration. The review file has no production backend. Never import local demo identities or sources into a live database.
- No credentials, real contact details or media are needed. Keep test evidence in a restricted location. Use only an opaque reference in these registers.

## Prototype evidence

The CueWho First Three Calls v2 ranking and Circlewise matching routines were exercised locally with their own built-in fictional records. Rows Q01–Q04 cover CueWho presets. Rows Q05–Q17 compare the same 13 questions across both datasets. Results reflect program logic and default ordering, without manual replacement. “None” means no result of that type. “Not run” means no comparison was attempted. These runs do not test browser accessibility, privacy enforcement or a production database.

The datasets, rankers and displayed result types differ. Do not turn these observations into comparative accuracy scores or hard-code names in the ranking service. The last column is a proposed test requirement. In particular, a gift-shop buyer alone does not support a supermarket introduction. The Kemi in the zobo example is a separate fictional record from the fleet-finance contact in the demo.

## Database validation and release gate

The SQL targets PostgreSQL 18 in an empty, isolated database. The 18-table design has been checked with a simplified in-memory SQLite projection for selected keys, slot restrictions, ownership links and cascading deletion. The PostgreSQL DDL has not been executed against a PostgreSQL server. SQLite cannot establish the behaviour of PostgreSQL policies, functions, arrays, locks, job transactions or role privileges.

Before any live contact is stored, engineering should complete these checks.

- Review the migration in a disposable PostgreSQL 18 instance. Apply as a migration owner with stop-on-error. Validate each constraint, index and trigger. Test rollback, deployment order and recovery with synthetic records.
- Provision separate, restricted, non-owner runtime logins. Deny superuser and BYPASSRLS. The file grants no runtime privileges. Give the minimum reviewed schema and table privileges to each service. Test enabled and forced row policies as the actual runtime roles.
- Resolve the account through a trusted identity and session service. The server must set the transaction-local account UUID only after verification. Use bound parameters. Never accept it from the browser or expose a direct SQL connection. Test connection reuse and missing context. A session setting is not authentication.
- Verify state transitions in the service. Use correct owner locks, version checks and atomic replay receipts. Protect copied plans, erased facts, withdrawn permissions and exports from races. Ensure every operation rechecks access on replay. Test the temporary release of occupied slots inside an ordering transaction.
- Verify the separately controlled identity mapping, scoped job dispatcher, private export storage and erasure ledger. Exercise failed and cancelled jobs. Restore a backup in isolation, reconcile erasures, revoke invalid sessions and check for removed data before reopening.
- Complete the privacy review and service tests on pages 72–75. The migration alone cannot implement the application, grant permission to collect someone’s details or authorise public release.

## Recording a pilot

Use one opaque family code per question. Keep the participant’s unaided list private. The facilitator should record only approved codes and counts. Do not paste contact details, raw notes, real identifiers, draft text or screenshots into these files.

- Register the ten questions before searching. Start the clock on the first successful submission. Keep retries and revisions in the same family. Keep missing reviews, refusals and empty results visible and in the denominator. Record an outage as a technical failure and retry the same question.
- Mark useful only for a credible recommendation with checked evidence and an accepted next step in 24 hours. Code incremental value as forgotten_contact, recovered_promise, better_question, none or missing.
- Mark action only for confirmed delivery, substantive exchange or completed introduction within 168 hours. Use delivered, exchange, introduced, none or missing. Count each family once. Copying a draft earns no credit.
- Report useful cases and actions separately out of ten. The proposed thresholds are seven useful and five acted on, with zero unsupported claims and zero trust incidents. Pause on a trust incident and escalate privately. Analyse return use by eligible member separately as described on page 8.
- Record Teams payment evidence separately at firm level. No participant list or real contact data is included here.

CSV files are encoded in UTF-8 with a byte order mark. Keep identifiers as text. The PDF is the page-number reference if an editor repaginates the Word document.

