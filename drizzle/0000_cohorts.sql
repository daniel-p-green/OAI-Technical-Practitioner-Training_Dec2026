CREATE TABLE cohorts (
  id TEXT PRIMARY KEY NOT NULL CHECK (length(id) = 36),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  facilitator_email TEXT COLLATE NOCASE
);
--> statement-breakpoint
CREATE INDEX cohorts_facilitator ON cohorts (facilitator_email);
--> statement-breakpoint
CREATE TABLE cohort_members (
  cohort_id TEXT NOT NULL REFERENCES cohorts (id) ON DELETE CASCADE,
  participant_key TEXT NOT NULL,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  started INTEGER NOT NULL DEFAULT 0 CHECK (started BETWEEN 0 AND 2147483647),
  finished INTEGER NOT NULL DEFAULT 0 CHECK (finished BETWEEN 0 AND 2147483647),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (cohort_id, participant_key),
  CHECK ((finished & started) = finished)
);
--> statement-breakpoint
CREATE INDEX cohort_members_participant ON cohort_members (participant_key, cohort_id);
