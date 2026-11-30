/**
 * Populates Question.previousYearExams for all farhan-mcq-book questions.
 *
 * Source: D:/ntrca_seed_files_110_sets_extracted/questions.json — the structured
 * output of the SimilarityEngine analysis over the 99,703 job-solution questions
 * in our own database (examName = first line of the matched set's topics,
 * examDate = that set's date). No new/generated facts: only data already
 * derived from the DB is copied into the new field.
 *
 * Run: npx tsx --env-file=.env scripts/populate_previous_year_exams.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

import type { PreviousYearExam } from '../src/shared/utils/previous-year-exams.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = 'D:/ntrca_seed_files_110_sets_extracted/questions.json';
const DATA_DIR = path.join(__dirname, 'data');
const PROGRESS = path.join(DATA_DIR, 'previous-year-exams-progress.json');
const MAX_EXAMS = 10;

type MatchRow = [string, string, number];
type SourceRow = {
  slug: string;
  matches: MatchRow[];
};

const prisma = new PrismaClient();

function buildExams(matches: MatchRow[]): PreviousYearExam[] {
  const seen = new Set<string>();
  const unique = matches
    .filter((m) => Array.isArray(m) && typeof m[0] === 'string' && m[0].trim())
    .map((m) => ({
      examName: m[0].trim(),
      examDate: typeof m[1] === 'string' ? m[1].trim() : '',
      score: typeof m[2] === 'number' ? m[2] : 0,
    }))
    .filter((m) => {
      const key = `${m.examName}|${m.examDate}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => b.score - a.score || b.examDate.localeCompare(a.examDate))
    .slice(0, MAX_EXAMS);

  return unique.map(({ examName, examDate }) => ({ examName, examDate }));
}

async function main() {
  const source = JSON.parse(fs.readFileSync(SOURCE, 'utf8')) as SourceRow[];
  const bookQuestions = await prisma.question.findMany({
    where: { id: { startsWith: 'q_book_' } },
    select: { id: true },
  });
  const bookIds = new Set(bookQuestions.map((q) => q.id));

  let updated = 0;
  let skipped = 0;
  let withData = 0;
  let totalExams = 0;
  const missing: string[] = [];
  const samples: Array<{ id: string; exams: PreviousYearExam[] }> = [];

  for (const row of source) {
    const id = row.slug.replace(/^farhan-book-q/, 'q_book_');
    if (!bookIds.has(id)) {
      missing.push(id);
      continue;
    }
    const exams = buildExams(row.matches ?? []);
    if (exams.length === 0) {
      skipped++;
    } else {
      withData++;
      totalExams += exams.length;
      if (samples.length < 5) samples.push({ id, exams });
    }
    await prisma.question.update({
      where: { id },
      data: { previousYearExams: exams },
    });
    updated++;
    if (updated % 200 === 0) console.log(`[PROGRESS] ${updated}/${source.length}`);
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PROGRESS, JSON.stringify({
    updatedAt: new Date().toISOString(),
    source: SOURCE,
    bookQuestionsInDb: bookIds.size,
    updated,
    withData,
    empty: skipped,
    totalExamTags: totalExams,
    missing,
    samples,
  }, null, 2));

  console.log('[DONE]', JSON.stringify({
    sourceRows: source.length,
    bookQuestionsInDb: bookIds.size,
    updated,
    withData,
    empty: skipped,
    totalExamTags: totalExams,
    missing: missing.slice(0, 10),
  }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
