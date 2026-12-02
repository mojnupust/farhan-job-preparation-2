/**
 * Exports the entire Farhan MCQ book (all 110 sets / 1,427 questions) as a
 * single Word file, using the same layout as the sub-category booklets.
 *
 * Run: npx tsx --env-file=.env scripts/export_book_single_docx.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

import { DocxService } from '../src/features/docx/domain/docx.service.js';
import { hashDocxStyleConfig } from '../src/features/docx/domain/style-hash.js';
import { DocxStorageService } from '../src/features/docx/infra/docx-storage.service.js';
import { DocxPrismaRepository } from '../src/features/docx/infra/docx.prisma-repository.js';

const OUT = 'D:/products/farhan-mcq/Farhan MCQ Book/Farhan MCQ Book — Complete.docx';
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

const prisma = new PrismaClient();

const sets = await prisma.questionSet.findMany({
  where: { subExamCategory: { examCategoryId: CATEGORY_ID } },
  select: { id: true },
  orderBy: [{ subExamCategory: { name: 'asc' } }, { date: 'asc' }],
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

const service = new DocxService(
  new DocxPrismaRepository(prisma),
  {} as never,
  new DocxStorageService({} as never, 'farhan-mcq-storage'),
);

const { buffer, questionCount } = await service.buildDocxBuffer(
  sets.map((s) => s.id),
  styleConfig.id,
  undefined,
  false, // no previous-exam tags
);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, buffer);
console.log('[DONE]', JSON.stringify({ output: OUT, sets: sets.length, questions: questionCount, bytes: buffer.length }));
await prisma.$disconnect();
