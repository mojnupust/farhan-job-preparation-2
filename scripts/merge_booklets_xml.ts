/**
 * Merges all 42 colour booklets into one DOCX by concatenating their Word
 * bodies in original book order. Preserves every question and the 2-column
 * section setup. Then writes a black-and-white twin of the merged file.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import JSZip from 'jszip';

const SRC = 'D:/products/Farhan MCQ Book';
const COLOUR_OUT = path.join(SRC, 'Farhan MCQ Book — Merged (Colour).docx');
const BW_OUT = path.join(SRC, 'Farhan MCQ Book — Merged (Black & White).docx');
const safe = (s: string) =>
  s.replace(/[<>:"/\\|?*\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

const prisma = new PrismaClient();
const cats = await prisma.subExamCategory.findMany({
  where: { examCategoryId: 'examcat_farhan_mcq_book' },
  orderBy: { sortOrder: 'asc' },
  select: { name: true },
});
await prisma.$disconnect();
const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.docx') && !f.includes('Merged'));
const byName = new Map(files.map((f) => [f.replace(/\.docx$/, ''), f]));
const ordered = cats.map((c) => {
  const f = byName.get(safe(c.name));
  if (!f) throw new Error(`Missing booklet for ${c.name}`);
  return path.join(SRC, f);
});

const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
let baseZip: JSZip | null = null;
let baseXml = '';
let bodyParts: string[] = [];
let sectPr = '';

for (const file of ordered) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const xml = await zip.file('word/document.xml')!.async('string');
  const body = xml.match(/<w:body>([\s\S]*?)<\/w:body>/)?.[1] ?? '';
  const finalSect = body.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/)?.[0] ?? '';
  if (!baseZip) { baseZip = zip; baseXml = xml; sectPr = finalSect; }
  let inner = body.replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g, '');
  if (bodyParts.length) inner = PAGE_BREAK + inner;
  bodyParts.push(inner);
}
if (!baseZip) throw new Error('No booklets found');

const mergedXml = baseXml.replace(
  /<w:body>[\s\S]*?<\/w:body>/,
  `<w:body>${bodyParts.join('')}${sectPr}</w:body>`,
);
baseZip.file('word/document.xml', mergedXml);
const colourBuffer = await baseZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
fs.writeFileSync(COLOUR_OUT, colourBuffer);

const bwZip = await JSZip.loadAsync(colourBuffer);
for (const name of Object.keys(bwZip.files)) {
  if (!/^word\/.*\.xml$/.test(name)) continue;
  let x = await bwZip.files[name]!.async('string');
  x = x
    .replace(/<w:color\b[^>]*\/>/g, '<w:color w:val="000000"/>')
    .replace(/w:color="[0-9A-Fa-f]{6}"/g, 'w:color="000000"')
    .replace(/w:fill="[0-9A-Fa-f]{6}"/g, 'w:fill="FFFFFF"');
  bwZip.file(name, x);
}
fs.writeFileSync(BW_OUT, await bwZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

for (const f of [COLOUR_OUT, BW_OUT]) {
  const z = await JSZip.loadAsync(fs.readFileSync(f));
  const x = await z.file('word/document.xml')!.async('string');
  console.log(JSON.stringify({
    file: path.basename(f), bytes: fs.statSync(f).size,
    bars: (x.match(/w:fill="184A6B"|w:fill="FFFFFF"/g) || []).length,
    explanationHeads: (x.match(/ব্যাখ্যা:/g) || []).length,
    twoColumn: /<w:cols[^>]*w:num="2"/.test(x),
    parts: Object.keys(z.files).length,
  }));
}
