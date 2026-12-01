/**
 * Applies the rewritten explanations from Explanation-Rewrite/.../expl/gNNN.json
 * to every farhan-mcq-book question. Copies the current text to a snapshot
 * first; only `explanation` is changed.
 *
 * Run: npx tsx --env-file=.env scripts/apply_rewritten_explanations.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXPL_DIR = 'D:/products/farhan-mcq/Explanation-Rewrite/changed_sets_explanation_rewritten/rewrite_state/expl';
const DATA_DIR = path.join(__dirname, 'data');
const HISTORY_DIR = path.join(DATA_DIR, 'explanation-history');
const PROGRESS = path.join(DATA_DIR, 'rewritten-explanations-progress.json');
const CATEGORY_ID = 'examcat_farhan_mcq_book';

const prisma = new PrismaClient();

function loadRewrites(): Map<string, string> {
  const map = new Map<string, string>();
  for (const file of fs.readdirSync(EXPL_DIR).filter((f) => /^g\d+\.json$/.test(f)).sort()) {
    const data = JSON.parse(fs.readFileSync(path.join(EXPL_DIR, file), 'utf8')) as Record<string, string>;
    for (const [slug, text] of Object.entries(data)) {
      if (map.has(slug) && map.get(slug) !== text) {
        throw new Error(`Conflicting explanations for ${slug}`);
      }
      map.set(slug, text);
    }
  }
  return map;
}

function assertFormat(slug: string, text: string) {
  const lines = text.trim().split('\n');
  const cancelled = (lines[0] ?? '').startsWith('সঠিক উত্তর: (—) ');
  if (cancelled) {
    if (!lines[0]!.includes('প্রশ্নটি বাতিল')) throw new Error(`${slug}: bad cancelled answer line`);
  } else if (!/^সঠিক উত্তর: \([কখগঘ]\) /.test(lines[0] ?? '')) {
    throw new Error(`${slug}: bad answer line`);
  }
  if (!text.includes('সম্পর্কে বিস্তারিত তথ্য:')) throw new Error(`${slug}: missing detail heading`);
  if (!text.includes('বিভ্রান্তিকর অপশনগুলো বিশ্লেষণ:')) throw new Error(`${slug}: missing wrong-option section`);
  if ((text.match(/^❏ /gm) || []).length < 3) throw new Error(`${slug}: too few facts`);
  const expectedWrong = cancelled ? 4 : 3;
  if ((text.match(/^✗ /gm) || []).length !== expectedWrong) throw new Error(`${slug}: wrong-option count`);
  if (!/^উৎস: /m.test(text)) throw new Error(`${slug}: missing source`);
}

async function main() {
  const rewrites = loadRewrites();
  const book = await prisma.question.findMany({
    where: { questionSet: { subExamCategory: { examCategoryId: CATEGORY_ID } } },
    select: { id: true, slug: true, explanation: true },
  });
  const missing = book.filter((q) => !q.slug || !rewrites.has(q.slug)).map((q) => q.slug ?? q.id);
  const extra = [...rewrites.keys()].filter((slug) => !book.some((q) => q.slug === slug));
  if (missing.length || extra.length || rewrites.size !== book.length) {
    throw new Error(`Coverage mismatch: book=${book.length} rewrites=${rewrites.size} missing=${missing.length} extra=${extra.length}`);
  }
  for (const [slug, text] of rewrites) assertFormat(slug, text);

  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshot = path.join(HISTORY_DIR, `before-rewrite-${stamp}.jsonl`);
  const out = fs.createWriteStream(snapshot);
  for (const q of book) {
    out.write(JSON.stringify({ id: q.id, slug: q.slug, explanation: q.explanation }) + '\n');
  }
  await new Promise<void>((resolve) => out.end(resolve));
  const snapshots = fs.readdirSync(HISTORY_DIR).filter((f) => f.startsWith('before-rewrite-') && f.endsWith('.jsonl')).sort();
  for (const old of snapshots.slice(0, -3)) fs.unlinkSync(path.join(HISTORY_DIR, old));

  let updated = 0;
  for (const q of book) {
    const text = rewrites.get(q.slug!)!;
    if (q.explanation === text) continue;
    await prisma.question.update({ where: { id: q.id }, data: { explanation: text } });
    updated++;
    if (updated % 200 === 0) console.log(`[PROGRESS] ${updated}/${book.length}`);
  }

  const samples = await prisma.question.findMany({
    where: { id: { in: book.slice(0, 3).map((q) => q.id) } },
    select: { slug: true, explanation: true },
  });
  const formatOk = samples.every((s) => s.explanation === rewrites.get(s.slug!));

  fs.writeFileSync(PROGRESS, JSON.stringify({
    updatedAt: new Date().toISOString(),
    source: EXPL_DIR,
    bookQuestions: book.length,
    rewrittenExplanations: rewrites.size,
    updated,
    snapshot,
    formatOk,
    missing,
    extra,
  }, null, 2));

  console.log('[DONE]', JSON.stringify({
    bookQuestions: book.length, rewrites: rewrites.size, updated, formatOk, snapshot,
  }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
