/**
 * Applies hand-written explanations to the database. No content generation —
 * the text comes only from ANALYSIS/manual/handwritten/*.cjs files.
 * Keeps a snapshot of the previous text and a short progress log.
 *
 * Run: npx tsx --env-file=.env scripts/apply_handwritten_explanations.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const HISTORY_DIR = path.join(DATA_DIR, 'explanation-history');
const MANUAL_DIR = path.join(__dirname, '../../ANALYSIS/manual/handwritten');
const PROGRESS = path.join(DATA_DIR, 'handwritten-progress.json');

const prisma = new PrismaClient();

type Entry = { id: string; explanation: string };

function loadEntries(): { file: string; entries: Entry[] }[] {
  if (!fs.existsSync(MANUAL_DIR)) return [];
  return fs.readdirSync(MANUAL_DIR)
    .filter((f) => f.endsWith('.cjs'))
    .sort()
    .map((file) => ({
      file,
      entries: require(path.join(MANUAL_DIR, file)) as Entry[],
    }));
}

async function main() {
  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  const packs = loadEntries();
  const all = packs.flatMap((p) => p.entries);
  if (all.length === 0) {
    console.log('[INFO] no hand-written entries found');
    return;
  }

  const rows = await prisma.question.findMany({
    where: { id: { in: all.map((e) => e.id) } },
    select: { id: true, explanation: true },
  });
  const found = new Map(rows.map((r) => [r.id, r.explanation]));

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshot = path.join(HISTORY_DIR, `before-handwritten-${stamp}.jsonl`);
  const out = fs.createWriteStream(snapshot);
  for (const r of rows) out.write(JSON.stringify({ id: r.id, explanation: r.explanation }) + '\n');
  await new Promise<void>((resolve) => out.end(resolve));
  const snapshots = fs.readdirSync(HISTORY_DIR).filter((f) => f.endsWith('.jsonl')).sort();
  for (const old of snapshots.slice(0, -3)) fs.unlinkSync(path.join(HISTORY_DIR, old));

  let updated = 0;
  const perPack: Record<string, number> = {};
  for (const pack of packs) {
    let n = 0;
    for (const entry of pack.entries) {
      if (!found.has(entry.id)) {
        console.error(`[WARN] missing question ${entry.id}`);
        continue;
      }
      await prisma.question.update({
        where: { id: entry.id },
        data: { explanation: entry.explanation },
      });
      updated++;
      n++;
    }
    perPack[pack.file] = n;
  }

  fs.writeFileSync(PROGRESS, JSON.stringify({
    updatedAt: new Date().toISOString(),
    totalApplied: updated,
    perPack,
    snapshot,
    source: MANUAL_DIR,
  }, null, 2));
  console.log('[DONE]', JSON.stringify({ updated, perPack, snapshot }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
