CREATE TABLE instant_trial (
  id smallint PRIMARY KEY CHECK (id = 1),
  state jsonb NOT NULL DEFAULT '{}'::jsonb
);
INSERT INTO instant_trial(id) VALUES (1);
