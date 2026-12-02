/**
 * Creates a black-and-white twin of the colour complete book.
 * Layout, sequence, TOC and page numbers are untouched — only ink/shading
 * colours are normalised to black/white.
 */
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';

const DIR = 'D:/products/farhan-mcq/Farhan MCQ Book Part 2';
const COLOUR_SRC = path.join(DIR, 'Farhan MCQ Book — Complete.before-plain-redesign.docx');
const COLOUR_OUT = path.join(DIR, 'Farhan MCQ Book — Complete (Colour).docx');
const BW_OUT = path.join(DIR, 'Farhan MCQ Book — Complete (Black & White).docx');

const source = fs.readFileSync(COLOUR_SRC);
// Keep the colour original byte-for-byte.
fs.writeFileSync(COLOUR_OUT, source);
const zip = await JSZip.loadAsync(source);
for (const name of Object.keys(zip.files)) {
  if (!/^word\/.*\.xml$/.test(name)) continue;
  let xml = await zip.files[name]!.async('string');
  xml = xml
    .replace(/<w:color\b[^>]*\/>/g, '<w:color w:val="000000"/>')
    .replace(/w:color="[0-9A-Fa-f]{6}"/g, 'w:color="000000"')
    .replace(/w:fill="[0-9A-Fa-f]{6}"/g, 'w:fill="FFFFFF"');
  zip.file(name, xml);
}
fs.writeFileSync(BW_OUT, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));

const bw = await JSZip.loadAsync(fs.readFileSync(BW_OUT));
const xml = await bw.file('word/document.xml')!.async('string');
const colours = new Set([...xml.matchAll(/w:(?:color|fill)="([0-9A-Fa-f]{6})"/g)].map((m) => m[1]));
console.log('[DONE]', JSON.stringify({
  colour: COLOUR_OUT,
  blackWhite: BW_OUT,
  coloursInBwDocument: [...colours],
  twoColumn: /<w:cols[^>]*w:num="2"/.test(xml),
  pageRefs: (xml.match(/PAGEREF/g) || []).length,
  bytes: fs.statSync(BW_OUT).size,
}));
