import fs from 'node:fs';
import JSZip from 'jszip';
const p = 'D:/products/farhan-mcq/Farhan MCQ Book Part 2/Farhan MCQ Book — Complete.docx';
const zip = await JSZip.loadAsync(fs.readFileSync(p));
const xml = await zip.file('word/document.xml')!.async('string');
const text = (s: string) => [...s.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)].map((m) => m[1]).join('');
const body = xml.match(/<w:body>([\s\S]*)<\/w:body>/)?.[1] ?? '';
const headings = [...body.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)]
  .map((m) => m[1])
  .filter((pXml) => /w:pStyle w:val="Heading[123]"/.test(pXml))
  .map(text);
const idxOf = (needle: string) => headings.findIndex((h) => h.includes(needle));
console.log(JSON.stringify({
  bytes: fs.statSync(p).size,
  parts: Object.keys(zip.files).length,
  headings: headings.length,
  chapter1: headings[idxOf('অধ্যায় ১: বাংলা')],
  chapter2: headings[idxOf('অধ্যায় ২: ইংরেজি')],
  chapter3: headings[idxOf('অধ্যায় ৩: গণিত')],
  chapter4: headings[idxOf('অধ্যায় ৪: সাধারণ জ্ঞান')],
  chaptersInOrder: idxOf('অধ্যায় ১: বাংলা') < idxOf('অধ্যায় ২: ইংরেজি')
    && idxOf('অধ্যায় ২: ইংরেজি') < idxOf('অধ্যায় ৩: গণিত')
    && idxOf('অধ্যায় ৩: গণিত') < idxOf('অধ্যায় ৪: সাধারণ জ্ঞান'),
  toc: xml.includes('TOC'),
  updateFields: (await zip.file('word/settings.xml')!.async('string')).includes('updateFields'),
  footerParts: Object.keys(zip.files).filter((f) => /^word\/footer\d+\.xml$/.test(f)).length,
  headerParts: Object.keys(zip.files).filter((f) => /^word\/header\d+\.xml$/.test(f)).length,
  footerHasPage: (await zip.file('word/footer1.xml')!.async('string')).includes('PAGE'),
  questionBlocks: (xml.match(/D1495B/g) || []).length,
  coverNavy: xml.includes('0B1F3A'),
  copyrighted: xml.includes('কপিরাইট ও আইনি সতর্কতা'),
  utsorgo: xml.includes('উৎসর্গ'),
}));
await prismaDummy();
async function prismaDummy() {}
