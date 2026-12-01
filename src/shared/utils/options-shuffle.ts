import { randomInt } from 'node:crypto';

export const OPTION_KEYS = ['A', 'B', 'C', 'D'] as const;
export type OptionKey = (typeof OPTION_KEYS)[number];

interface OptionTexts {
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
}

/** Random permutation: for each displayed slot, which original slot it shows. */
function randomOrder(): number[] {
  const order = [0, 1, 2, 3];
  for (let i = order.length - 1; i > 0; i--) {
    const j = randomInt(0, i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

function applyOrder<T extends OptionTexts>(question: T, order: number[]) {
  const texts = [question.optionA, question.optionB, question.optionC, question.optionD];
  return {
    ...question,
    optionA: texts[order[0]!]!,
    optionB: texts[order[1]!]!,
    optionC: texts[order[2]!]!,
    optionD: texts[order[3]!]!,
    optionOrder: order.map((i) => OPTION_KEYS[i]).join(''),
  };
}

/** Exam view: shuffle texts only; correctAnswer stays hidden. */
export function shuffleExamOptions<T extends OptionTexts>(question: T) {
  return applyOrder(question, randomOrder());
}

/** Shuffle option texts and remap the correct-answer letter with them. */
export function shuffleOptions<T extends OptionTexts & { correctAnswer: string }>(
  question: T,
): T & { optionOrder: string } {
  const originalCorrect = OPTION_KEYS.indexOf(question.correctAnswer as OptionKey);
  const order = randomOrder();
  const correctAnswer =
    originalCorrect < 0
      ? question.correctAnswer // cancelled question / no valid key — leave as-is
      : OPTION_KEYS[order.indexOf(originalCorrect)]!;
  return { ...applyOrder(question, order), correctAnswer };
}

/** Translate the displayed letter into the stored letter using the token. */
export function toStoredAnswer(optionOrder: string | undefined | null, displayed: string): string {
  if (!optionOrder || !/^[ABCD]{4}$/.test(optionOrder)) return displayed;
  const i = OPTION_KEYS.indexOf(displayed as OptionKey);
  if (i < 0) return displayed;
  return optionOrder[i]!;
}

/** Translate a stored letter into the displayed letter for a given shuffled view. */
export function toDisplayedAnswer(optionOrder: string | undefined | null, stored: string): string {
  if (!optionOrder || !/^[ABCD]{4}$/.test(optionOrder)) return stored;
  const i = OPTION_KEYS.indexOf(stored as OptionKey);
  if (i < 0) return stored;
  return OPTION_KEYS[optionOrder.indexOf(stored)]!;
}
