/**
 * Rebuilds the complete book with the generator's PLAIN (black & white)
 * template, keeping exactly the current question content and options:
 * full explanations, answers hidden, previous-exam tags off.
 * Sets follow the original book order: sub-category sort_order, then set id.
 *
 * Run: npx tsx --env-file=.env scripts/rebuild_book_plain.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

import { DocxService } from '../src/features/docx/domain/docx.service.js';
import { hashDocxStyleConfig } from '../src/features/docx/domain/style-hash.js';
import { DocxStorageService } from '../src/features/docx/infra/docx-storage.service.js';
import { DocxPrismaRepository } from '../src/features/docx/infra/docx.prisma-repository.js';

const OUT = 'D:/products/farhan-mcq/Farhan MCQ Book Part 2/Farhan MCQ Book — Complete.docx';
const CATEGORY = 'examcat_farhan_mcq_book';

const styleFields = {
  templateStyle: 'PLAIN' as const,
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
  where: { subExamCategory: { examCategoryId: CATEGORY } },
  select: { id: true, subExamCategoryId: true },
  orderBy: [{ subExamCategory: { sortOrder: 'asc' } }, { id: 'asc' }],
});
const order = new Map(
  (await prisma.subExamCategory.findMany({
    where: { examCategoryId: CATEGORY },
    select: { id: true, sortOrder: true },
  })).map((c) => [c.id, c.sortOrder]),
);
const sorted = [...sets].sort((a, b) =>
  (order.get(a.subExamCategoryId) ?? 0) - (order.get(b.subExamCategoryId) ?? 0) ||
  a.id.localeCompare(b.id),
);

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
  sorted.map((s) => s.id),
  styleConfig.id,
  undefined,
  false,
);

fs.mkdirSync(path.dirname(OUT), { recursive: true });
if (fs.existsSync(OUT)) {
  const backup = OUT.replace(/\.docx$/, '.before-plain-redesign.docx');
  fs.copyFileSync(OUT, backup);
}
fs.writeFileSync(OUT, buffer);
console.log('[DONE]', JSON.stringify({
  output: OUT, sets: sorted.length, questions: questionCount, bytes: buffer.length,
  template: styleFields.templateStyle, columns: styleFields.columnCount,
}));
await prisma.$disconnect();
