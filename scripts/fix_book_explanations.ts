/**
 * Normalises explanations that were imported with escaped newlines ("\n" as
 * two literal characters) into real newline characters, so the UI renders
 * them as separate lines. Safe to re-run: only rows still containing the
 * literal sequence are touched.
 *
 * Run: npx tsx --env-file=.env scripts/fix_book_explanations.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function main() {
  const rows = await prisma.question.findMany({
    where: { explanation: { contains: '\\n' } },
    select: { id: true, explanation: true },
  });

  let changed = 0;
  for (const row of rows) {
    if (!row.explanation) continue;
    const fixed = row.explanation
      .replace(/\\r\\n/g, '\n')
      .replace(/\\r/g, '\n')
      .replace(/\\n/g, '\n');
    if (fixed === row.explanation) continue;
    await prisma.question.update({
      where: { id: row.id },
      data: { explanation: fixed },
    });
    changed++;
  }
  console.log(`checked ${rows.length} rows, fixed ${changed}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
