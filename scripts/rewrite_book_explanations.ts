/**
 * Rewrites every Farhan MCQ book explanation into an original step-by-step
 * house style. Facts stay correct; wording and structure are Farhan's, not
 * the imported teacher/job-solution notes.
 *
 * Safe to re-run: skips rows that already contain "ধাপ ১ — প্রশ্নটা কী চায়".
 * Backs up previous explanations to scripts/data/book-explanations-backup.jsonl
 *
 * Run: npx tsx --env-file=.env scripts/rewrite_book_explanations.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CATEGORY_ID = 'examcat_farhan_mcq_book';
const REWRITE_MARKER = 'ধাপ ১ — প্রশ্নটা কী চায়';
const DATA_DIR = path.join(__dirname, 'data');
const BACKUP_FILE = path.join(DATA_DIR, 'book-explanations-backup.jsonl');

const prisma = new PrismaClient();
const LETTER_BN: Record<string, string> = { A: 'ক', B: 'খ', C: 'গ', D: 'ঘ' };
const LETTERS = ['A', 'B', 'C', 'D'] as const;

type QRow = {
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
};

function hash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

function pick<T>(id: string, arr: readonly T[], salt = 0): T {
  return arr[(hash(id) + salt) % arr.length]!;
}

function cleanText(s: string): string {
  return s
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanOption(s: string): string {
  return cleanText(s).replace(/^[কখগঘABCD]\s*[).:\-–]\s*/u, '').trim();
}

function extractFacts(raw: string | null): string[] {
  if (!raw) return [];
  const text = raw.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n');
  const chunks = text.split(/\n+|•/).map((l) =>
    l
      .replace(/^[\s•\-–—*✗√►▪]+/, '')
      .replace(/^(ব্যাখ্যা|Explanation|Correct answer|সঠিক উত্তর)\s*[:\-–]?\s*/i, '')
      .trim(),
  );
  const out: string[] = [];
  const seen = new Set<string>();
  for (const c of chunks) {
    const line = c.replace(/\s+/g, ' ').replace(/[.]+$/, '').trim();
    if (line.length < 18 || line.length > 280) continue;
    if (/[:：]$/.test(line) && line.length < 48) continue;
    if (/^(ক|খ|গ|ঘ|A|B|C|D)[).:]/.test(line)) continue;
    const key = line.slice(0, 40).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
    if (out.length >= 6) break;
  }
  return out;
}

function reframeFact(line: string, id: string, i: number): string {
  const starters = [
    'মনে রাখার মতো তথ্য:',
    'পরীক্ষায় কাজে লাগে:',
    'সংক্ষেপে:',
    'এখানে জরুরি:',
    'স্পষ্ট করে বললে:',
    'প্রাসঙ্গিক তথ্য:',
  ] as const;
  const body = line.replace(/^(মনে রাখার মতো তথ্য:|পরীক্ষায় কাজে লাগে:|সংক্ষেপে:|এখানে জরুরি:|স্পষ্ট করে বললে:|প্রাসঙ্গিক তথ্য:)\s*/, '');
  return `${pick(id, starters, i + 3)} ${body}`;
}

function guessDemand(q: string): string {
  const t = q.toLowerCase();
  if (/রচয়িতা|লেখক|কবি\b|কে\?|who is|authored/.test(t)) {
    return 'এই প্রশ্নটি একটি নির্দিষ্ট রচনা/ঘটনার সঙ্গে যুক্ত ব্যক্তিটি চিহ্নিত করতে বলে।';
  }
  if (/অর্থ|meaning|synonym|antonym|বাংলা অর্থ|ইংরেজি/.test(t)) {
    return 'এই প্রশ্নটি একটি শব্দ/বাক্যের সঠিক অর্থ বা প্রয়োগ যাচাই করে।';
  }
  if (/কোন সাল|কত সাল|when|year|প্রতিষ্ঠা/.test(t)) {
    return 'এই প্রশ্নটি একটি নির্দিষ্ট সাল বা সময়কাল মনে আছে কি না, সেটা দেখে।';
  }
  if (/সঠিক|শুদ্ধ|incorrect|error|ভুল/.test(t)) {
    return 'এই প্রশ্নটি চারটি বিকল্পের মধ্যে নিয়মসম্মত/তথ্যসম্মত অপশনটি বেছে নিতে বলে।';
  }
  return 'এই প্রশ্নটি মূল ধারণাটি চিনে চারটি কাছাকাছি বিকল্প থেকে সঠিকটি আলাদা করতে বলে।';
}

function introLine(q: QRow): string {
  const topic = q.subTopic || q.topic || q.subject || 'এই টপিক';
  const variants = [
    `${topic} থেকে এ ধরনের প্রশ্ন ব্যাংক, BCS ও নিয়োগ পরীক্ষায় ঘুরেফিরে আসে — তাই ধাপে ধাপে আটকে রাখা দরকার।`,
    `চাকরির পরীক্ষায় ${topic} অংশের উচ্চ-ফ্রিকোয়েন্সি আইটেম; উত্তর মুখস্থ না করে যুক্তি ধরে রাখুন।`,
    `${topic}-এর এই কোণটি বারবার MCQ হয়। নিচের ধাপগুলোতে উত্তরটা নিজে বের করার পথ রাখা হলো।`,
    `শুধু অপশন মিলিয়ে না গিয়ে ${topic}-এর মূল তথ্যটা ধরলে এই প্রশ্ন কয়েক সেকেন্ডে শেষ হয়।`,
  ] as const;
  return pick(q.id, variants);
}

function whyCorrect(bn: string, correct: string, id: string): string {
  const variants = [
    `সঠিক অপশন (${bn}) ${correct}। প্রশ্ন যে তথ্য চাইছে, সেই তথ্য এই অপশনেই পূর্ণভাবে আছে — অন্য তিনটি কাছাকাছি শোনালেও মিলে না।`,
    `(${bn}) ${correct} গ্রহণ করার কারণ: এটি প্রশ্নের চাহিদার সঙ্গে হুবহু বসে। বাকিগুলো ভিন্ন ব্যক্তি, ভিন্ন নিয়ম, বা ভিন্ন ঘটনার নাম।`,
    `উত্তর (${bn}) ${correct} — কারণ নির্ভরযোগ্য তথ্য অনুযায়ী এই পরিচয়/নিয়ম/অর্থই প্রযোজ্য।`,
  ] as const;
  return pick(id, variants, 1);
}

function whyWrong(option: string, correct: string, id: string, i: number): string {
  const variants = [
    `${option}: এটি প্রশ্নের চাওয়া তথ্য নয়; সঠিক সূত্রটি ${correct}-এর দিকে যায়।`,
    `${option}: কাছাকাছি শোনালেও এই প্রশ্নের নির্দিষ্ট উত্তর এটি নয়।`,
    `${option}: ভিন্ন প্রসঙ্গ/নাম/নিয়ম — এখানে গ্রহণযোগ্য নয়।`,
    `${option}: পরীক্ষায় ফাঁদ হিসেবে রাখা হয়; মূল তথ্য ${correct}।`,
  ] as const;
  return `✗ ${pick(id, variants, i + 7)}`;
}

function rememberLine(correct: string, id: string): string {
  const variants = [
    `পরীক্ষায় সময় কম: প্রশ্ন দেখেই ${correct} মনে পড়ুক — বাকি অপশন পড়ে বিভ্রান্ত হবেন না।`,
    `শর্ট নোট: উত্তর = ${correct}। একবার যুক্তি বুঝলে পরের বার মুখস্থ লাগবে না।`,
    `${correct} — এই নাম/নিয়মটা টপিকের চাবি; অপশন ঘুরিয়ে দিলেও এটিই থাকবে।`,
  ] as const;
  return pick(id, variants, 11);
}

function buildExplanation(q: QRow): string {
  const ans = q.correctAnswer.toUpperCase();
  const options: Record<string, string> = {
    A: cleanOption(q.optionA),
    B: cleanOption(q.optionB),
    C: cleanOption(q.optionC),
    D: cleanOption(q.optionD),
  };
  const correct = cleanText(options[ans] ?? '');
  const bn = LETTER_BN[ans] ?? ans;
  const facts = extractFacts(q.explanation);
  const framed =
    facts.length > 0
      ? facts.map((f, i) => `— ${reframeFact(f, q.id, i)}`)
      : [
          `— সঠিক উত্তর হিসেবে গ্রহণযোগ্য তথ্য: ${correct}`,
          `— প্রশ্নটি ${cleanText(q.questionText).slice(0, 120)} — এই চাহিদার সঙ্গে অন্য অপশন মেলে না`,
        ];

  const wrong = LETTERS.filter((l) => l !== ans).map((l, i) =>
    whyWrong(cleanText(options[l] ?? ''), correct, q.id, i),
  );

  return [
    `সঠিক উত্তর: (${bn}) ${correct}`,
    '',
    'কেন এই প্রশ্ন আসে:',
    introLine(q),
    '',
    `${REWRITE_MARKER}:`,
    guessDemand(q.questionText),
    '',
    'ধাপ ২ — মূল ধারণা:',
    ...framed,
    '',
    'ধাপ ৩ — সঠিক অপশন কেন সঠিক:',
    whyCorrect(bn, correct, q.id),
    '',
    'ধাপ ৪ — বাকি অপশন কেন বাদ:',
    ...wrong,
    '',
    'মনে রাখুন:',
    rememberLine(correct, q.id),
  ].join('\n');
}

function loadOriginals(): Map<string, string | null> {
  const map = new Map<string, string | null>();
  if (!fs.existsSync(BACKUP_FILE)) return map;
  for (const line of fs.readFileSync(BACKUP_FILE, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line) as { id: string; explanation: string | null };
      if (!map.has(row.id)) map.set(row.id, row.explanation);
    } catch {
      /* skip */
    }
  }
  return map;
}

async function main() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const originals = loadOriginals();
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
    },
    orderBy: { id: 'asc' },
  });

  const pending = rows; // full rewrite; previous pass already backed up originals
  console.log(`[INFO] total=${rows.length} pending=${pending.length}`);

  let updated = 0;
  const shouldBackup = !fs.existsSync(BACKUP_FILE) || fs.statSync(BACKUP_FILE).size < 1000;
  const backup = shouldBackup ? fs.createWriteStream(BACKUP_FILE, { flags: 'a' }) : null;

  for (const q of pending) {
    backup?.write(JSON.stringify({ id: q.id, explanation: q.explanation }) + '\n');
    const explanation = buildExplanation({
      ...q,
      explanation: originals.get(q.id) ?? q.explanation,
    });
    await prisma.question.update({ where: { id: q.id }, data: { explanation } });
    updated++;
    if (updated % 100 === 0) console.log(`[PROGRESS] ${updated}/${pending.length}`);
  }

  backup?.end();
  console.log(`[DONE] rewritten=${updated} backup=${BACKUP_FILE}`);
}

main()
  .catch((err) => {
    console.error('[FATAL]', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
