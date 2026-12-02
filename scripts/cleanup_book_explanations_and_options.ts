/**
 * Removes the leading "সঠিক উত্তর: (...) ..." line from every book explanation
 * and strips "ক)/খ)/গ)/ঘ)" prefixes from option texts.
 *
 * Run: npx tsx --env-file=.env scripts/cleanup_book_explanations_and_options.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaClient } from '@prisma/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
const HISTORY_DIR = path.join(DATA_DIR, 'explanation-history');
const PROGRESS = path.join(DATA_DIR, 'book-cleanup-progress.json');

const prisma = new PrismaClient();

function stripAnswerLine(text: string): string {
  if (!/^সঠিক উত্তর:/.test(text)) return text;
  const lines = text.split(/\r?\n/);
  lines.shift();
  if (lines[0]?.trim() === '') lines.shift();
  return lines.join('\n');
}
function stripOptionLabel(option: string): string {
  return option.replace(/^\s*[কখগঘ][\).]\s*/, '');
}

async function main() {
  const rows = await prisma.question.findMany({
    where: { questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } } },
    select: {
      id: true, explanation: true,
      optionA: true, optionB: true, optionC: true, optionD: true,
    },
  });

  fs.mkdirSync(HISTORY_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const snapshot = path.join(HISTORY_DIR, `before-book-cleanup-${stamp}.jsonl`);
  const out = fs.createWriteStream(snapshot);
  for (const r of rows) {
    out.write(JSON.stringify({
      id: r.id, explanation: r.explanation,
      optionA: r.optionA, optionB: r.optionB, optionC: r.optionC, optionD: r.optionD,
    }) + '\n');
  }
  await new Promise<void>((resolve) => out.end(resolve));
  const snapshots = fs.readdirSync(HISTORY_DIR).filter((f) => f.startsWith('before-book-cleanup-') && f.endsWith('.jsonl')).sort();
  for (const old of snapshots.slice(0, -3)) fs.unlinkSync(path.join(HISTORY_DIR, old));

  let explanationsChanged = 0;
  let optionValuesChanged = 0;
  let optionQuestionsChanged = 0;
  for (const r of rows) {
    const explanation = stripAnswerLine(r.explanation ?? '');
    const optionA = stripOptionLabel(r.optionA);
    const optionB = stripOptionLabel(r.optionB);
    const optionC = stripOptionLabel(r.optionC);
    const optionD = stripOptionLabel(r.optionD);
    const optionsChanged = [optionA, optionB, optionC, optionD].some(
      (v, i) => v !== [r.optionA, r.optionB, r.optionC, r.optionD][i],
    );
    if (explanation === (r.explanation ?? '') && !optionsChanged) continue;
    if (explanation !== (r.explanation ?? '')) explanationsChanged++;
    if (optionsChanged) {
      optionQuestionsChanged++;
      optionValuesChanged += [optionA, optionB, optionC, optionD].filter(
        (v, i) => v !== [r.optionA, r.optionB, r.optionC, r.optionD][i],
      ).length;
    }
    await prisma.question.update({
      where: { id: r.id },
      data: { explanation, optionA, optionB, optionC, optionD },
    });
  }

  const verify = await prisma.question.findMany({
    where: { questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } } },
    select: { explanation: true, optionA: true, optionB: true, optionC: true, optionD: true },
  });
  const remainingLabels = verify.filter((r) => /^সঠিক উত্তর:/.test(r.explanation ?? '')).length;
  const remainingOptions = verify.reduce((sum, r) => sum + [r.optionA, r.optionB, r.optionC, r.optionD]
    .filter((o) => /^\s*[কখগঘ][\).]\s*/.test(o)).length, 0);

  fs.writeFileSync(PROGRESS, JSON.stringify({
    updatedAt: new Date().toISOString(),
    bookQuestions: rows.length,
    explanationsChanged,
    optionQuestionsChanged,
    optionValuesChanged,
    remainingLabels,
    remainingOptions,
    snapshot,
  }, null, 2));
  console.log('[DONE]', JSON.stringify({
    bookQuestions: rows.length, explanationsChanged, optionQuestionsChanged,
    optionValuesChanged, remainingLabels, remainingOptions, snapshot,
  }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(() => prisma.$disconnect());
