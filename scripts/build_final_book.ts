/**
 * 1) Generates every book question set as its own colour DOCX (2 columns,
 *    answers hidden, full explanations, no previous-exam tags) into a new
 *    folder, named with a numeric sequence prefix.
 * 2) Merges those files in that exact order into one book DOCX.
 *
 * Run: npx tsx --env-file=.env scripts/build_final_book.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import JSZip from 'jszip';

import { DocxService } from '../src/features/docx/domain/docx.service.js';
import { hashDocxStyleConfig } from '../src/features/docx/domain/style-hash.js';
import { DocxStorageService } from '../src/features/docx/infra/docx-storage.service.js';
import { DocxPrismaRepository } from '../src/features/docx/infra/docx.prisma-repository.js';

const DIR = 'D:/products/Farhan MCQ Book Final';
const BOOK = path.join(DIR, 'Farhan MCQ Book — Final.docx');
const CATEGORY = 'examcat_farhan_mcq_book';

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

const safe = (s: string) =>
  s.replace(/[<>:"/\\|?*\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);

const prisma = new PrismaClient();
const sets = await prisma.questionSet.findMany({
  where: { subExamCategory: { examCategoryId: CATEGORY } },
  select: {
    id: true, title: true,
    subExamCategory: { select: { sortOrder: true } },
  },
  orderBy: [{ subExamCategory: { sortOrder: 'asc' } }, { id: 'asc' }],
});
const ordered = [...sets].sort((a, b) =>
  a.subExamCategory.sortOrder - b.subExamCategory.sortOrder ||
  Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')),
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

fs.mkdirSync(DIR, { recursive: true });
const files: string[] = [];
let questionCount = 0;
for (let i = 0; i < ordered.length; i++) {
  const s = ordered[i]!;
  const { buffer, questionCount: n } = await service.buildDocxBuffer(
    [s.id], styleConfig.id, undefined, false,
  );
  questionCount += n;
  const name = `${String(i + 1).padStart(3, '0')}_${safe(s.title)}.docx`;
  const file = path.join(DIR, name);
  fs.writeFileSync(file, buffer);
  files.push(file);
  if ((i + 1) % 20 === 0) console.log(`[PROGRESS] ${i + 1}/${ordered.length}`);
}

// Merge sequentially by concatenating Word bodies.
const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
let baseXml = '';
let baseZip: JSZip | null = null;
let sectPr = '';
const parts: string[] = [];
for (const file of files) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const xml = await zip.file('word/document.xml')!.async('string');
  if (!baseZip) {
    baseZip = zip; baseXml = xml;
    sectPr = (xml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/) || [''])[0];
  }
  let inner = (xml.match(/<w:body>([\s\S]*?)<\/w:body>/)?.[1] || '')
    .replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g, '');
  if (parts.length) inner = PAGE_BREAK + inner;
  parts.push(inner);
}
if (!baseZip) throw new Error('No files generated');
const merged = baseXml.replace(/<w:body>[\s\S]*?<\/w:body>/, `<w:body>${parts.join('')}${sectPr}</w:body>`);
baseZip.file('word/document.xml', merged);
fs.writeFileSync(BOOK, await baseZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

await prisma.$disconnect();
const xml = await JSZip.loadAsync(fs.readFileSync(BOOK)).then((z) => z.file('word/document.xml')!.async('string'));
console.log('[DONE]', JSON.stringify({
  folder: DIR, setFiles: files.length, questions: questionCount,
  book: BOOK, bookBytes: fs.statSync(BOOK).size,
  twoColumn: /<w:cols[^>]*w:num="2"/.test(xml),
  numberChips: (xml.match(/w:fill="E53935"/g) || []).length,
  answerLines: (xml.match(/উত্তর:/g) || []).length,
  tagLines: (xml.match(/পূর্ববর্তী পরীক্ষা/g) || []).length,
}));
