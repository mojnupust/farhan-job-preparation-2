/**
 * Merges the colour booklets at SET level: extracts each set section from the
 * booklets, sorts all 110 sets by sub-category sort_order then set number,
 * and writes one colour DOCX plus a black-and-white twin.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import JSZip from 'jszip';

const SRC = 'D:/products/Farhan MCQ Book';
const COLOUR_OUT = path.join(SRC, 'Farhan MCQ Book — Merged (Colour).docx');
const BW_OUT = path.join(SRC, 'Farhan MCQ Book — Merged (Black & White).docx');
const PAGE_BREAK = '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
const safe = (s: string) => s.replace(/[<>:"/\\|?*\r\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
const text = (s: string) => [...s.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');

const prisma = new PrismaClient();
const sets = await prisma.questionSet.findMany({
  where: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } },
  select: {
    id: true, title: true,
    subExamCategory: { select: { name: true, sortOrder: true } },
  },
});
const cats = await prisma.subExamCategory.findMany({
  where: { examCategoryId: 'examcat_farhan_mcq_book' },
  orderBy: { sortOrder: 'asc' },
  select: { name: true },
});
await prisma.$disconnect();

const keyIds = new Map<string, string[]>();
for (const s of sets) {
  const key = s.title;
  if (!keyIds.has(key)) keyIds.set(key, []);
  keyIds.get(key)!.push(s.id);
}
for (const ids of keyIds.values()) ids.sort();
const metaById = new Map(sets.map((s) => [s.id, s]));
const idsByCat = new Map<string, string[]>();
for (const s of sets) {
  const name = s.subExamCategory.name;
  if (!idsByCat.has(name)) idsByCat.set(name, []);
  idsByCat.get(name)!.push(s.id);
}
for (const ids of idsByCat.values()) ids.sort();

const byName = new Map(
  fs.readdirSync(SRC).filter((f) => f.endsWith('.docx') && !f.includes('Merged'))
    .map((f) => [f.replace(/\.docx$/, ''), f]),
);

type Block = { order: number; id: string; xml: string };

let baseZip: JSZip | null = null;
let baseXml = '';
let sectPr = '';
const blocks: Block[] = [];
const keySeen = new Map<string, number>();
const unknown: string[] = [];

for (const cat of cats) {
  const file = byName.get(safe(cat.name));
  if (!file) throw new Error(`Missing booklet: ${cat.name}`);
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(SRC, file)));
  const xml = await zip.file('word/document.xml')!.async('string');
  if (!baseZip) {
    baseZip = zip; baseXml = xml;
    sectPr = (xml.match(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/) || [''])[0];
  }
  const body = (xml.match(/<w:body>([\s\S]*?)<\/w:body>/)?.[1] || '')
    .replace(/<w:sectPr\b[\s\S]*?<\/w:sectPr>/g, '');

  const paragraphs = [...body.matchAll(/<w:p\b[^>]*>(?:(?!<w:p\b)[\s\S])*?<\/w:p>/g)];
  const barPositions: number[] = [];
  paragraphs.forEach((pm) => {
    const t = text(pm[0]).trim();
    if (t.includes('  •  ') && /\d{2}\/\d{2}\/\d{4}/.test(t)) barPositions.push(pm.index!);
  });
  if (barPositions.length === 0) {
    // Fallback: this booklet has no meta bars — split where the question
    // numbering resets to ১ and assign that sub-category's set IDs in order.
    const resets: number[] = [];
    paragraphs.forEach((pm) => {
      const t = text(pm[0]).trim();
      if (/^১\.\s/.test(t)) resets.push(pm.index!);
    });
    if (resets.length === 0) { unknown.push(`no bars: ${cat.name}`); continue; }
    const ids = idsByCat.get(cat.name) ?? [];
    const leading = body.slice(0, resets[0]!);
    for (let i = 0; i < resets.length; i++) {
      const start = resets[i]!;
      const end = i + 1 < resets.length ? resets[i + 1]! : body.length;
      const id = ids[i] ?? ids[ids.length - 1];
      if (!id) continue;
      blocks.push({
        order: metaById.get(id)!.subExamCategory.sortOrder,
        id,
        xml: (i === 0 ? leading : '') + body.slice(start, end),
      });
    }
    continue;
  }
  const leading = body.slice(0, barPositions[0]!);

  for (let i = 0; i < barPositions.length; i++) {
    const start = barPositions[i]!;
    const end = i + 1 < barPositions.length ? barPositions[i + 1]! : body.length;
    const chunk = (i === 0 ? leading : '') + body.slice(start, end);
    const metaEnd = body.indexOf('</w:p>', start) + 6;
    const barText = text(body.slice(start, metaEnd)).trim()
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"');
    const key = barText.split('  •  ')[0]!.trim();
    const ids = keyIds.get(key);
    if (!ids || ids.length === 0) { unknown.push(key); continue; }
    const n = keySeen.get(key) ?? 0;
    keySeen.set(key, n + 1);
    const id = ids[Math.min(n, ids.length - 1)]!;
    blocks.push({ order: metaById.get(id)!.subExamCategory.sortOrder, id, xml: chunk });
  }
}
if (!baseZip) throw new Error('No source booklets');
if (unknown.length) console.log('[WARN] unknown bars', unknown.slice(0, 10));

blocks.sort((a, b) => a.order - b.order || Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')));
const mergedBody = blocks.map((b) => b.xml).join(PAGE_BREAK);
const mergedXml = baseXml.replace(/<w:body>[\s\S]*?<\/w:body>/, `<w:body>${mergedBody}${sectPr}</w:body>`);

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

console.log('[DONE]', JSON.stringify({
  blocks: blocks.length,
  firstIds: blocks.slice(0, 5).map((b) => b.id),
  lastIds: blocks.slice(-3).map((b) => b.id),
  colourBytes: fs.statSync(COLOUR_OUT).size,
  bwBytes: fs.statSync(BW_OUT).size,
}));
