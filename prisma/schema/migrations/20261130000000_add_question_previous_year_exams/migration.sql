-- Previous govt exam occurrences for a question: [{ examName, examDate }, ...]
ALTER TABLE "questions"
  ADD COLUMN IF NOT EXISTS "previous_year_exams" JSONB NOT NULL DEFAULT '[]'::jsonb;
