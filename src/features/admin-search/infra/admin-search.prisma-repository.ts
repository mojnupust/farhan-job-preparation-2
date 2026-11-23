import { Prisma, type PrismaClient } from '@prisma/client';

import type { AdminSearchRepository } from '../domain/repository.contract.js';
import type {
  QuestionSearchHitDto,
  QuestionSearchInput,
  QuestionSearchResultDto,
} from '../domain/types.js';

/** Count at most this many matches — enough to say "200+", and keeps broad searches fast. */
// Capping the count lower keeps broad searches fast; the UI shows "50+".
const MAX_COUNT = 50;
const TERM_LIMIT = 4;

type RawHit = {
  id: string;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  correct_answer: string;
  explanation: string | null;
  subject: string | null;
  topic: string | null;
  sub_topic: string | null;
  sort_order: number;
  set_id: string;
  set_title: string;
  set_topics: string | null;
  set_date: Date;
  set_is_live: boolean;
  set_is_free: boolean;
  sub_id: string;
  sub_name: string;
  cat_id: string;
  cat_name: string;
  cat_slug: string;
};

export class AdminSearchPrismaRepository implements AdminSearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async searchQuestions(input: QuestionSearchInput): Promise<QuestionSearchResultDto> {
    // exact mode keeps the full phrase (word order matters); partial mode uses
    // individual words, optionally ORed instead of ANDed.
    const patterns = input.mode === 'exact'
      ? [input.query]
      : input.query.split(' ').filter(Boolean).slice(0, TERM_LIMIT);
    if (patterns.length === 0) {
      return { query: input.query, total: 0, totalCapped: false, items: [], nextCursor: null };
    }

    const where = (): Prisma.Sql => {
      const parts: Prisma.Sql[] = [];

      // Scope decides which fields are searched. "topics" searches only the
      // parent question set's topics; "all" searches all three. GIN trigram
      // indexes (see migration) keep the question/explanation ILIKEs index-backed.
      const termParts = patterns.map((term) => {
        const pattern = '%' + term + '%';
        const fields: Prisma.Sql[] = [];
        if (input.scope === 'all' || input.scope === 'question') {
          fields.push(Prisma.sql`q."question_text" ILIKE ${pattern}`);
        }
        if (input.scope === 'all' || input.scope === 'explanation') {
          fields.push(Prisma.sql`q."explanation" ILIKE ${pattern}`);
        }
        if (input.scope === 'all' || input.scope === 'topics') {
          fields.push(Prisma.sql`qs."topics" ILIKE ${pattern}`);
        }
        return Prisma.sql`(${Prisma.join(fields, ' OR ')})`;
      });
      const joiner = input.mode === 'partial' && input.anyWord ? ' OR ' : ' AND ';
      parts.push(Prisma.sql`(${Prisma.join(termParts, joiner)})`);

      if (input.questionSetId) {
        parts.push(Prisma.sql`q."question_set_id" = ${input.questionSetId}`);
      }
      if (input.subCategoryId) {
        parts.push(Prisma.sql`qs."sub_exam_category_id" = ${input.subCategoryId}`);
      }
      if (input.categoryId) {
        parts.push(Prisma.sql`sc."exam_category_id" = ${input.categoryId}`);
      }
      if (input.cursor) {
        parts.push(Prisma.sql`q."id" > ${input.cursor}`);
      }

      return Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}`;
    };

    const from = Prisma.sql`
      FROM "questions" q
      JOIN "question_sets" qs ON qs."id" = q."question_set_id"
      JOIN "sub_exam_categories" sc ON sc."id" = qs."sub_exam_category_id"
      JOIN "exam_categories" ec ON ec."id" = sc."exam_category_id"
    `;

    // One round-trip only: fetch just enough rows to build the page AND to know
    // whether the result set is capped. Previously this ran two separate scans
    // (a capped COUNT plus the page), which doubled the work for broad terms.
    const fetchLimit = Math.max(MAX_COUNT, input.limit) + 1;
    const rows = await this.prisma.$queryRaw<RawHit[]>(Prisma.sql`
      SELECT
        q."id", q."question_text", q."option_a", q."option_b", q."option_c", q."option_d",
        q."correct_answer", q."explanation", q."subject", q."topic", q."sub_topic", q."sort_order",
        qs."id" AS "set_id", qs."title" AS "set_title", qs."topics" AS "set_topics",
        qs."date" AS "set_date", qs."is_live" AS "set_is_live", qs."is_free" AS "set_is_free",
        sc."id" AS "sub_id", sc."name" AS "sub_name",
        ec."id" AS "cat_id", ec."name" AS "cat_name", ec."slug" AS "cat_slug"
      ${from}
      ${where()}
      ORDER BY q."id"
      LIMIT ${fetchLimit}
    `);

    const totalCapped = rows.length >= fetchLimit;
    const total = totalCapped ? MAX_COUNT : rows.length;
    const hasNext = rows.length > input.limit;
    const items = hasNext ? rows.slice(0, input.limit) : rows;

    return {
      query: input.query,
      total,
      totalCapped,
      items: items.map((row) => toHit(row, patterns, input.scope)),
      nextCursor: hasNext ? items[items.length - 1]!.id : null,
    };
  }
}

function toHit(
  q: RawHit,
  terms: string[],
  scope: QuestionSearchInput['scope'],
): QuestionSearchHitDto {
  const lower = terms.map((term) => term.toLocaleLowerCase());
  const matches = (text: string | null) =>
    Boolean(text) && lower.some((term) => text!.toLocaleLowerCase().includes(term));
  const inScope = (field: 'question' | 'explanation' | 'topics') =>
    scope === 'all' || scope === field;

  const matchedIn: QuestionSearchHitDto['matchedIn'] = [];
  if (inScope('question') && matches(q.question_text)) matchedIn.push('question');
  if (inScope('explanation') && matches(q.explanation)) matchedIn.push('explanation');
  if (inScope('topics') && matches(q.set_topics)) matchedIn.push('topics');

  return {
    id: q.id,
    questionText: q.question_text,
    optionA: q.option_a,
    optionB: q.option_b,
    optionC: q.option_c,
    optionD: q.option_d,
    correctAnswer: q.correct_answer,
    explanation: q.explanation,
    subject: q.subject,
    topic: q.topic,
    subTopic: q.sub_topic,
    sortOrder: q.sort_order,
    matchedIn,
    questionSet: {
      id: q.set_id,
      title: q.set_title,
      topics: q.set_topics,
      date: q.set_date,
      isLive: q.set_is_live,
      isFree: q.set_is_free,
      subExamCategory: {
        id: q.sub_id,
        name: q.sub_name,
        examCategory: { id: q.cat_id, name: q.cat_name, slug: q.cat_slug },
      },
    },
  };
}
