-- Full-text search indexes for the admin question search.
--
-- pg_trgm GIN indexes are poor for Bengali: each word produces only a handful
-- of byte trigrams, so an ILIKE '%word%' rechecks a very large candidate set
-- (a 4-term AND search could take 57+ seconds and hit the client timeout).
--
-- PostgreSQL's 'simple' text-search config tokenizes Bengali into whole words
-- correctly. These expression indexes let the search engine use GIN bitmaps
-- and combine them with BitmapAnd/BitmapOr, keeping even whole-database
-- multi-term searches bounded. IF NOT EXISTS keeps the migration re-runnable.
CREATE INDEX IF NOT EXISTS "questions_qtext_fts_idx"
  ON "questions" USING gin (to_tsvector('simple', "question_text"));

CREATE INDEX IF NOT EXISTS "questions_expl_fts_idx"
  ON "questions" USING gin (to_tsvector('simple', "explanation"));

CREATE INDEX IF NOT EXISTS "question_sets_topics_fts_idx"
  ON "question_sets" USING gin (to_tsvector('simple', "topics"));
