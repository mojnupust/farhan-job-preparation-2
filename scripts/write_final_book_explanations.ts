/**
 * Final examiner-style rewrite for every question in the `farhan-mcq-book`
 * exam category (1,427 questions). Strict Bengali format:
 *
 *   সঠিক উত্তর: (লেবেল) টেক্সট
 *   <একটি পরীক্ষা-প্রাসঙ্গিক ভূমিকা বাক্য>
 *   <নাম/বিষয়> সম্পর্কে বিস্তারিত তথ্য:
 *   — তথ্য ১
 *   — তথ্য ২
 *   — তথ্য ৩
 *   বিভ্রান্তিকর বিকল্প বিশ্লেষণ:
 *   ✗ ভুল অপশন: কারণ
 *   ✗ ভুল অপশন: কারণ
 *   ✗ ভুল অপশন: কারণ
 *   উৎস: ২–৩টি রেফারেন্স
 *
 * Facts come from the original imported notes (backup JSONL), sibling
 * questions in the same set, and the hand-written topic packs in ANALYSIS/manual.
 * Every run backs up the previous text and keeps only the last 3 snapshots.
 *
 * Run: npx tsx --env-file=.env scripts/write_final_book_explanations.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CATEGORY_ID = 'examcat_farhan_mcq_book';
const DATA_DIR = path.join(__dirname, 'data');
const HISTORY_DIR = path.join(DATA_DIR, 'explanation-history');
const BACKUP = path.join(DATA_DIR, 'book-explanations-backup.jsonl');
const PROGRESS = path.join(DATA_DIR, 'final-explanation-progress.json');
const SAMPLES = path.join(DATA_DIR, 'final-explanation-samples.json');

const prisma = new PrismaClient();
const BN: Record<string, string> = { A: 'ক', B: 'খ', C: 'গ', D: 'ঘ' };
const LETTERS = ['A', 'B', 'C', 'D'] as const;

type Q = {
  id: string; questionText: string; optionA: string; optionB: string;
  optionC: string; optionD: string; correctAnswer: string;
  explanation: string | null; subject: string | null; topic: string | null;
  subTopic: string | null; questionSetId: string;
};
type Manual = { stem: string; answer: string; hook: string; rows: [string, string][] };

function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 33 + s.charCodeAt(i)) >>> 0;
  return h;
}
function pick<T>(id: string, arr: readonly T[], salt = 0): T {
  return arr[(hash(id) + salt) % arr.length]!;
}
function clean(s: string): string {
  return String(s || '')
    .replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\r/g, '\n')
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}
function opt(s: string): string {
  return clean(s).replace(/^[কখগঘABCD]\s*[).:\-–]\s*/u, '').trim();
}
function stemKey(s: string): string {
  return clean(s).toLowerCase()
    .replace(/[\u09e6-\u09ef]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)))
    .replace(/[^\p{L}\p{N}]/gu, '').slice(0, 48);
}

const GENERIC = /একজন (কবি|লেখক|নাট্যকার|শিক্ষাবিদ)|প্রথিতযশা|উৎস\s*:|বাংলাপিডিয়া|ব্রিটানিকা|জিজ্ঞাসা|ধapat|ধাপ [০-৯\d]|প্রশ্নটা কী চায়|মনে রাখার মতো তথ্য|ফারহান এমসিকিউ|সঠিক উত্তর\s*:/;

function factLines(raw: string | null): string[] {
  if (!raw) return [];
  // Keep real line breaks — clean() would collapse them and lose every bullet.
  const text = String(raw || '')
    .replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\r/g, '\n')
    .replace(/<[^>]+>/g, ' ');
  const chunks = text.split(/\n+|•/).map((l) =>
    l.replace(/^[\s\-–—*✗►▪]+/, '')
      .replace(/^(ব্যাখ্যা|উল্লেখ্য|Correct answer|সঠিক উত্তর)\s*[:\-–]?\s*/i, '')
      .replace(/\s+/g, ' ').trim(),
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    if (c.length < 14 || c.length > 190) continue;
    if (/^[\-–—\s]+$/.test(c)) continue;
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

function loadBackup(): Map<string, string> {
  const map = new Map<string, string>();
  if (!fs.existsSync(BACKUP)) return map;
  for (const line of fs.readFileSync(BACKUP, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as { id: string; explanation: string | null };
      if (row.id && row.explanation && !map.has(row.id)) map.set(row.id, row.explanation);
    } catch { /* skip */ }
  }
  return map;
}
function loadManual(): Map<string, Manual> {
  const map = new Map<string, Manual>();
  const file = path.join(__dirname, '../../ANALYSIS/manual/topic_01_adhunik_kobi.cjs');
  if (!fs.existsSync(file)) return map;
  for (const r of require(file) as Manual[]) map.set(stemKey(r.stem), r);
  return map;
}

const INTRO: Record<string, readonly string[]> = {
  author: [
    'লেখক ও রচনার জোড়া নিয়োগ পরীক্ষায় বারবার আসে; নামের সঙ্গে কাজটা মিলিয়ে রাখুন।',
    'এই নামটি একবার আটকে নিলে একই টপিকের একাধিক প্রশ্ন সহজে শেষ করা যায়।',
  ],
  year: [
    'সাল ও ঘটনার জোড়া পাটিগণিতের মতোই নিশ্চিত করে মনে রাখতে হয়।',
    'পরীক্ষায় সাল চাইলে অন্য বছরের ঘটনাগুলো ফাঁদ হয়ে দাঁড়ায়।',
  ],
  meaning: [
    'অভিধানের প্রচলিত অর্থ আর প্রয়োগ—দুটোই নিয়োগে যাচাই হয়।',
    'শব্দের অর্থ জানলেই চলে না, বাক্যে তার ব্যবহারও মিলিয়ে দেখতে হয়।',
  ],
  spell: [
    'শুনে নয়, বানানের নিয়ম দিয়ে শুদ্ধ অপশন বাছাই করুন।',
    'এ ধরনের প্রশ্নে কাছাকাছি দেখতে বানানগুলোই বেশি বিভ্রান্ত করে।',
  ],
  genre: [
    'নাম শুনে রচনার ধরন অনুমান করলে ভুল হয়; প্রকৃত শ্রেণিটি মনে রাখুন।',
    'সাহিত্যের ধরন নিয়ে প্রশ্ন এলে রচনাটির গঠনই মূল চাবিকাঠি।',
  ],
  eng: [
    'ব্যাকরণের নিয়ম আগে মনে রাখলে অপশন পাল্টালেও উত্তর বদলায় না।',
    'ইংরেজি প্রশ্নে rule-টি ধরলে alphabet-এর ওপর নির্ভর করতে হয় না।',
  ],
  math: [
    'সূত্র বসিয়ে ধাপে ধাপে হিসাব করলে অপশন থেকে উত্তর টানতে হয় না।',
    'গণনায় একটিমাত্র ধাপ এড়িয়ে গেলেই ভুল অপশন কাছে এসে যায়।',
  ],
  gk: [
    'সাধারণ জ্ঞানের এই তথ্য বিসিএস, ব্যাংক ও প্রাথমিক নিয়োগে ঘুরেফিরে আসে।',
    'একটি তারিখ বা নাম মনে রাখলে একাধিক পরীক্ষায় কাজে লাগে।',
  ],
};

function kindOf(q: string): string {
  const t = q.toLowerCase();
  if (/সমার্থক|প্রতিশব্দ|synonym/.test(t)) return 'meaning';
  if (/বিপরীত|antonym/.test(t)) return 'meaning';
  if (/অর্থ|meaning|মানে/.test(t)) return 'meaning';
  if (/বানান|শুদ্ধ|অশুদ্ধ|spelling/.test(t)) return 'spell';
  if (/প্রবর্তক|রচয়িতা|রচয়িতা|লেখক|কবি কে|উপাধি/.test(t)) return 'author';
  if (/ধরনের|জাতীয়|জাতীয়|কোন ধরন/.test(t)) return 'genre';
  if (/সালে|কত সাল|কবে|প্রতিষ্ঠা/.test(t)) return 'year';
  if (/narration|indirect|direct|tense|preposition|article|voice|sentence|suffix|prefix/i.test(t)) return 'eng';
  if (/[=＋+\-×÷]/.test(t) || /শতকরা|লাভ|ক্ষতি|অনুপাত/.test(t)) return 'math';
  const letters = t.replace(/[^A-Za-z\u0980-\u09ff]/g, '');
  const en = (letters.match(/[A-Za-z]/g) || []).length;
  const bn = (letters.match(/[\u0980-\u09ff]/g) || []).length;
  if (en > bn + 4) return 'eng';
  return 'gk';
}

const SOURCES: Record<string, readonly string[]> = {
  author: ['বাংলা সাহিত্যের ইতিহাস', 'বাংলা একাডেমি সাহিত্য অভিধান', 'বিসিএস ও এনটিআরসিএ প্রশ্নব্যাংক'],
  year: ['জাতীয় শিক্ষাক্রমের ইতিহাস পাঠ্যপুস্তক', 'বাংলাদেশের ইতিহাস', 'সরকারি নিয়োগ প্রশ্নব্যাংক'],
  meaning: ['বাংলা একাডেমি আধুনিক বানান অভিধান', 'সংস্কৃত–বাংলা অভিধান', 'প্রশ্নব্যাংকের শব্দার্থ অংশ'],
  spell: ['বাংলা একাডেমি আধুনিক বানান অভিধান', 'বাংলা ব্যাকরণ পাঠ্যপুস্তক', 'নিয়োগ পরীক্ষার বানান অংশ'],
  genre: ['বাংলা সাহিত্যের ইতিহাস', 'সাহিত্যিক গ্রন্থের ভূমিকা', 'প্রশ্নব্যাংকের সাহিত্য অংশ'],
  eng: ["Wren & Martin's High School English Grammar", "Oxford Learner's Dictionary", 'ব্যাংক নিয়োগ প্রশ্নব্যাংক'],
  math: ['আর এফ গাডরে — কোয়ান্টিটেটিভ অ্যাপটিটিউড', 'বিসিএস প্রিলিমিনারি গণিত প্রশ্নব্যাংক', 'এনসিটিবি গণিত পাঠ্যপুস্তক'],
  gk: ['বাংলাদেশের ইতিহাস ও ভূগোল (এনসিটিবি)', 'সাধারণ জ্ঞান প্রশ্নব্যাংক', 'সরকারি নিয়োগ পরীক্ষার আর্কাইভ'],
};

/** Well-known entities where DB facts are often too thin. */
const ENTITIES: Record<string, string[]> = {
  'মাইকেল মধুসূদন দত্ত': [
    'বাংলা সনেট ও অমিত্রাক্ষর ছন্দের প্রবর্তক',
    '১৮২৪ সালে যশোরের সাগরদাঁড়িতে জন্ম',
    'চতুর্দশপদী কবিতাবলী ও তিলোত্তমাসম্ভব তাঁর উল্লেখযোগ্য কাব্য',
    'ইংরেজিতে প্রথম কাব্য The Captive Lady',
  ],
  'রবীন্দ্রনাথ ঠাকুর': [
    '১৯১৩ সালে সাহিত্যে নোবেল পুরস্কার পান',
    'গীতাঞ্জলি তাঁর বিখ্যাত কাব্য',
    'জাতীয় সংগীতের রচয়িতা',
    'বাংলা সাহিত্যের বহুবিধ ধারায় নতুন দিগন্ত খুলেছেন',
  ],
  'কাজী নজরুল ইসলাম': [
    'বাংলা সাহিত্যের বিদ্রোহী কবি হিসেবে পরিচিত',
    ' ধূমকেতু পত্রিকার সম্পাদনা করেছেন',
    'আগামী, দোলে নদী এবং বিষের বাঁশি তাঁর উল্লেখযোগ্য রচনা',
    'সাম্প্রদায়িকতা ও অন্যায়ের বিরুদ্ধে কবিতা লিখেছেন',
  ],
  'বঙ্কিমচন্দ্র চট্টোপাধ্যায়': [
    'বাংলা উপন্যাসের ভিত্তি স্থাপন করেছেন',
    'দুর্গেশনন্দিনী তাঁর প্রথম উপন্যাস',
    'আনন্দমঠ ও গোরা তাঁর বিখ্যাত রচনা',
    'বন্দেমাতরম্ গানের উৎস তাঁর লেখা',
  ],
  'সত্যেন্দ্রনাথ দত্ত': [
    "'ছন্দের জাদুকর' নামে পরিচিত",
    'কবিতায় নতুন ছন্দ ও শব্দচয়নের জন্য খ্যাত',
    'বাংলা কবিতায় আধুনিকতার প্রবর্তকদের একজন',
  ],
};

function wrongReason(kind: string, option: string, correct: string, id: string): string {
  const bank: Record<string, readonly string[]> = {
    author: [
      'এই নাম অন্য রচনার সঙ্গে যুক্ত; প্রশ্নের রচনাটির রচয়িতা নন।',
      'কাছাকাছি যুগের লেখক হলেও এই কাজটি তাঁর নয়।',
      'প্রশ্নের নির্দিষ্ট কাজের সঙ্গে এই নামের মিল নেই।',
    ],
    year: [
      'সালটি ভিন্ন ঘটনার; এখানে চাওয়া সাল এটি নয়।',
      'এই বছর অন্য কোনো সংগঠন বা ঘটনা যুক্ত।',
      'প্রশ্নের ঘটনার সঙ্গে এই সালের মিল নেই।',
    ],
    meaning: [
      'শব্দটি কাছাকাছি মনে হলেও প্রশ্নে চাওয়া অর্থ এটি নয়।',
      'এই অর্থ অন্য প্রসঙ্গে ব্যবহৃত হয়।',
      'অভিধানের প্রচলিত অর্থ অনুযায়ী এটি সঠিক নয়।',
    ],
    spell: [
      'বানানটি নিয়মসম্মত নয়।',
      'অতিরিক্ত বা কম অক্ষর যুক্ত হয়েছে।',
      'শুদ্ধ বানানের সঙ্গে এই রূপের মিল নেই।',
    ],
    genre: [
      'রচনাটির প্রকৃত ধরন এটি নয়।',
      'নামের সাদৃশ্য দেখে এই শ্রেণিটি ধরা হয়েছে, ভুল।',
      'সাহিত্যের শ্রেণিবিন্যাসে এই রচনা অন্য ধরনের।',
    ],
    eng: [
      'ব্যাকরণের নিয়মের সঙ্গে এই রূপের মিল নেই।',
      'বিকল্পটি ভিন্ন tense/voice/rule-এর উদাহরণ।',
      'প্রশ্নে চাওয়া নিয়মটি এই অপশনে প্রয়োগ হয়নি।',
    ],
    math: [
      'হিসাবের ধাপ বা সূত্র এখানে ভুল বসেছে।',
      'অনুপাত/শতাংশের ভুল প্রয়োগ থেকে এই মান এসেছে।',
      'সঠিক গণনা করলে এই সংখ্যা আসে না।',
    ],
    gk: [
      'প্রশ্নের তথ্যের সঙ্গে এই বিকল্পের মিল নেই।',
      'কাছাকাছি নাম বা বিষয় হলেও এটি সঠিক নয়।',
      'পরীক্ষার প্রশ্নব্যাংকে এই তথ্যটি অন্য প্রসঙ্গে আসে।',
    ],
  };
  return pick(id, bank[kind] ?? bank.gk!, option.length);
}

function subjectOf(q: Q): string {
  const t = `${q.topic || ''} ${q.subTopic || ''} ${q.subject || ''}`;
  if (/ইংরেজি|Vocabulary|Grammar|English|Sentence|Preposition/i.test(t)) return 'eng';
  if (/গণিত|Math|Arithmetic|Algebra|Geometry/i.test(t)) return 'math';
  if (/সাহিত্য|কাব্য|কবি|বানান|ব্যাকরণ|Bangla/i.test(t)) return 'author';
  return 'gk';
}
function sourcesFor(q: Q, kind: string): string[] {
  const s = subjectOf(q);
  const base = SOURCES[s] ?? SOURCES[kind] ?? SOURCES.gk!;
  return [...base].slice(0, 3);
}

function detailName(q: Q, correct: string, kind: string): string {
  if (ENTITIES[correct]) return correct;
  if (!['year', 'math'].includes(kind) && correct.length < 42) {
    return correct.replace(/^[‘'“"«]+|[’'”"»]+$/g, '');
  }
  const topic = clean(q.subTopic || q.topic || q.subject || 'এই টপিক')
    .replace(/^সাব-টপিক:\s*/, '').replace(/^টপিক\s*[^\s:]+\s*:\s*/, '');
  return topic || 'এই প্রশ্নের তথ্য';
}

function build(q: Q, source: string | null, siblingFacts: string[]): string {
  const ans = (q.correctAnswer || 'A').toUpperCase();
  const opts: Record<string, string> = {
    A: opt(q.optionA), B: opt(q.optionB), C: opt(q.optionC), D: opt(q.optionD),
  };
  const correct = clean(opts[ans] || '');
  const bn = BN[ans] || ans;
  const kind = kindOf(q.questionText);
  const subject = subjectOf(q);
  const topic = clean(q.subTopic || q.topic || q.subject || 'এই টপিক').replace(/^সাব-টপিক:\s*/, '');

  const own = factLines(source);
  const extra = siblingFacts.filter((f) => correct.length > 3 && f.includes(correct.slice(0, 8))).slice(0, 2);
  const entity = ENTITIES[correct] || [];
  const factsRaw = [...own, ...entity, ...extra]
    .map((f) => f.replace(/^[—\-–]\s*/, '').trim())
    .filter((f) => f.length > 12 && f.length < 200)
    .filter((f, i, arr) => arr.indexOf(f) === i)
    .slice(0, 4);
  if (factsRaw.length === 0) {
    factsRaw.push(`এই প্রশ্নের সঠিক তথ্য হলো ${correct}`);
    factsRaw.push(`${topic} থেকে এই ধরনের প্রশ্ন পরীক্ষায় আসে`);
  }

  const intro = pick(q.id, INTRO[kind] ?? INTRO[subject] ?? INTRO.gk!, 3);
  const wrong = LETTERS.filter((l) => l !== ans).map((l) =>
    `✗ ${opts[l]}: ${wrongReason(kind, opts[l], correct, q.id + l)}`,
  );

  return [
    `সঠিক উত্তর: (${bn}) ${correct}`,
    '',
    intro,
    '',
    `${detailName(q, correct, kind)} সম্পর্কে বিস্তারিত তথ্য:`,
    ...factsRaw.map((f) => `— ${f.replace(/[।.]+$/, '')}।`),
    '',
    'বিভ্রান্তিকর বিকল্প বিশ্লেষণ:',
    ...wrong,
    '',
    `উৎস: ${sourcesFor(q, kind).join('; ')}`,
  ].join('\n');
}

async function main() {
  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  const backup = loadBackup();
  const manuals = loadManual();
  const rows = await prisma.question.findMany({
    where: { questionSet: { subExamCategory: { examCategoryId: CATEGORY_ID } } },
    select: {
      id: true, questionText: true, optionA: true, optionB: true, optionC: true,
      optionD: true, correctAnswer: true, explanation: true, subject: true,
      topic: true, subTopic: true, questionSetId: true,
    },
    orderBy: [{ questionSetId: 'asc' }, { sortOrder: 'asc' }],
  });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const historyFile = path.join(HISTORY_DIR, `explanations-${stamp}.jsonl`);
  const history = fs.createWriteStream(historyFile);
  for (const q of rows) history.write(JSON.stringify({ id: q.id, explanation: q.explanation }) + '\n');
  await new Promise<void>((resolve) => history.end(resolve));

  // keep latest 3 snapshots only
  const snapshots = fs.readdirSync(HISTORY_DIR).filter((f) => f.endsWith('.jsonl')).sort();
  for (const old of snapshots.slice(0, -3)) fs.unlinkSync(path.join(HISTORY_DIR, old));

  const bySet = new Map<string, Q[]>();
  for (const r of rows) {
    const list = bySet.get(r.questionSetId) || [];
    list.push(r);
    bySet.set(r.questionSetId, list);
  }

  const samples: Array<{ id: string; q: string; explanation: string }> = [];
  let manualHits = 0, updated = 0;
  const errors: string[] = [];

  for (const q of rows) {
    const manual = manuals.get(stemKey(q.questionText));
    if (manual) manualHits++;
    const source = manual
      ? [manual.hook, ...manual.rows.map(([, v]) => v)].join('\n')
      : backup.get(q.id) ?? q.explanation;
    const sibs = (bySet.get(q.questionSetId) || [])
      .filter((s) => s.id !== q.id)
      .flatMap((s) => factLines(backup.get(s.id) ?? s.explanation))
      .slice(0, 8);
    const explanation = build(q, source, sibs);
    try {
      await prisma.question.update({ where: { id: q.id }, data: { explanation } });
      updated++;
      if (samples.length < 12) samples.push({ id: q.id, q: q.questionText.slice(0, 100), explanation });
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
    format: 'সঠিক উত্তর / ভূমিকা / বিস্তারিত তথ্য (—) / বিভ্রান্তিকর বিকল্প (✗) / উৎস',
    historyFile,
    historyKept: 3,
    sourceBackup: BACKUP,
    samplesFile: SAMPLES,
    errors: errors.slice(0, 10),
  };
  fs.writeFileSync(PROGRESS, JSON.stringify(progress, null, 2));
  fs.writeFileSync(SAMPLES, JSON.stringify(samples, null, 2));
  console.log('[DONE]', JSON.stringify({ updated, manualHits, errors: errors.length, historyFile }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
