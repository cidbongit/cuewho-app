-- CueWho Personal v1. Proposed PostgreSQL 18 baseline for engineering review.
-- For a fresh isolated database. No sample data, runtime roles or credentials.
-- Apply as a migration owner in a test environment. This is not a production installer.
-- A verified identity service maps an opaque provider subject to a stable UUID.
-- Only trusted server code can set request context after authentication.
-- BEGIN a transaction, then SELECT set_config('cue.account_id', $1, true)
-- using the server-resolved account UUID as a parameter. Never expose SQL to a client.
-- Use a separate restricted login without ownership, superuser or BYPASSRLS.
-- Grant least privilege per command after review. No grants are made by this file.
-- Clients do not choose IDs, ownership, version numbers, timestamps or provenance.
-- The PRD defines invariants enforced by the service as well as deployment requirements.
-- Raw writes do not enforce all state transitions, consent, lifespan or export rules.
BEGIN;
CREATE SCHEMA cue;
REVOKE ALL ON SCHEMA cue FROM PUBLIC;
SET LOCAL search_path TO cue, pg_catalog;
CREATE FUNCTION cue.bump_version() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
    NEW.version := OLD.version + 1;
    NEW.updated_at := statement_timestamp();
    RETURN NEW;
END;
$$;

-- One verified identity per pilot member. Closed accounts lose all children.
CREATE TABLE accounts (
    id uuid NOT NULL PRIMARY KEY,
    subject_key text NOT NULL UNIQUE,
    display_name text NOT NULL,
    timezone text NOT NULL DEFAULT 'Africa/Lagos',
    areas text[] NOT NULL DEFAULT '{}',
    goal text,
    notice_version text NOT NULL,
    accepted_at timestamptz NOT NULL,
    status text NOT NULL CHECK (status IN ('active','locked','closing')),
    reminders boolean NOT NULL DEFAULT true,
    metrics boolean NOT NULL DEFAULT false,
    privacy_epoch bigint NOT NULL DEFAULT 1,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE accounts FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_accounts ON accounts USING (id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_accounts BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One server session. Store only a digest of the random cookie.
CREATE TABLE sessions (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    token_digest text NOT NULL UNIQUE,
    last_seen_at timestamptz NOT NULL,
    auth_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id)
);
CREATE INDEX sessions_ix1 ON sessions (owner_id,expires_at);
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_sessions ON sessions USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_sessions BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One known adult. Contact channels are optional. No name uniqueness.
CREATE TABLE people (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
    organisation text,
    role_title text,
    city text,
    email text,
    phone_e164 text,
    relationship text,
    tie smallint NOT NULL DEFAULT 0 CHECK (tie BETWEEN 0 AND 2),
    met_at text,
    notice_ref text NOT NULL CHECK (length(trim(notice_ref)) > 0),
    state text NOT NULL DEFAULT 'active' CHECK (state IN ('active','archived','blocked')),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id)
);
CREATE INDEX people_ix1 ON people (owner_id,state,display_name);
CREATE INDEX people_ix2 ON people (owner_id,email);
CREATE INDEX people_ix3 ON people (owner_id,phone_e164);
ALTER TABLE people ENABLE ROW LEVEL SECURITY;
ALTER TABLE people FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_people ON people USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_people BEFORE UPDATE ON people FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One attributable statement or private note. Edits invalidate dependent results.
CREATE TABLE facts (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    person_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind IN ('skill','experience','interest','role','offer','note')),
    body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
    source_kind text NOT NULL,
    source_ref text,
    provenance text NOT NULL CHECK (provenance IN ('entered','confirmed','linked')),
    observed_on date,
    confirmed_at timestamptz,
    tags text[] NOT NULL DEFAULT '{}',
    searchable boolean NOT NULL DEFAULT false,
    disputed boolean NOT NULL DEFAULT false,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    CHECK (provenance <> 'confirmed' OR confirmed_at IS NOT NULL),
    CHECK (provenance <> 'linked' OR source_ref IS NOT NULL),
    FOREIGN KEY (owner_id,person_id) REFERENCES people(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX facts_ix1 ON facts (owner_id,person_id,observed_on);
ALTER TABLE facts ENABLE ROW LEVEL SECURITY;
ALTER TABLE facts FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_facts ON facts USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_facts BEFORE UPDATE ON facts FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One directed, owner-recorded route. Only active connector links qualify.
CREATE TABLE links (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    via_id uuid NOT NULL,
    target_id uuid NOT NULL,
    relation text NOT NULL CHECK (relation IN ('can_introduce','introduced_before','worked_with','other')),
    source_note text NOT NULL,
    observed_on date NOT NULL,
    active boolean NOT NULL DEFAULT true,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    CHECK (via_id <> target_id),
    UNIQUE (owner_id,via_id,target_id,relation),
    FOREIGN KEY (owner_id,via_id) REFERENCES people(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,target_id) REFERENCES people(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX links_ix1 ON links (owner_id,target_id,active);
ALTER TABLE links ENABLE ROW LEVEL SECURITY;
ALTER TABLE links FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_links ON links USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_links BEFORE UPDATE ON links FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- Optional private initiative. Archive preserves plans and open tasks.
CREATE TABLE projects (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 100),
    purpose text,
    archived_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id)
);
CREATE INDEX projects_ix1 ON projects (owner_id,archived_at,title);
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_projects ON projects USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_projects BEFORE UPDATE ON projects FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One submitted revision. The family ID groups revisions without requiring a parent.
CREATE TABLE requests (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    project_id uuid,
    family_id uuid NOT NULL,
    revision integer NOT NULL CHECK (revision > 0),
    brief text NOT NULL CHECK (length(trim(brief)) BETWEEN 1 AND 650),
    help_type text NOT NULL CHECK (help_type IN ('advice','introduction','feedback','collaboration','encouragement','hands_on')),
    filters jsonb NOT NULL DEFAULT '{}',
    rank_mode text NOT NULL DEFAULT 'fit' CHECK (rank_mode IN ('fit','close','recent','city','need')),
    priority smallint CHECK (priority BETWEEN 1 AND 3),
    rule_version text NOT NULL,
    status text NOT NULL CHECK (status IN ('ready','empty','stale')),
    evaluated_at timestamptz NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,family_id,revision),
    FOREIGN KEY (owner_id,project_id) REFERENCES projects(owner_id,id) ON DELETE SET NULL (project_id)
);
CREATE INDEX requests_ix1 ON requests (owner_id,project_id,created_at);
ALTER TABLE requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE requests FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_requests ON requests USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_requests BEFORE UPDATE ON requests FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One ordered need with explicitly confirmed required concepts.
CREATE TABLE needs (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    position smallint NOT NULL CHECK (position BETWEEN 1 AND 3),
    label text NOT NULL,
    required_tags text[] NOT NULL,
    optional_tags text[] NOT NULL DEFAULT '{}',
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,request_id,position),
    CHECK (cardinality(required_tags) > 0),
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX needs_ix1 ON needs (owner_id,request_id);
ALTER TABLE needs ENABLE ROW LEVEL SECURITY;
ALTER TABLE needs FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_needs ON needs USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_needs BEFORE UPDATE ON needs FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One candidate in a revision. Null slot means alternate or removed.
CREATE TABLE recommendations (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    person_id uuid NOT NULL,
    link_id uuid,
    slot smallint CHECK (slot BETWEEN 1 AND 3),
    quality smallint NOT NULL CHECK (quality BETWEEN 0 AND 2 AND (quality > 0 OR slot IS NULL)),
    basis jsonb NOT NULL DEFAULT '{}',
    feedback text CHECK (feedback IN ('relevant','irrelevant','uncertain','dismissed')),
    saved_at timestamptz,
    prepared_at timestamptz,
    manual boolean NOT NULL DEFAULT false,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,request_id,person_id),
    UNIQUE (owner_id,request_id,slot),
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,person_id) REFERENCES people(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,link_id) REFERENCES links(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX recommendations_ix1 ON recommendations (owner_id,person_id);
CREATE INDEX recommendations_ix2 ON recommendations (owner_id,saved_at);
ALTER TABLE recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE recommendations FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_recommendations ON recommendations USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_recommendations BEFORE UPDATE ON recommendations FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- Join from a candidate to the exact fact revision and need it supports.
CREATE TABLE citations (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    recommendation_id uuid NOT NULL,
    need_id uuid NOT NULL,
    fact_id uuid NOT NULL,
    fact_version bigint NOT NULL,
    scope text NOT NULL CHECK (scope IN ('direct','target','connector')),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,recommendation_id,need_id,fact_id),
    FOREIGN KEY (owner_id,recommendation_id) REFERENCES recommendations(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,need_id) REFERENCES needs(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,fact_id) REFERENCES facts(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX citations_ix1 ON citations (owner_id,fact_id);
CREATE INDEX citations_ix2 ON citations (owner_id,need_id);
ALTER TABLE citations ENABLE ROW LEVEL SECURITY;
ALTER TABLE citations FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_citations ON citations USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_citations BEFORE UPDATE ON citations FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One editable draft per candidate and channel. Invalidate when evidence changes.
CREATE TABLE drafts (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    recommendation_id uuid NOT NULL,
    channel text NOT NULL CHECK (channel IN ('whatsapp','email')),
    subject text CHECK (length(subject) <= 160),
    body text NOT NULL CHECK (length(body) <= 3000),
    template_version text NOT NULL,
    reviewed_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,recommendation_id,channel),
    FOREIGN KEY (owner_id,recommendation_id) REFERENCES recommendations(owner_id,id) ON DELETE CASCADE
);
ALTER TABLE drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE drafts FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_drafts ON drafts USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_drafts BEFORE UPDATE ON drafts FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- Atomic action with an owner and one contact. A missing due date stays visible.
CREATE TABLE tasks (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    person_id uuid NOT NULL,
    project_id uuid,
    request_id uuid,
    parent_id uuid,
    direction text NOT NULL CHECK (direction IN ('mine','theirs')),
    action text NOT NULL CHECK (action IN ('promise','reconnect','ask_advice','offer_help','request_intro','share_feedback','collaborate','thank','check_in')),
    summary text NOT NULL CHECK (length(trim(summary)) BETWEEN 1 AND 500),
    tags text[] NOT NULL DEFAULT '{}',
    due_on date,
    snoozed_until date,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','skipped')),
    closed_at timestamptz,
    outcome text,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    CHECK ((status = 'open') = (closed_at IS NULL)),
    CHECK (status = 'open' OR length(trim(coalesce(outcome,''))) > 0),
    CHECK (parent_id IS NULL OR parent_id <> id),
    FOREIGN KEY (owner_id,person_id) REFERENCES people(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,project_id) REFERENCES projects(owner_id,id) ON DELETE SET NULL (project_id),
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE SET NULL (request_id),
    FOREIGN KEY (owner_id,parent_id) REFERENCES tasks(owner_id,id) ON DELETE SET NULL (parent_id)
);
CREATE INDEX tasks_ix1 ON tasks (owner_id,status,due_on);
CREATE INDEX tasks_ix2 ON tasks (owner_id,person_id,status);
CREATE INDEX tasks_ix3 ON tasks (owner_id,project_id);
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE tasks FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_tasks ON tasks USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_tasks BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- A dated interaction or task transition. Only real interaction types affect recency.
CREATE TABLE events (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    person_id uuid NOT NULL,
    task_id uuid,
    request_id uuid,
    kind text NOT NULL CHECK (kind IN ('attempted','sent','spoke','reply','met','received','delivered','completed','skipped','reopened','snoozed','rescheduled')),
    happened_at timestamptz NOT NULL,
    summary text,
    reference_id uuid,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    CHECK (reference_id IS NULL OR reference_id <> id),
    FOREIGN KEY (owner_id,person_id) REFERENCES people(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,task_id) REFERENCES tasks(owner_id,id) ON DELETE SET NULL (task_id),
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE SET NULL (request_id),
    FOREIGN KEY (owner_id,reference_id) REFERENCES events(owner_id,id) ON DELETE SET NULL (reference_id)
);
CREATE INDEX events_ix1 ON events (owner_id,person_id,happened_at);
CREATE INDEX events_ix2 ON events (owner_id,task_id);
ALTER TABLE events ENABLE ROW LEVEL SECURITY;
ALTER TABLE events FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_events ON events USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_events BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One purpose and route per permission attempt. Create a new attempt when the purpose changes.
CREATE TABLE introductions (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    link_id uuid NOT NULL,
    request_id uuid NOT NULL,
    purpose text NOT NULL,
    via_answer text NOT NULL DEFAULT 'pending' CHECK (via_answer IN ('pending','yes','no','withdrawn')),
    via_at timestamptz,
    target_answer text NOT NULL DEFAULT 'pending' CHECK (target_answer IN ('pending','yes','no','withdrawn')),
    target_at timestamptz,
    via_method text,
    target_method text,
    expires_at timestamptz NOT NULL,
    closed_at timestamptz,
    result text CHECK (result IN ('introduced','declined','expired','withdrawn','cancelled')),
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    CHECK ((via_answer = 'pending') = (via_at IS NULL)),
    CHECK ((target_answer = 'pending') = (target_at IS NULL)),
    CHECK ((via_answer = 'pending') = (via_method IS NULL)),
    CHECK ((target_answer = 'pending') = (target_method IS NULL)),
    CHECK (target_at IS NULL OR via_at IS NOT NULL),
    CHECK ((result IS NULL) = (closed_at IS NULL)),
    CHECK (result <> 'introduced' OR (via_answer = 'yes' AND target_answer = 'yes' AND closed_at < expires_at)),
    FOREIGN KEY (owner_id,link_id) REFERENCES links(owner_id,id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX introductions_ix1 ON introductions (owner_id,link_id,expires_at);
CREATE UNIQUE INDEX one_open_route ON introductions (owner_id,request_id,link_id) WHERE closed_at IS NULL;
ALTER TABLE introductions ENABLE ROW LEVEL SECURITY;
ALTER TABLE introductions FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_introductions ON introductions USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_introductions BEFORE UPDATE ON introductions FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- One owner assessment per request. Missing answers remain unknown.
CREATE TABLE feedback (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    request_id uuid NOT NULL,
    useful boolean,
    new_value boolean,
    reviewed_at timestamptz NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,request_id),
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE CASCADE
);
ALTER TABLE feedback ENABLE ROW LEVEL SECURITY;
ALTER TABLE feedback FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_feedback ON feedback USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_feedback BEFORE UPDATE ON feedback FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- Durable command receipts and export or erasure jobs. Store references only.
CREATE TABLE operations (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    command text NOT NULL,
    key_digest text NOT NULL,
    payload_digest text NOT NULL,
    resource_id uuid,
    epoch bigint NOT NULL,
    state text NOT NULL CHECK (state IN ('queued','running','done','failed','cancelled')),
    attempts smallint NOT NULL DEFAULT 0,
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    UNIQUE (owner_id,key_digest)
);
CREATE INDEX operations_ix1 ON operations (owner_id,state,expires_at);
ALTER TABLE operations ENABLE ROW LEVEL SECURITY;
ALTER TABLE operations FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_operations ON operations USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_operations BEFORE UPDATE ON operations FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- Owner-visible security history. Keep categorical events only.
CREATE TABLE audit (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    event_code text NOT NULL,
    trace_id uuid NOT NULL,
    actor_class text NOT NULL CHECK (actor_class IN ('member','worker','ops')),
    result text NOT NULL CHECK (result IN ('ok','denied','failed')),
    expires_at timestamptz NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id)
);
CREATE INDEX audit_ix1 ON audit (owner_id,created_at);
CREATE INDEX audit_ix2 ON audit (owner_id,expires_at);
ALTER TABLE audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_audit ON audit USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_audit BEFORE UPDATE ON audit FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

-- Optional first-party counters. The request reference is nullable for account events.
CREATE TABLE metrics (
    id uuid NOT NULL PRIMARY KEY,
    owner_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    request_id uuid,
    event_code text NOT NULL,
    bucket text,
    happened_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id,id),
    FOREIGN KEY (owner_id,request_id) REFERENCES requests(owner_id,id) ON DELETE CASCADE
);
CREATE INDEX metrics_ix1 ON metrics (owner_id,happened_at);
CREATE INDEX metrics_ix2 ON metrics (owner_id,expires_at);
ALTER TABLE metrics ENABLE ROW LEVEL SECURITY;
ALTER TABLE metrics FORCE ROW LEVEL SECURITY;
CREATE POLICY scope_metrics ON metrics USING (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid) WITH CHECK (owner_id = NULLIF(current_setting('cue.account_id', true), '')::uuid);
CREATE TRIGGER change_metrics BEFORE UPDATE ON metrics FOR EACH ROW EXECUTE FUNCTION cue.bump_version();

REVOKE ALL ON ALL TABLES IN SCHEMA cue FROM PUBLIC;
COMMIT;
