-- CueWho release 1B. The service login may now use the tables behind "Who should I call first?".
-- Needs and citations are written once with their shortlist and never changed. Still no DELETE on anything.
-- Funding joins the kinds of help a question can record: demo 1.1 and its locked test questions use it,
-- and the pack's baseline predates it.
BEGIN;
GRANT SELECT, INSERT, UPDATE ON cue.projects, cue.requests, cue.recommendations, cue.drafts, cue.feedback TO cue_service;
GRANT SELECT, INSERT ON cue.needs, cue.citations TO cue_service;
ALTER TABLE cue.requests DROP CONSTRAINT requests_help_type_check;
ALTER TABLE cue.requests ADD CONSTRAINT requests_help_type_check
  CHECK (help_type IN ('advice','introduction','feedback','collaboration','encouragement','hands_on','funding'));
COMMIT;
