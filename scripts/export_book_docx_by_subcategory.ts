/**
 * Exports every Farhan MCQ book question set as DOCX, grouped by sub-exam
 * category: one Word file per category inside "Farhan MCQ Book/".
 *
 * Run: npx tsx --env-file=.env scripts/export_book_docx_by_subcategory.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

import { DocxService } from '../src/features/docx/domain/docx.service.js';
import { hashDocxStyleConfig } from '../src/features/docx/domain/style-hash.js';
import { DocxStorageService } from '../src/features/docx/infra/docx-storage.service.js';
import { DocxPrismaRepository } from '../src/features/docx/infra/docx.prisma-repository.js';

const OUT_DIR = 'D:/products/farhan-mcq/Farhan MCQ Book';
const CATEGORY_ID = 'examcat_farhan_mcq_book';

const styleFields = {
  templateStyle: 'COLORFUL' as const,
  columnCount: 2 as const,
  fontSizePt: null,
  fontBn: 'Kalpurush',
  brandName: 'Farhan MCQ',
  brandSubtitle: 'farhanmcq.com',
  footerText: 'নিয়মিত অনুশীলন করতে ফলো করুন — Farhan MCQ',
  showAnswer: false,
  showExplanation: true,
  explanationMaxChars: 100000,
  siteBaseUrl: 'https://farhanmcq.com',
};

function safeFileName(name: string): string {
  return (
    name
      .replace(/[<>:"/\\|?*\r\n]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120) || 'question_set'
  );
}

const prisma = new PrismaClient();

const subCategories = await prisma.subExamCategory.findMany({
  where: { examCategoryId: CATEGORY_ID },
  select: {
    id: true,
    name: true,
    questionSets: {
      select: { id: true },
      orderBy: { date: 'asc' },
    },
  },
  orderBy: { name: 'asc' },
});

const creator =
  (await prisma.user.findFirst({ where: { role: 'ADMIN' }, select: { id: true } })) ??
  (await prisma.user.findFirst({ select: { id: true } }));
if (!creator) throw new Error('No user found to own the export style config');

const configHash = hashDocxStyleConfig(styleFields);
let styleConfig = await prisma.docxStyleConfig.findUnique({ where: { configHash } });
if (!styleConfig) {
  styleConfig = await prisma.docxStyleConfig.create({
    data: { ...styleFields, configHash, createdBy: creator.id },
  });
}

const repository = new DocxPrismaRepository(prisma);
const service = new DocxService(
  repository,
  {} as never,
  new DocxStorageService({} as never, 'farhan-mcq-storage'),
);

fs.mkdirSync(OUT_DIR, { recursive: true });

const written: Array<{ file: string; subCategory: string; sets: number; bytes: number }> = [];
for (const sub of subCategories) {
  if (sub.questionSets.length === 0) continue;
  const { buffer, questionCount } = await service.buildDocxBuffer(
    sub.questionSets.map((s) => s.id),
    styleConfig.id,
    undefined,
    false, // no previous-exam tags in the book booklets
  );
  const file = `${safeFileName(sub.name)}.docx`;
  const target = path.join(OUT_DIR, file);
  for (let attempt = 1; attempt <= 10; attempt++) {
    try {
      fs.writeFileSync(target, buffer);
      break;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt === 10 || (code !== 'EBUSY' && code !== 'EPERM')) throw e;
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  written.push({ file, subCategory: sub.name, sets: sub.questionSets.length, bytes: buffer.length });
  console.log(`[WRITE] ${file} — ${sub.questionSets.length} set(s), ${questionCount} questions`);
}

const summary = {
  exportedAt: new Date().toISOString(),
  outputDirectory: OUT_DIR,
  files: written.length,
  totalSets: written.reduce((a, w) => a + w.sets, 0),
  totalBytes: written.reduce((a, w) => a + w.bytes, 0),
  styleConfig: {
    templateStyle: styleFields.templateStyle,
    columnCount: styleFields.columnCount,
    showAnswer: styleFields.showAnswer,
    showExplanation: styleFields.showExplanation,
    explanationMaxChars: styleFields.explanationMaxChars,
    showPreviousExamTags: false,
  },
};
fs.writeFileSync(path.join(OUT_DIR, 'export-summary.json'), JSON.stringify(summary, null, 2));
console.log('[DONE]', JSON.stringify(summary));
await prisma.$disconnect();
