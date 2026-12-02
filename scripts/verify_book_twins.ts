import fs from 'node:fs';
import JSZip from 'jszip';
const dir = 'D:/products/farhan-mcq/Farhan MCQ Book Part 2';
for (const name of ['Farhan MCQ Book — Complete.before-plain-redesign.docx', 'Farhan MCQ Book — Complete (Colour).docx', 'Farhan MCQ Book — Complete (Black & White).docx']) {
  const p = `${dir}/${name}`;
  const zip = await JSZip.loadAsync(fs.readFileSync(p));
  const xml = await zip.file('word/document.xml')!.async('string');
  const colours = [...new Set([...xml.matchAll(/w:(?:color|fill)="([0-9A-Fa-f]{6})"/g)].map((m) => m[1]))];
  console.log(JSON.stringify({
    file: name,
    bytes: fs.statSync(p).size,
    distinctColours: colours.length,
    colours: colours.slice(0, 12),
    twoColumn: /<w:cols[^>]*w:num="2"/.test(xml),
    pageRefs: (xml.match(/PAGEREF/g) || []).length,
  }));
}
