/**
 * Restores the ORIGINAL explanations for all book questions from our own DB
 * export (scripts/data/book-explanations-backup.jsonl). No content generation,
 * no rewriting — the text is copied verbatim from the existing database data.
 * A snapshot of the current text is kept before overwriting.
 *
 * Run: npx tsx --env-file=.env scripts/restore_original_explanations.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const BACKUP = path.join(DATA_DIR, 'book-explanations-backup.jsonl');
const HISTORY_DIR = path.join(DATA_DIR, 'explanation-history');
const PROGRESS = path.join(DATA_DIR, 'original-restore-progress.json');

const prisma = new PrismaClient();

type Entry = { id: string; explanation: string };

function loadOriginals(): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of fs.readFileSync(BACKUP, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as Entry;
    // The export holds each row twice, identically. First one wins.
    if (!map.has(row.id)) map.set(row.id, row.explanation);
  }
  return map;
}

async function main() {
  const originals = loadOriginals();
  fs.mkdirSync(HISTORY_DIR, { recursive: true });

  const rows = await prisma.question.findMany({
    where: { id: { in: [...originals.keys()] } },
    select: { id: true, explanation: true },
  });
  const found = new Map(rows.map((r) => [r.id, r.explanation]));

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshot = path.join(HISTORY_DIR, `before-original-restore-${stamp}.jsonl`);
  const out = fs.createWriteStream(snapshot);
  for (const r of rows) out.write(JSON.stringify({ id: r.id, explanation: r.explanation }) + '\n');
  await new Promise<void>((resolve) => out.end(resolve));
  const snapshots = fs.readdirSync(HISTORY_DIR).filter((f) => f.endsWith('.jsonl')).sort();
  for (const old of snapshots.slice(0, -3)) fs.unlinkSync(path.join(HISTORY_DIR, old));

  let updated = 0;
  let unchanged = 0;
  const missing: string[] = [];
  for (const [id, explanation] of originals) {
    if (!found.has(id)) {
      missing.push(id);
      continue;
    }
    if (found.get(id) === explanation) {
      unchanged++;
      continue;
    }
    await prisma.question.update({ where: { id }, data: { explanation } });
    updated++;
  }

  const bookTotal = await prisma.question.count({ where: { id: { startsWith: 'q_book_' } } });
  fs.writeFileSync(PROGRESS, JSON.stringify({
    updatedAt: new Date().toISOString(),
    source: BACKUP,
    originalCount: originals.size,
    bookQuestionsInDb: bookTotal,
    updated,
    unchanged,
    missing,
    snapshot,
  }, null, 2));

  console.log('[DONE]', JSON.stringify({
    originalCount: originals.size,
    bookQuestionsInDb: bookTotal,
    updated,
    unchanged,
    missing: missing.slice(0, 10),
    snapshot,
  }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
