import type { QuestionAnalysisDto } from './types.js';
import { extractExamInfo, sanitizeFileName } from './similarity-engine.js';

export interface SeedSetInput {
  id: string;
  title: string;
  topics: string | null;
  date: Date;
  category: string;
  subCategory: string;
  questions: Array<{
    id: string;
    slug: string | null;
    questionText: string;
    optionA: string;
    optionB: string;
    optionC: string;
    optionD: string;
    correctAnswer: string;
    explanation: string | null;
    examName: string | null;
    subject: string | null;
    topic: string | null;
    subTopic: string | null;
    sortOrder: number;
  }>;
}

const B = { '0':'০','1':'১','2':'২','3':'৩','4':'৪','5':'৫','6':'৬','7':'7','8':'৮','9':'9' };
/** A question row for a custom seed file built from arbitrary search results. */
export interface QuestionSeedRow {
  id: string;
  setId: string;
  slug: string | null;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string | null;
  examName: string | null;
  subject: string | null;
  topic: string | null;
  subTopic: string | null;
  sortOrder: number;
  setTitle: string;
  subCategory: string;
  category: string;
  setTopics: string | null;
  setDate: Date;
}

const bn = (n: number | string) => String(n).replace(/[0-9]/g, d => B[d as keyof typeof B] || d);
const isoDate = (d: Date) => d.toISOString().slice(0, 10);

/** Truncate by UTF-8 bytes: a Bengali character takes 3 bytes, not 1. */
function truncateBytes(s: string, maxBytes: number): string {
  const buf = Buffer.from(s, 'utf8');
  if (buf.length <= maxBytes) return s;
  return buf.subarray(0, maxBytes).toString('utf8').replace(/\uFFFD$/, '');
}

export function seedFileName(input: SeedSetInput): string {
  const info = extractExamInfo(input.topics, input.date);
  const name = sanitizeFileName(info.name);
  const sub = sanitizeFileName(input.subCategory);
  // The topic is often identical to the sub-category; writing it twice can
  // push the file name past Windows' 255-byte limit and make Explorer reject
  // the whole zip. Keep one readable prefix and a unique set id.
  const prefix = sub && sub !== name ? `${name}__${sub}` : name;
  const unique = sanitizeFileName(input.id) || sanitizeFileName(input.title);
  return `${truncateBytes(prefix, 90)}__${unique}__${isoDate(input.date)}.ts`;
}

function q(s: string | null | undefined): string {
  return JSON.stringify(s ?? '');
}
function esc(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');
}

/** Build the enriched explanation block placed above the original explanation. */
export function annotateExplanation(orig: string, analysis: QuestionAnalysisDto): string {
  const lines: string[] = [];
  const bars = '━'.repeat(45);
  lines.push(bars);
  if (analysis.matched.length === 0) {
    lines.push('🔍 পাবলিক নিয়োগ পরীক্ষায় অনুরূপ প্রশ্ন: খোঁজা ডাটাবেসে কোনো মিল পাওয়া যায়নি।');
  } else {
    lines.push(`🔍 পাবলিক নিয়োগ পরীক্ষায় অনুরূপ প্রশ্ন পাওয়া গেছে — ${bn(analysis.matchCount)}টি মিল:`);
    const seen = new Set<string>();
    let shown = 0;
    for (const m of analysis.matched) {
      const key = m.setTitle + '|' + m.topics;
      if (seen.has(key)) continue;
      seen.add(key);
      const topicName = (m.topics || '').split('\n').map(x => x.trim()).filter(Boolean)[0] || m.setTitle;
      lines.push(`• টপিক: ${topicName.slice(0, 110)}`);
      lines.push(`  তারিখ: ${isoDate(m.date)} | ক্যাটাগরি: ${m.category} | সাব-ক্যাটাগরি: ${m.subCategory} | মিল: ${m.score}%`);
      shown++;
      if (shown >= 12) break;
    }
    if (seen.size > shown) lines.push(`  …এবং আরো ${bn(seen.size - shown)}টি সেটে অনুরূপ প্রশ্ন আছে।`);
  }
  lines.push(bars);
  lines.push(`🎯 চূড়ান্ত বিশ্লেষণ: এই প্রশ্নটি আগে পাবলিক প্রতিযোগিতামূলক পরীক্ষায় এসেছে কি না — ${analysis.cameInPublicExam ? 'হ্যাঁ' : 'না'}।`);
  if (analysis.cameInPublicExam) {
    lines.push(`পাবলিক নিয়োগ পরীক্ষার নাম ও বছর: ${analysis.examSummary}`);
    lines.push(`সরকারি নিয়োগ পরীক্ষায় অনুরূপ প্রশ্নের সংখ্যা: ${bn(analysis.matchCount)}টি (জব সল্যুশন ক্যাটাগরিতে ${bn(analysis.jobSolutionCount)}টি; প্রাইমারি/NTRCA জব সল্যুশনে ${bn(analysis.primaryJobCount)}টি)।`);
    lines.push(`কীভাবে পরিবর্তিত হয়েছে: ${analysis.modification}`);
  } else {
    lines.push('সরকারি নিয়োগ পরীক্ষায় অনুরূপ প্রশ্নের সংখ্যা: ০টি।');
  }
  lines.push(bars);
  return lines.join('\n') + '\n\n' + (orig || '');
}

export function generateSeedFile(input: SeedSetInput, analyses: Map<string, QuestionAnalysisDto>): string {
  const info = extractExamInfo(input.topics, input.date);
  const out: string[] = [];
  out.push("import { PrismaClient } from '@prisma/client';");
  out.push('');
  out.push('const prisma = new PrismaClient();');
  out.push(`const questionSetId = ${q(input.id)};`);
  out.push('');
  out.push('async function main() {');
  out.push('  await prisma.question.createMany({');
  out.push('    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  out.push(`    // Exam: ${info.name}`);
  out.push(`    // Sub Exam Category: ${input.subCategory}`);
  out.push(`    // Main Category: ${input.category}`);
  out.push(`    // Question Set: ${input.title}`);
  out.push(`    // Date: ${isoDate(input.date)}`);
  out.push(`    // Topics: ${(input.topics || '').split('\n').map(x => x.trim()).filter(Boolean).slice(0, 3).join(' | ')}`);
  out.push(`    // Questions: ${input.questions.length}`);
  out.push('    // Explanation-এ পূর্ববর্তী পাবলিক পরীক্ষার মিল ও পরিবর্তন বিশ্লেষণ যোগ করা আছে।');
  out.push('    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  out.push('');
  out.push('    data: [');
  for (const ques of input.questions) {
    const analysis = analyses.get(ques.id);
    const explanation = analysis ? annotateExplanation(ques.explanation || '', analysis) : (ques.explanation || '');
    out.push('      {');
    out.push('        questionSetId,');
    out.push(`        slug: ${q(ques.slug)},`);
    out.push(`        questionText: ${q(ques.questionText)},`);
    out.push(`        optionA: ${q(ques.optionA)},`);
    out.push(`        optionB: ${q(ques.optionB)},`);
    out.push(`        optionC: ${q(ques.optionC)},`);
    out.push(`        optionD: ${q(ques.optionD)},`);
    out.push(`        correctAnswer: ${q(ques.correctAnswer)},`);
    out.push('        explanation: `' + esc(explanation) + '`,');
    out.push(`        examName: ${q(ques.examName)},`);
    out.push(`        subject: ${q(ques.subject)},`);
    out.push(`        topic: ${q(ques.topic)},`);
    out.push(`        subTopic: ${q(ques.subTopic)},`);
    out.push(`        sortOrder: ${ques.sortOrder},`);
    out.push('      },');
    out.push('');
  }
  out.push('    ],');
  out.push('');
  out.push('    skipDuplicates: true,');
  out.push('  });');
  out.push(`  console.log('Seeded ${input.questions.length} questions — ${info.name}');`);
  out.push('}');
  out.push('');
  out.push('main().catch((err) => {');
  out.push("  console.error('Seed failed:', err);");
  out.push('  process.exit(1);');
  out.push('});');
  out.push('');
  return out.join('\n');
}

/** Seed file for an arbitrary list of questions selected from the admin search results. */
export function generateQuestionsSeedFile(
  rows: QuestionSeedRow[],
  analyses: Map<string, QuestionAnalysisDto>,
): { fileName: string; content: string } {
  const first = rows[0]!;
  const info = extractExamInfo(first.setTopics, first.setDate);
  const fileName = `search_results__${sanitizeFileName(info.name)}__${bn(rows.length)}_questions.ts`;
  const out: string[] = [];
  out.push("import { PrismaClient } from '@prisma/client';");
  out.push('');
  out.push('const prisma = new PrismaClient();');
  out.push('');
  out.push('async function main() {');
  out.push('  await prisma.question.createMany({');
  out.push('    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  out.push(`    // Source: Admin question search results (${rows.length} questions)`);
  out.push(`    // Exam: ${info.name}`);
  out.push(`    // Sub Exam Category: ${first.subCategory}`);
  out.push(`    // Main Category: ${first.category}`);
  out.push(`    // Explanation-এ পাবলিক পরীক্ষার অনুরূপ প্রশ্নের মিল ও পরিবর্তন বিশ্লেষণ যোগ করা আছে।`);
  out.push('    // ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  out.push('');
  out.push('    data: [');
  for (const ques of rows) {
    const analysis = analyses.get(ques.id);
    const explanation = analysis ? annotateExplanation(ques.explanation || '', analysis) : (ques.explanation || '');
    out.push('      {');
    out.push(`        questionSetId: ${q(ques.setId)},`);
    out.push(`        slug: ${q(ques.slug)},`);
    out.push(`        questionText: ${q(ques.questionText)},`);
    out.push(`        optionA: ${q(ques.optionA)},`);
    out.push(`        optionB: ${q(ques.optionB)},`);
    out.push(`        optionC: ${q(ques.optionC)},`);
    out.push(`        optionD: ${q(ques.optionD)},`);
    out.push(`        correctAnswer: ${q(ques.correctAnswer)},`);
    out.push('        explanation: `' + esc(explanation) + '`,');
    out.push(`        examName: ${q(ques.examName)},`);
    out.push(`        subject: ${q(ques.subject)},`);
    out.push(`        topic: ${q(ques.topic)},`);
    out.push(`        subTopic: ${q(ques.subTopic)},`);
    out.push(`        sortOrder: ${ques.sortOrder},`);
    out.push('      },');
    out.push('');
  }
  out.push('    ],');
  out.push('');
  out.push('    skipDuplicates: true,');
  out.push('  });');
  out.push(`  console.log('Seeded ${rows.length} search-result questions');`);
  out.push('}');
  out.push('');
  out.push('main().catch((err) => {');
  out.push("  console.error('Seed failed:', err);");
  out.push('  process.exit(1);');
  out.push('});');
  out.push('');
  return { fileName, content: out.join('\n') };
}
