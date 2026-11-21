-- Fast partial/substring search over questions (question text + explanation).
-- pg_trgm makes ILIKE '%word%' use a GIN index instead of a full table scan
-- (644k+ questions). IF NOT EXISTS keeps the migration safe to re-run.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX IF NOT EXISTS "questions_question_text_trgm_idx"
  ON "questions" USING gin ("question_text" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "questions_explanation_trgm_idx"
  ON "questions" USING gin ("explanation" gin_trgm_ops);
