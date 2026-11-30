export interface PreviousYearExam {
  examName: string;
  examDate: string;
}

/** Normalize Prisma's Json value into a clean array of exam tags. */
export function normalizePreviousYearExams(value: unknown): PreviousYearExam[] {
  if (!Array.isArray(value)) return [];
  const out: PreviousYearExam[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const examName = typeof row.examName === 'string' ? row.examName.trim() : '';
    const examDate = typeof row.examDate === 'string' ? row.examDate.trim() : '';
    if (examName) out.push({ examName, examDate });
  }
  return out;
}
