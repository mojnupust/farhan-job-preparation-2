import JSZip from 'jszip';
import { Packer } from 'docx';
import { PrismaClient } from '@prisma/client';

import { buildDocument } from '../src/features/docx/domain/render/build-docx.js';
import { normalizePreviousYearExams } from '../src/shared/utils/previous-year-exams.js';
import type { DocxBuildOptions, DocxSetInput } from '../src/features/docx/domain/types.js';

const prisma = new PrismaClient();
const rows = await prisma.question.findMany({
  where: { questionSetId: 'qset_book_002' },
  orderBy: { sortOrder: 'asc' },
});
const set = await prisma.questionSet.findUniqueOrThrow({
  where: { id: 'qset_book_002' },
  select: { title: true, subject: true, date: true },
});
const input: DocxSetInput[] = [{
  meta: { title: set.title, subject: set.subject, date: set.date },
  questions: rows.map((q) => ({
    id: q.id, questionText: q.questionText,
    optionA: q.optionA, optionB: q.optionB, optionC: q.optionC, optionD: q.optionD,
    correctAnswer: q.correctAnswer, explanation: q.explanation,
    previousYearExams: normalizePreviousYearExams(q.previousYearExams),
    slug: q.slug, sortOrder: q.sortOrder,
  })),
}];

const base: DocxBuildOptions = {
  templateStyle: 'COLORFUL', columnCount: 1, fontSizePt: null, fontBn: 'Kalpurush',
  brandName: 'Farhan MCQ', brandSubtitle: 'farhanmcq.com', footerText: 'test',
  showAnswer: true, showExplanation: true, explanationMaxChars: 400,
  siteBaseUrl: 'https://www.farhanmcq.com',
};

async function xmlFor(max: number) {
  const buffer = await Packer.toBuffer(buildDocument(input, { ...base, explanationMaxChars: max }));
  const zip = await JSZip.loadAsync(buffer);
  return zip.file('word/document.xml')!.async('string');
}

const short = await xmlFor(400);
const full = await xmlFor(2000);
const result = {
  short: {
    hasTagLabel: short.includes('পূর্ববর্তী পরীক্ষা'),
    hasYear: /\(20\d{2}\)/.test(short),
    hasLink: short.includes('অনলাইনে পড়ুন') || short.includes('বিস্তারিত ব্যাখ্যা পড়ুন'),
  },
  full: {
    hasTagLabel: full.includes('পূর্ববর্তী পরীক্ষা'),
    hasYear: /\(20\d{2}\)/.test(full),
    hasLink: full.includes('অনলাইনে পড়ুন') || full.includes('বিস্তারিত ব্যাখ্যা পড়ুন'),
  },
  sampleExam: rows[0] && normalizePreviousYearExams(rows[0].previousYearExams)[0],
};
console.log(JSON.stringify(result));
await prisma.$disconnect();
