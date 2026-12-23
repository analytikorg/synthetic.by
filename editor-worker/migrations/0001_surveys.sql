CREATE TABLE IF NOT EXISTS survey_settings (
  survey_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  accepting INTEGER NOT NULL CHECK (accepting IN (0, 1)),
  PRIMARY KEY (survey_id, version)
);

CREATE TABLE IF NOT EXISTS survey_responses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  survey_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  retry_id TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  answers TEXT NOT NULL CHECK (json_valid(answers)),
  UNIQUE (survey_id, version, retry_id)
);

CREATE INDEX IF NOT EXISTS survey_responses_by_survey ON survey_responses (survey_id, version, id);
