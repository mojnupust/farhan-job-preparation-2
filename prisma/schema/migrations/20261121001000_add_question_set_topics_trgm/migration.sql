-- Fast partial topic-name search for the admin topic-download feature.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "question_sets_topics_trgm_idx"
  ON "question_sets" USING gin ("topics" gin_trgm_ops);
