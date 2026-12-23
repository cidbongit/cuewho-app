# CueWho app

Private repository for the CueWho web app. You already know who to call.

- Test address: https://test.cuewho.com (private, not indexed). `cuewho.com` is not served from here.
- Approved design: `docs/superpowers/specs/2026-12-23-stage-1-design.md`
- Current build plan: `docs/superpowers/plans/2026-12-23-release-1a.md`
- Engineering pack, revision 1.1 (registers, database design, request examples): `docs/pack-1.1/`
- Test records, one per release: `docs/test-record/`

## Ground rules

- Invented notes or the founders' own notes only, until the privacy checks in the design are cleared.
- A member's network is visible to that member alone. No screen, script or login in this repository may list another member's contacts.
- No passwords, keys or connection strings in this repository. They live in the Supabase project's secrets.
- Every private read and write goes through the service under `/api/v1`. The browser never queries tables.
