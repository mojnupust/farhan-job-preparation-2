import fs from 'node:fs';
import JSZip from 'jszip';
const dir = 'D:/products/Farhan MCQ Book';
const text = (s: string) => [...s.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');
for (const name of ['Farhan MCQ Book — Merged (Colour).docx', 'Farhan MCQ Book — Merged (Black & White).docx']) {
  const p = `${dir}/${name}`;
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  const xml = await zip.file('word/document.xml')!.async('string');
  const bars = [...xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)]
    .map((m) => text(m[1]).trim())
    .filter((t) => t.includes('  •  '));
  console.log(JSON.stringify({
    file: name, bytes: fs.statSync(p).size,
    numberChips: (xml.match(/w:fill="E53935"/g) || []).length,
    sectionBars: bars.length,
    firstBars: bars.slice(0, 3),
    lastBars: bars.slice(-2),
    twoColumn: /<w:cols[^>]*w:num="2"/.test(xml),
  }));
}
