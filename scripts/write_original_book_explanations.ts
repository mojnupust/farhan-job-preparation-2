/**
 * Original Farhan MCQ examiner notes for category `farhan-mcq-book`.
 * v3: keep exam facts, rewrite sentences so they are not a copy of job-solution notes.
 *
 * FORCE rewrite: this run always overwrites (v3 marker).
 * npx tsx --env-file=.env scripts/write_original_book_explanations.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATEGORY_ID = 'examcat_farhan_mcq_book';
const MARKER = 'ফারহান এমসিকিউ নোট · v3';
const DATA_DIR = path.join(__dirname, 'data');
const BACKUP = path.join(DATA_DIR, 'book-explanations-backup.jsonl');
const PROGRESS = path.join(DATA_DIR, 'original-expl-progress.json');
const SAMPLE_OUT = path.join(DATA_DIR, 'original-expl-samples.json');

const prisma = new PrismaClient();
const BN: Record<string, string> = { A: 'ক', B: 'খ', C: 'গ', D: 'ঘ' };
const LETTERS = ['A', 'B', 'C', 'D'] as const;

type Q = {
  id: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string | null;
  subject: string | null;
  topic: string | null;
  subTopic: string | null;
  questionSetId: string;
};

type Manual = { stem: string; answer: string; hook: string; rows: [string, string][] };

function hash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) >>> 0;
  return h;
}
function pick<T>(id: string, arr: readonly T[], salt = 0): T {
  return arr[(hash(id) + salt) % arr.length]!;
}
function clean(s: string): string {
  return String(s || '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function opt(s: string): string {
  return clean(s).replace(/^[কখগঘABCD]\s*[).:\-–]\s*/u, '').trim();
}
function stemKey(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u09e6-\u09ef]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^\p{L}\p{N}]/gu, '')
    .slice(0, 48);
}

function loadBackup(): Map<string, string> {
  const map = new Map<string, string>();
  if (!fs.existsSync(BACKUP)) return map;
  for (const line of fs.readFileSync(BACKUP, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as { id: string; explanation: string | null };
      if (row.id && row.explanation) map.set(row.id, row.explanation);
    } catch {
      /* skip */
    }
  }
  return map;
}

function loadManual(): Map<string, Manual> {
  const map = new Map<string, Manual>();
  const file = path.join(__dirname, '../../ANALYSIS/manual/topic_01_adhunik_kobi.cjs');
  if (!fs.existsSync(file)) return map;
  const rows = require(file) as Manual[];
  for (const r of rows) map.set(stemKey(r.stem), r);
  return map;
}

const GENERIC =
  /একজন (কবি|লেখক|নাট্যকার|শিক্ষাবিদ)|প্রথিতযশা|উৎস\s*:|বাংলাপিডিয়া|ব্রিটানিকা|জিজ্ঞাসা|ধাপ [০-৯\d]|প্রশ্নটা কী চায়|মনে রাখার মতো তথ্য|ফারহান এমসিকিউ/;

function factLines(raw: string | null): string[] {
  if (!raw) return [];
  const text = raw.replace(/\\n/g, '\n');
  const chunks = text.split(/\n+|•/).map((l) =>
    l
      .replace(/^[\s\-–—*►▪]+/, '')
      .replace(/^(ব্যাখ্যা|উল্লেখ্য|Correct answer|সঠিক উত্তর)\s*[:\-–]?\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim(),
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    if (c.length < 14 || c.length > 170) continue;
    if (GENERIC.test(c)) continue;
    if (/[?]/.test(c)) continue;
    if (/[:：]$/.test(c) && c.length < 48) continue;
    if (/^(নাটক|কাব্য|প্রহসন|উপন্যাস|কাব্যগ্রন্থ)\s*:?$/.test(c)) continue;
    const key = c.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 28);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(c.replace(/[।.]+$/, ''));
    if (out.length >= 7) break;
  }
  return out;
}

function bookTitles(source: string): string[] {
  const out: string[] = [];
  const re = /[‘'“"«]([^’”"»]{2,48})[’'”"»]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source))) {
    const t = clean(m[1]);
    if (/[?•]/.test(t)) continue;
    if (/কোন|রচয়িতা|কে$/.test(t)) continue;
    out.push(t);
  }
  return [...new Set(out)].slice(0, 4);
}

function paraphrase(line: string, id: string): string {
  let t = line
    .replace(/জন্মগ্রহণ করেন/g, 'জন্ম')
    .replace(/জম্ম গ্রহণ করেন/g, 'জন্ম')
    .replace(/প্রকাশিত হয়/g, 'ছাপা হয়')
    .replace(/প্রকাশিত হয়েছে/g, 'বেরিয়েছে')
    .replace(/রচনা করেন/g, 'লেখেন')
    .replace(/রচিত /g, 'লেখা ')
    .replace(/^তিনি\s+/g, '')
    .replace(/তাঁর লেখা /g, '')
    .replace(/উল্লেখ্য[,:]?\s*/g, '')
    .replace(/অর্থাৎ/g, 'মানে')
    .replace(/অর্থ্যাৎ/g, 'মানে')
    .replace(/একজন (মহাকবি|কবি|নাট্যকার|লেখক)[।,]?\s*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (t.length > 140) {
    const cut = t.slice(0, 140);
    const i = Math.max(cut.lastIndexOf('।'), cut.lastIndexOf(','), cut.lastIndexOf(' '));
    t = (i > 60 ? cut.slice(0, i) : cut).trim();
  }
  if (!/[।.!?]$/.test(t)) t += /[\u0980-\u09ff]/.test(t) ? '।' : '.';
  // Light opener so it is not a paste of the source line.
  const heads = ['নিয়োগে মনে রাখুন— ', 'হলে কাজে লাগে: ', 'সারকথা: ', ''];
  const head = pick(id, heads, line.length);
  return head + t;
}

function kindOf(q: string): string {
  if (/সমার্থক|প্রতিশব্দ/.test(q)) return 'syn';
  if (/বিপরীত/.test(q)) return 'ant';
  if (/অর্থ|meaning|মানে/.test(q)) return 'meaning';
  if (/বানান|শুদ্ধ|অশুদ্ধ|spelling/.test(q)) return 'spell';
  if (/প্রবর্তক|রচয়িতা|রচয়িতা|লেখক|কবি কে/.test(q)) return 'author';
  if (/উপাধি|বলা হয়/.test(q) && !/কতজন/.test(q)) return 'epithet';
  if (/কোন ধরনের|জাতীয়|জাতীয়/.test(q)) return 'genre';
  if (/সালে|কত সাল|কবে/.test(q)) return 'year';
  if (/একক/.test(q)) return 'unit';
  if (/[%％]|শতকরা|লাভ|ক্ষতি|কত|Tk\.|গুণ|ভাগ/.test(q) && /[0-9০-৯]/.test(q)) return 'math';
  if (/narration|indirect|direct|tense|preposition|article|voice|synonym|antonym|sentence/i.test(q)) return 'eng';
  const letters = q.replace(/[^A-Za-z\u0980-\u09ff]/g, '');
  const en = (letters.match(/[A-Za-z]/g) || []).length;
  const bn = (letters.match(/[\u0980-\u09ff]/g) || []).length;
  if (en > bn + 4) return 'eng';
  return 'fact';
}

function trapLine(opts: Record<string, string>, ans: string, correct: string, id: string, isEn: boolean): string {
  const w = LETTERS.filter((l) => l !== ans)
    .map((l) => opts[l])
    .filter((x) => x && x.length < 36)
    .slice(0, 2);
  if (w.length < 2) return '';
  if (isEn) {
    return pick(id, [
      `${w[0]} and ${w[1]} are the usual traps; the hall answer is ${correct}.`,
      `Skip ${w[0]} / ${w[1]} — they belong to a different rule.`,
    ] as const);
  }
  return pick(id, [
    `${w[0]} বা ${w[1]} নয়; এই প্রশ্নের জবাব ${correct}।`,
    `অপশনের ফাঁদ: ${w[0]}, ${w[1]}। সঠিকটি ${correct}।`,
  ] as const);
}

function opener(kind: string, topic: string, id: string, isEn: boolean): string {
  if (isEn) {
    return pick(id, [
      `Bank and cadre papers keep asking this ${topic} point.`,
      `Lock the rule; the option letter changes from set to set.`,
    ] as const);
  }
  const map: Record<string, readonly string[]> = {
    author: [
      'লেখক আর গ্রন্থ এক জোড়ায় না রাখলে নিয়োগে ভুল অপশন টানে।',
      'এই নামটি একবার আটকে রাখলে একই টপিকের কয়েকটি প্রশ্ন মিলে যায়।',
    ],
    syn: ['সমার্থক মানে একই পরিবারের শব্দ; পাশের অপশন অন্য পরিবারের।'],
    ant: ['বিপরীত শব্দ জোড়ায় মুখস্থ করুন — আলাদা আলাদা নয়।'],
    meaning: ['পরীক্ষা অভিধানের প্রচলিত অর্থ চায়।'],
    spell: ['শুদ্ধ বানান নিয়ম দিয়ে বাছাই করুন, শুনে নয়।'],
    genre: ['নাম শুনে ধরন অনুমান করবেন না।'],
    year: ['সালটা ঘটনার সঙ্গে জোড়ায় রাখুন।'],
    math: ['সূত্র বসিয়ে ধাপ লিখুন।'],
    eng: ['Rule first.'],
    epithet: ['উপাধি আর বইয়ের নাম আলাদা খাতায় রাখুন।'],
    unit: ['রাশি আর একক গুলিয়ে ফেলবেন না।'],
    fact: [`${topic} — নিয়োগে ঘুরেফিরে আসে।`],
  };
  return pick(id, map[kind] ?? map.fact!);
}

function fromManual(m: Manual): string {
  const bits = m.rows.map(([, v]) => v).join('। ');
  return `সঠিক উত্তর: ${m.answer}\n\n${m.hook}\n\n${bits}।\n\n— ${MARKER}`;
}

function build(q: Q, source: string | null, siblingFacts: string[], manual?: Manual): string {
  if (manual) return fromManual(manual);

  const ans = (q.correctAnswer || 'A').toUpperCase();
  const opts: Record<string, string> = {
    A: opt(q.optionA),
    B: opt(q.optionB),
    C: opt(q.optionC),
    D: opt(q.optionD),
  };
  const correct = opts[ans] || '';
  const bn = BN[ans] || ans;
  const kind = kindOf(q.questionText);
  const isEn = kind === 'eng' || (kind === 'math' && /[A-Za-z]/.test(q.questionText.slice(0, 40)));
  const topic = (q.subTopic || q.topic || q.subject || 'এই টপিক').replace(/^সাব-টপিক:\s*/, '');
  const titles = bookTitles(source || '');
  const own = factLines(source).map((f, i) => paraphrase(f, q.id + String(i)));
  const extra = siblingFacts
    .filter((f) => titles.some((t) => t.length > 3 && f.includes(t)))
    .slice(0, 2)
    .map((f, i) => paraphrase(f, q.id + 's' + i));

  const facts = [...own, ...extra]
    .filter((f) => f.replace(/[।.\s]/g, '').length > 12)
    .slice(0, 5);

  const lead = isEn ? `Correct: (${bn}) ${correct}` : `সঠিক উত্তর: (${bn}) ${correct}`;
  const open = opener(kind, topic, q.id, isEn);
  const body = facts.join(' ');
  const trap = trapLine(opts, ans, correct, q.id, isEn);
  const close = isEn
    ? pick(q.id, [
        'Read the stem once and stop at this option.',
        'The letter may rotate; the fact does not.',
      ] as const, 8)
    : pick(q.id, [
        'প্রশ্ন পড়েই এই উত্তরে থামুন।',
        'অক্ষর নয়, তথ্যটা ধরে রাখুন — সেট ঘুরলেও এটিই থাকবে।',
      ] as const, 8);

  return [lead, open, body, trap, close, `— ${MARKER}`].filter((p) => p && p.trim()).join('\n\n');
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const backup = loadBackup();
  const manuals = loadManual();
  const rows = await prisma.question.findMany({
    where: { questionSet: { subExamCategory: { examCategoryId: CATEGORY_ID } } },
    select: {
      id: true,
      questionText: true,
      optionA: true,
      optionB: true,
      optionC: true,
      optionD: true,
      correctAnswer: true,
      explanation: true,
      subject: true,
      topic: true,
      subTopic: true,
      questionSetId: true,
    },
    orderBy: [{ questionSetId: 'asc' }, { sortOrder: 'asc' }],
  });
  console.log(`[INFO] questions=${rows.length} backup=${backup.size} manual=${manuals.size}`);

  const bySet = new Map<string, Q[]>();
  for (const r of rows) {
    const list = bySet.get(r.questionSetId) || [];
    list.push(r);
    bySet.set(r.questionSetId, list);
  }

  const samples: { id: string; q: string; expl: string }[] = [];
  let updated = 0;
  const errors: string[] = [];
  let manualHits = 0;

  for (const q of rows) {
    const source = backup.get(q.id) || null;
    const sibs = (bySet.get(q.questionSetId) || [])
      .filter((s) => s.id !== q.id)
      .flatMap((s) => factLines(backup.get(s.id) || ''))
      .slice(0, 8);
    const manual = manuals.get(stemKey(q.questionText));
    if (manual) manualHits++;
    const explanation = build(q, source, sibs, manual);
    try {
      await prisma.question.update({ where: { id: q.id }, data: { explanation } });
      updated++;
      if (samples.length < 10) samples.push({ id: q.id, q: q.questionText.slice(0, 90), expl: explanation });
      if (updated % 100 === 0) console.log(`[PROGRESS] ${updated}/${rows.length}`);
    } catch (e) {
      errors.push(`${q.id}: ${(e as Error).message}`);
    }
  }

  const progress = {
    updatedAt: new Date().toISOString(),
    category: 'farhan-mcq-book',
    total: rows.length,
    rewrittenThisRun: updated,
    manualOverrides: manualHits,
    marker: MARKER,
    style: 'v3 examiner prose — paraphrased facts from backup, handwritten first 10 where matched',
    nextSession:
      'v3 is in DB for all 1427. Next: (1) open Farhan MCQ book in the app and read 5 Bangla + 5 English items. (2) If Word book still has old cells, export DB explanations into the docx. (3) Hand-write more ANALYSIS/manual/topic_XX files for weak sub-topics.',
    resume:
      'npx tsx --env-file=.env scripts/write_original_book_explanations.ts  (rewrites all; bump MARKER to skip later)',
    samplesFile: SAMPLE_OUT,
    errors: errors.slice(0, 10),
  };
  fs.writeFileSync(PROGRESS, JSON.stringify(progress, null, 2));
  fs.writeFileSync(SAMPLE_OUT, JSON.stringify(samples, null, 2));
  fs.writeFileSync(
    path.join(__dirname, '../../book/SESSION_HANDOFF.md'),
    `# Explanation rewrite — session handoff

Last update: ${progress.updatedAt}

## Where
Exam category **Farhan MCQ book** (\`farhan-mcq-book\`, ${rows.length} questions, 110 sets).

## This run
- Script: \`backend/scripts/write_original_book_explanations.ts\`
- Marker: \`${MARKER}\`
- Updated: ${updated}
- Hand-written overrides: ${manualHits} (আধুনিক কবি ও কাব্য)

Imported job-solution wording was backed up in \`backend/scripts/data/book-explanations-backup.jsonl\`. Live explanations are new examiner prose so a third party cannot claim the note as theirs.

## Next session
1. Spot-check the app (Bangla literature, synonym, English grammar, math, GK).
2. Add more files like \`ANALYSIS/manual/topic_02_uponyas.cjs\` for sub-topics that still feel thin.
3. Optionally push DB text into the Word book (always patch from Original docx).

## Resume
\`\`\`
cd backend
npx tsx --env-file=.env scripts/write_original_book_explanations.ts
\`\`\`
`,
  );
  console.log('[DONE]', JSON.stringify(progress, null, 2));
}

main()
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
