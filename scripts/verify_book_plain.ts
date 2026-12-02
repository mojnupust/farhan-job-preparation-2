import fs from 'node:fs';
import JSZip from 'jszip';
const p = 'D:/products/farhan-mcq/Farhan MCQ Book Part 2/Farhan MCQ Book — Complete.docx';
const zip = await JSZip.loadAsync(fs.readFileSync(p));
const xml = await zip.file('word/document.xml')!.async('string');
const text = (s: string) => [...s.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');
const titles: string[] = [];
for (const m of xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
  const t = text(m[1]).trim();
  if (t.startsWith('সাহিত্য · আধুনিক') || t.startsWith('ব্যাকরণ ·') || t.startsWith('Vocabulary') || t.startsWith('পাটিগণিত') || t.startsWith('কম্পিউটার ও ICT')) titles.push(t);
}
console.log(JSON.stringify({
  bytes: fs.statSync(p).size,
  colors: { navy: xml.includes('184A6B'), red: xml.includes('E53935'), black: xml.includes('000000') },
  twoColumn: /<w:cols[^>]*w:num="2"/.test(xml),
  explanationHeads: (xml.match(/ব্যাখ্যা:/g) || []).length,
  answerLines: (xml.match(/উত্তর:/g) || []).length,
  tagLines: (xml.match(/পূর্ববর্তী পরীক্ষা/g) || []).length,
  firstTitles: titles.slice(0, 4),
  titleCount: titles.length,
  banglaBeforeEnglish: titles.findIndex((t) => /[অ-হ]/.test(t)) >= 0 && titles.findIndex((t) => t === 'Vocabulary') > titles.findIndex((t) => t.startsWith('সাহিত্য · আধুনিক')),
  headers: Object.keys(zip.files).filter((f) => /^word\/header\d+\.xml$/.test(f)).length,
  footers: Object.keys(zip.files).filter((f) => /^word\/footer\d+\.xml$/.test(f)).length,
}));
