/**
 * Imports all 1,427 questions from the sold book into the live exam system:
 *   ExamCategory "Farhan MCQ book"
 *     -> SubExamCategory for every main topic (42)
 *       -> QuestionSet for every topic + sub-topic table (110)
 *         -> Questions (1,427), copied from the matching DB question where
 *            found (job solution / teacher / bank categories) so explanation
 *            and field structure stay exactly like the existing system.
 *
 * Run: npx tsx --env-file=.env scripts/seed_farhan_book.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const DATA = 'D:/products/farhan-mcq/ANALYSIS/book_import.json';
const INDEX = 'D:/products/farhan-mcq/ANALYSIS/db_index.json';

type BookQuestion = { q: string; ans: string; freq: string; exams: string };
type BookTable = { ti: number; topic: string; sub: string; count: number; questions: BookQuestion[] };
type DbRow = {
  id: string; questionText: string; optionA: string; optionB: string; optionC: string; optionD: string;
  correctAnswer: string; explanation: string | null; slug: string | null; examName: string | null;
  subject: string | null; topic: string | null; subTopic: string | null; sortOrder: number;
  setTitle: string; subName: string; catName: string;
};

const BN: Record<string, string> = {
  '০':'0','১':'1','২':'2','৩':'3','৪':'4','৫':'5','৬':'6','৭':'7','৮':'8','৯':'9',
};
function norm(s: string): string {
  return s.toLowerCase()
    .replace(/[\u09e6-\u09ef]/g, (d) => BN[d] ?? d)
    .replace(/\u09df/g, '\u09af').replace(/\u09bc/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '').slice(0, 260);
}

/** Turn escaped "\n" imports into real newlines so the UI can render lines. */
function normalizeExplanation(value: string | null | undefined): string | null {
  if (!value) return value ?? null;
  return value.replace(/\\r\\n/g, '\n').replace(/\\r/g, '\n').replace(/\\n/g, '\n');
}

const CATEGORY_ID = 'examcat_farhan_mcq_book';
const CATEGORY_SLUG = 'farhan-mcq-book';
const DATE = new Date('2026-11-27T00:00:00.000Z');

function parseOptions(q: string): string[] {
  const out: string[] = [];
  const re = /([কখগঘ])\)\s*(.*?)(?=\s+[কখগঘ]\)|$)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(q))) out.push(m[2].trim());
  return ['', '', '', ''].map((_, i) => out[i] ?? '');
}
function parseAnswer(ans: string): { letter: string; explanation: string } {
  const m = /^\s*\(([কখগঘ])\)\s*(.*)$/.exec(ans);
  if (!m) return { letter: 'A', explanation: ans.trim() };
  const letter = ({ ক: 'A', খ: 'B', গ: 'C', ঘ: 'D' } as Record<string, string>)[m[1]] ?? 'A';
  return { letter, explanation: m[2].trim() || ans.trim() };
}
function firstExam(exams: string): string | null {
  const line = exams.split(/[•\n]/).map((s) => s.trim()).filter(Boolean)[0];
  if (!line) return null;
  return line.replace(/\s*[–-]\s*(?:[০-৯\d]{4}).*$/, '').slice(0, 190) || null;
}

async function main() {
  const tables = JSON.parse(fs.readFileSync(DATA, 'utf8')) as BookTable[];
  const dbRows = new Map<string, DbRow>(JSON.parse(fs.readFileSync(INDEX, 'utf8')));

  await prisma.examCategory.upsert({
    where: { id: CATEGORY_ID },
    create: { id: CATEGORY_ID, name: 'Farhan MCQ book', slug: CATEGORY_SLUG, sortOrder: 0, isActive: true },
    update: { name: 'Farhan MCQ book', slug: CATEGORY_SLUG, isActive: true },
  });

  const topicIds = new Map<string, string>();
  tables.forEach((t, i) => { if (!topicIds.has(t.topic)) topicIds.set(t.topic, `subcat_book_t${String(i + 1).padStart(2, '0')}`); });
  for (const [name, id] of topicIds) {
    const slug = `farhan-book-${String([...topicIds.keys()].indexOf(name) + 1).padStart(2, '0')}`;
    await prisma.subExamCategory.upsert({
      where: { id },
      create: { id, examCategoryId: CATEGORY_ID, name, slug, sortOrder: [...topicIds.keys()].indexOf(name) + 1, isActive: true },
      update: { name, examCategoryId: CATEGORY_ID, isActive: true },
    });
  }

  let qNo = 0, copied = 0, fromBook = 0;
  const unmatched: string[] = [];
  // The system allows exactly one live set per sub-category/topic.
  const liveTopics = new Set<string>();

  for (const t of tables) {
    const isLive = !liveTopics.has(t.topic);
    if (isLive) liveTopics.add(t.topic);
    const setId = `qset_book_${String(t.ti + 1).padStart(3, '0')}`;
    const title = t.sub && t.sub !== t.topic
      ? `${t.topic} — ${t.sub}`
      : t.count > 50 ? `${t.topic} — সুপার ১০০` : t.topic;
    await prisma.questionSet.upsert({
      where: { id: setId },
      create: {
        id: setId, subExamCategoryId: topicIds.get(t.topic)!, title, date: DATE,
        totalMarks: t.count, duration: Math.max(10, t.count),
        subject: t.topic.split('·')[0]!.trim().slice(0, 190), topics: `${t.topic}\n${t.sub}`,
        markPerQuestion: 1, negativeMark: 0.25, isFree: true, isLive, isActive: true,
      },
      update: {
        subExamCategoryId: topicIds.get(t.topic)!, title, totalMarks: t.count,
        duration: Math.max(10, t.count), topics: `${t.topic}\n${t.sub}`, isLive, isActive: true,
      },
    });

    for (const [i, bq] of t.questions.entries()) {
      qNo++;
      const m = /^(.*?)\s+([কখগঘ])\)\s/.exec(bq.q);
      const key = norm(m ? m[1] : bq.q);
      const match = key.length >= 8 ? dbRows.get(key) : undefined;
      const options = parseOptions(bq.q);
      const parsed = parseAnswer(bq.ans);
      const row = {
        id: `q_book_${String(qNo).padStart(5, '0')}`,
        questionSetId: setId,
        questionText: match?.questionText ?? (m ? m[1] : bq.q).trim(),
        optionA: match?.optionA ?? options[0], optionB: match?.optionB ?? options[1],
        optionC: match?.optionC ?? options[2], optionD: match?.optionD ?? options[3],
        correctAnswer: match?.correctAnswer ?? parsed.letter,
        explanation: normalizeExplanation(match?.explanation ?? parsed.explanation),
        examName: match?.examName ?? firstExam(bq.exams),
        subject: match?.subject ?? t.topic.split('·')[0]!.trim().slice(0, 190),
        topic: match?.topic ?? t.topic.slice(0, 190),
        subTopic: match?.subTopic ?? t.sub.slice(0, 190),
        slug: `farhan-book-q${String(qNo).padStart(5, '0')}`,
        frequencyTag: bq.freq.trim().slice(0, 190) || null,
        sortOrder: i + 1,
      };
      await prisma.question.upsert({
        where: { id: row.id },
        create: row,
        update: {
          questionSetId: row.questionSetId, questionText: row.questionText,
          optionA: row.optionA, optionB: row.optionB, optionC: row.optionC, optionD: row.optionD,
          correctAnswer: row.correctAnswer, explanation: row.explanation, examName: row.examName,
          subject: row.subject, topic: row.topic, subTopic: row.subTopic, slug: row.slug,
          frequencyTag: row.frequencyTag, sortOrder: row.sortOrder,
        },
      });
      if (match) copied++; else { fromBook++; if (unmatched.length < 20) unmatched.push(row.questionText.slice(0, 90)); }
    }
    console.log(`set ${String(t.ti + 1).padStart(3, '0')}: ${t.title} — ${t.count} questions`);
  }

  console.log(`\nDone: ${topicIds.size} topics, ${tables.length} sets, ${qNo} questions`);
  console.log(`copied from DB: ${copied}; from book only: ${fromBook}`);
  if (unmatched.length) console.log('sample unmatched:', unmatched);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
