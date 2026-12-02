/**
 * Builds the redesigned "Farhan MCQ Book — Complete" DOCX.
 * Front matter follows the original roadmap book; Part 2 follows DB sort_order:
 * Bangla → English → Math → General Knowledge, topic → sub-topic → set order.
 */
import fs from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import {
  AlignmentType, BorderStyle, Document, Footer, HeadingLevel, PageBreak, PageNumber,
  Packer, Paragraph, ShadingType, Table, TableCell, TableOfContents, TableRow,
  TextRun, VerticalAlign, WidthType,
} from 'docx';

const OUT = 'D:/products/farhan-mcq/Farhan MCQ Book Part 2/Farhan MCQ Book — Complete.docx';
const CATEGORY = 'examcat_farhan_mcq_book';

const NAVY = '0B1F3A', TEAL = '0A7C87', GOLD = 'E0A100', RED = 'D1495B';
const INK = '1B2A41', MUTED = '5B6B82', LIGHT = 'F3F6FA', TEAL_L = 'E3F2F4';
const GOLD_L = 'FFF1D6', WHITE = 'FFFFFF', RED_L = 'FDECEC';
const BN = 'Hind Siliguri', BNS = 'Hind Siliguri SemiBold';
const BD = '০১২৩৪৫৬৭৮৯'.split('');
const bnNum = (n: number) => String(n).replace(/\d/g, (d) => BD[Number(d)]!);

const prisma = new PrismaClient();

const cats = await prisma.subExamCategory.findMany({
  where: { examCategoryId: CATEGORY },
  orderBy: { sortOrder: 'asc' },
  include: {
    questionSets: {
      orderBy: { id: 'asc' },
      include: {
        questions: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] },
      },
    },
  },
});

const subjectOf = (order: number) =>
  order <= 14 ? 'বাংলা' : order <= 22 ? 'ইংরেজি' : order <= 28 ? 'গণিত' : 'সাধারণ জ্ঞান';

type SetWithQuestions = (typeof cats)[number]['questionSets'][number];
type Q = SetWithQuestions['questions'][number];
const examCount = (q: Q) => {
  const v = q.previousYearExams as unknown;
  return Array.isArray(v) ? v.length : 0;
};

const run = (text: string, o: Record<string, unknown> = {}) =>
  new TextRun({ text, font: BN, color: INK, size: 20, ...o } as never);
const p = (text: string, o: Record<string, unknown> = {}) =>
  new Paragraph({
    children: [run(text, (o.run as Record<string, unknown>) ?? {})],
    ...(o.para as Record<string, unknown>) ?? {},
  } as never);
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

const cell = (children: Paragraph[], fill?: string, width?: number) =>
  new TableCell({
    children,
    ...(fill ? { shading: { type: ShadingType.CLEAR, fill } } : {}),
    ...(width ? { width: { size: width, type: WidthType.PERCENTAGE } } : {}),
    margins: { top: 90, bottom: 90, left: 120, right: 120 },
    verticalAlign: VerticalAlign.CENTER,
  } as never);
const cellText = (text: string, fill?: string, bold = false, color = INK, width?: number) =>
  cell([new Paragraph({ children: [run(text, { bold, color, size: 19 })] } as never)], fill, width);

const table = (rows: TableRow[], width = 100) =>
  new Table({ width: { size: width, type: WidthType.PERCENTAGE }, rows } as never);

const heading = (text: string, level: 1 | 2 | 3, color = level === 1 ? NAVY : TEAL) =>
  new Paragraph({
    heading: level === 1 ? HeadingLevel.HEADING_1 : level === 2 ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
    spacing: { before: level === 1 ? 300 : 200, after: 120 },
    children: [run(text, { bold: true, color, size: level === 1 ? 34 : level === 2 ? 26 : 22, font: BNS })],
  } as never);

// ---------- Front matter ----------
const front: Paragraph[] = [];

// Cinematic cover block
front.push(table([
  new TableRow({
    children: [cell([
      new Paragraph({ spacing: { before: 900 }, children: [run('FARHAN MCQ  ·  SERIES 02', { bold: true, color: GOLD, size: 22, font: BNS })] } as never),
      new Paragraph({ spacing: { before: 500, after: 120 }, children: [run('Farhan MCQ Book', { bold: true, color: WHITE, size: 72, font: BNS })] } as never),
      new Paragraph({ spacing: { after: 260 }, children: [run('সম্পূর্ণ প্রশ্নব্যাংক ও বিশ্লেষণ', { bold: true, color: GOLD, size: 34, font: BNS })] } as never),
      new Paragraph({ spacing: { after: 160 }, children: [run('১,৪২৭টি প্রশ্ন  ·  ১১০টি সেট  ·  ৪২টি টপিক', { color: WHITE, size: 24 })] } as never),
      new Paragraph({ spacing: { after: 160 }, children: [run('বাংলা → ইংরেজি → গণিত → সাধারণ জ্ঞান', { color: WHITE, size: 22 })] } as never),
      new Paragraph({ spacing: { before: 900 }, children: [run('দ্বিতীয় সংস্করণ  ·  ২০২৬', { color: WHITE, size: 20 })] } as never),
      new Paragraph({ spacing: { after: 400 }, children: [run('Farhan MCQ  ·  farhanmcq.com', { bold: true, color: GOLD, size: 22, font: BNS })] } as never),
    ], NAVY, 100)],
    height: { value: 13000, rule: 'atLeast' },
  } as never),
]));
front.push(pageBreak());

// Copyright / legal notice
front.push(heading('কপিরাইট ও আইনি সতর্কতা', 1));
front.push(p('© ২০২৬ Farhan MCQ। সর্বস্বত্ব সংরক্ষিত।', { run: { bold: true } }));
front.push(table([new TableRow({ children: [cell([
  p('সতর্কীকরণ', { run: { bold: true, color: RED, size: 24, font: BNS } }),
  p('প্রকাশকের লিখিত অনুমতি ছাড়া এই বইয়ের কোনো অংশ—বিশ্লেষণ, চার্ট ও গ্রাফ, টপিক-কাঠামো, সংকলিত প্রশ্নতালিকা কিংবা ব্যাখ্যা—ফটোকপি, স্ক্যান, পিডিএফ বা ছবি আকারে অনুলিপি করা; ফেসবুক, টেলিগ্রাম, হোয়াটসঅ্যাপ, ইউটিউবসহ যেকোনো মাধ্যমে প্রচার, বিক্রয় বা পুনর্বণ্টন করা সম্পূর্ণ নিষিদ্ধ।'),
  p('বাংলাদেশের কপিরাইট আইন, ২০০০ (সংশোধিত) অনুযায়ী অনুমতিবহীন অনুলিপি ও বিতরণ আইনত দণ্ডনীয় অপরাধ। এ ধরনের লঙ্ঘন প্রমাণিত হলে প্রকাশক আইনানুগ ব্যবস্থা গ্রহণের অধিকার সংরক্ষণ করেন।'),
], RED_L, 100)] } as never)]));
front.push(heading('প্রশ্ন ও স্বত্ব সম্পর্কে', 3));
front.push(p('এই বইয়ে ব্যবহৃত প্রশ্নগুলো বিভিন্ন সরকারি ও আধা-সরকারি নিয়োগ পরীক্ষার পূর্ববর্তী প্রশ্ন; মূল প্রশ্নপত্রের স্বত্ব সংশ্লিষ্ট নিয়োগকারী কর্তৃপক্ষের। এই বইয়ের নিজস্ব অবদান হলো প্রশ্নগুলোর শ্রেণিবিন্যাস, পুনরাবৃত্তি-বিশ্লেষণ, প্রায়োরিটি মডেল, চার্ট, নকশা, রোডম্যাপ ও ব্যাখ্যা—এগুলোর স্বত্ব প্রকাশকের।'));
front.push(heading('দায়মুক্তি', 3));
front.push(p('বিশ্লেষণটি Farhan MCQ ডেটাবেসের প্রশ্ন ও উত্তরের ওপর নির্ভরশীল এবং টপিক-শ্রেণিবিন্যাস আংশিকভাবে স্বয়ম্ভূত পদ্ধতিতে করা হয়েছে। পরীক্ষার সিলেবাস, নম্বর বণ্টন ও চলমান তথ্য প্রায়ই পরিবর্তিত হয়; আবেদনের আগে সংশ্লিষ্ট নিয়োগ বিজ্ঞপ্তি ও সর্বশেষ সিলেবাস দেখে নিন। এই বই কোনো পরীক্ষায় সাফল্যের নিশ্চয়তা দেয় না।'));
front.push(p('প্রথম প্রকাশ: ২০২৬  ·  প্রকাশক: Farhan MCQ  ·  farhanmcq.com', { run: { color: MUTED, size: 18 } }));

// Utsorgo
front.push(pageBreak());
front.push(heading('উৎসর্গ', 1, NAVY));
for (const line of [
  'যে তরুণ-তরুণীরা ভোরের আলো ফোটার আগেই বই খোলে,',
  'যাদের প্রতিটি রাত কেটে যায় একটি সরকারি চাকরির স্বপ্নে,',
  'আর যাঁদের বাবা-মা নিঃশব্দে প্রার্থনা করে যান—',
  'এই বই তাদের সবার জন্য।',
]) front.push(p(line, { run: { size: 24, color: INK } }));
front.push(p('— Farhan MCQ পরিবার', { run: { bold: true, color: TEAL, size: 22 } }));

// Advanced analysis tables (real DB data)
front.push(pageBreak());
front.push(heading('এডভান্সড বিশ্লেষণ: কোন টপিক কত গুরুত্বপূর্ণ', 1));
front.push(p('প্রতিটি টপিক ও সাব-টপিকে কতটি প্রশ্ন আছে এবং সেই প্রশ্নগুলো আগের কতগুলো সরকারি পরীক্ষায় ফিরে এসেছে—এই দুটি真实 তথ্য থেকে অগ্রাধিকার নির্ধারণ করা হয়েছে।', { run: { color: MUTED, size: 19 } }));

const subjects = ['বাংলা', 'ইংরেজি', 'গণিত', 'সাধারণ জ্ঞান'] as const;
for (const subject of subjects) {
  const rows: TableRow[] = [new TableRow({ children: [
    cellText('ক্রম', NAVY, true, WHITE, 7),
    cellText('টপিক', NAVY, true, WHITE, 28),
    cellText('সাব-টপিক', NAVY, true, WHITE, 32),
    cellText('প্রশ্ন', NAVY, true, WHITE, 9),
    cellText('পূর্ববর্তী পরীক্ষায় উপস্থিতি', NAVY, true, WHITE, 14),
    cellText('অগ্রাধিকার', NAVY, true, WHITE, 10),
  ] } as never)];
  const list = cats.filter((c) => subjectOf(c.sortOrder) === subject);
  list.forEach((c, i) => {
    const qs = c.questionSets.flatMap((s) => s.questions);
    const appearances = qs.reduce((a, q) => a + examCount(q), 0);
    const priority = appearances >= 120 || qs.length >= 60 ? 'অতি উচ্চ' : appearances >= 60 || qs.length >= 25 ? 'উচ্চ' : 'মধ্যম';
    const fill = i % 2 === 0 ? LIGHT : WHITE;
    rows.push(new TableRow({ children: [
      cellText(bnNum(i + 1), fill, false, INK, 7),
      cellText(c.name, fill, false, INK, 28),
      cellText(c.questionSets.map((s) => s.title).slice(0, 2).join(', '), fill, false, INK, 32),
      cellText(bnNum(qs.length), fill, false, INK, 9),
      cellText(bnNum(appearances), fill, false, TEAL, 14),
      cellText(priority, fill, true, priority === 'অতি উচ্চ' ? RED : TEAL, 10),
    ] } as never));
  });
  front.push(heading(`${subject} — বিষয়ভিত্তিক অগ্রাধিকার`, 2));
  front.push(table(rows));
}

// Contents / TOC
front.push(pageBreak());
front.push(heading('সূচিপত্র', 1));
front.push(new TableOfContents('সূচিপত্র', {
  hyperlink: false,
  headingStyleRange: '1-3',
} as never));
front.push(p('টিপ: Microsoft Word-এ ফাইলটি খুলে TOC-তে right-click → Update Field দিলে পাতা নম্বরগুলো স্বয়ংক্রিয়ভাবে হালনাগাদ হবে।', { run: { color: MUTED, size: 18 } }));

// ---------- Question sets ----------
const body: Paragraph[] = [];
body.push(heading('পর্ব ২ — সম্পূর্ণ প্রশ্নব্যাংক', 1, NAVY));
body.push(p('বাংলা → ইংরেজি → গণিত → সাধারণ জ্ঞান ক্রমে সাজানো ১১০টি সেট। প্রতিটি প্রশ্নের নিচে সংক্ষিপ্ত ব্যাখ্যা দেওয়া হয়েছে; পূর্ণাঙ্গ বিশ্লেষণের জন্য দ্বিতীয় খণ্ড দেখুন।', { run: { color: MUTED, size: 19 } }));

let lastSubject = '';
let currentSubjectNo = 0;
for (const c of cats) {
  const subject = subjectOf(c.sortOrder);
  if (subject !== lastSubject) {
    lastSubject = subject;
    currentSubjectNo++;
    body.push(pageBreak());
    body.push(heading(`অধ্যায় ${bnNum(currentSubjectNo)}: ${subject}`, 1, NAVY));
  }
  body.push(heading(`${bnNum(c.sortOrder)}. ${c.name}`, 2, TEAL));

  for (const set of c.questionSets) {
    body.push(heading(set.title, 3, NAVY));
    for (let i = 0; i < set.questions.length; i++) {
      const q = set.questions[i]!;
      body.push(new Paragraph({
        spacing: { before: 130, after: 60 },
        children: [
          run(` ${bnNum(i + 1)}. `, { bold: true, color: WHITE, size: 21, font: BNS, shading: { type: ShadingType.CLEAR, fill: RED } }),
          run(q.questionText, { bold: true, color: NAVY, size: 22, font: BNS }),
        ],
      } as never));

      const labels = ['ক', 'খ', 'গ', 'ঘ'];
      const opts = [q.optionA, q.optionB, q.optionC, q.optionD];
      body.push(table([
        new TableRow({ children: [
          cellText(`(${labels[0]}) ${opts[0]}`, LIGHT, false, INK, 50),
          cellText(`(${labels[1]}) ${opts[1]}`, LIGHT, false, INK, 50),
        ] } as never),
        new TableRow({ children: [
          cellText(`(${labels[2]}) ${opts[2]}`, WHITE, false, INK, 50),
          cellText(`(${labels[3]}) ${opts[3]}`, WHITE, false, INK, 50),
        ] } as never),
      ] as never));

      for (const line of (q.explanation || '').split(/\r?\n/)) {
        const t = line.trim();
        if (!t) continue;
        body.push(new Paragraph({
          spacing: { after: 35 },
          indent: { left: t.startsWith('❏') || t.startsWith('✗') ? 220 : 0 },
          children: [run(t, {
            size: 18,
            color: t.startsWith('✗') ? RED : t.startsWith('❏') ? INK : MUTED,
            italics: !t.startsWith('❏') && !t.startsWith('✗'),
          })],
        } as never));
      }
    }
  }
}

const footer = new Footer({
  children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [run('', { children: [PageNumber.CURRENT], color: MUTED, size: 18 })],
  } as never)],
});

const doc = new Document({
  creator: 'Farhan MCQ',
  title: 'Farhan MCQ Book — Complete',
  description: '১,৪২৭ প্রশ্নের সম্পূর্ণ ব্যাখ্যাসহ বই',
  styles: {
    default: { document: { run: { font: BN, size: 20, color: INK } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: BNS, size: 34, bold: true, color: NAVY }, paragraph: { spacing: { before: 300, after: 120 }, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: BNS, size: 26, bold: true, color: TEAL }, paragraph: { spacing: { before: 220, after: 100 }, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true,
        run: { font: BNS, size: 22, bold: true, color: NAVY }, paragraph: { spacing: { before: 180, after: 80 }, outlineLevel: 2 } },
    ],
  } as never,
  features: { updateFields: true },
  sections: [
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1200, right: 1000, bottom: 1100, left: 1000 } } },
      footers: { default: footer },
      children: front,
    },
    {
      properties: {
        page: { size: { width: 11906, height: 16838 }, margin: { top: 1100, right: 900, bottom: 1000, left: 900 } },
        column: { count: 2, space: 400 },
      },
      footers: { default: footer },
      children: body,
    },
  ],
} as never);

const buffer = await Packer.toBuffer(doc);
fs.mkdirSync(path.dirname(OUT), { recursive: true });
const backup = OUT.replace(/\.docx$/, '.before-redesign.docx');
if (fs.existsSync(OUT)) fs.copyFileSync(OUT, backup);
fs.writeFileSync(OUT, buffer);
console.log('[DONE]', JSON.stringify({
  output: OUT, backup: fs.existsSync(backup) ? backup : null,
  categories: cats.length,
  sets: cats.reduce((a, c) => a + c.questionSets.length, 0),
  questions: cats.reduce((a, c) => a + c.questionSets.reduce((n, s) => n + s.questions.length, 0), 0),
  bytes: buffer.length,
}));
await prisma.$disconnect();
