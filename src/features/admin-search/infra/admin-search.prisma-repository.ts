import { Prisma, type PrismaClient } from '@prisma/client';

import type { AdminSearchRepository } from '../domain/repository.contract.js';
import type {
  QuestionSearchHitDto,
  QuestionSearchInput,
  QuestionSearchResultDto,
} from '../domain/types.js';

/** Display cap for the hit counter — the full result set is still pageable. */
const MAX_COUNT = 50;
const TERM_LIMIT = 8;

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

const FROM = Prisma.sql`
  FROM "questions" q
  JOIN "question_sets" qs ON qs."id" = q."question_set_id"
  JOIN "sub_exam_categories" sc ON sc."id" = qs."sub_exam_category_id"
  JOIN "exam_categories" ec ON ec."id" = sc."exam_category_id"
`;

const COLUMNS = Prisma.sql`
  q."id", q."question_text", q."option_a", q."option_b", q."option_c", q."option_d",
  q."correct_answer", q."explanation", q."subject", q."topic", q."sub_topic", q."sort_order",
  qs."id" AS "set_id", qs."title" AS "set_title", qs."topics" AS "set_topics",
  qs."date" AS "set_date", qs."is_live" AS "set_is_live", qs."is_free" AS "set_is_free",
  sc."id" AS "sub_id", sc."name" AS "sub_name",
  ec."id" AS "cat_id", ec."name" AS "cat_name", ec."slug" AS "cat_slug"
`;

/**
 * Build a tsquery fragment for one search term. Partial mode uses a prefix
 * match so inflected Bengali forms are found; exact mode uses a phrase query.
 * User input is never interpolated into raw SQL.
 */
function tsqueryFor(term: string, exact: boolean): Prisma.Sql {
  if (exact) return Prisma.sql`phraseto_tsquery('simple', ${term})`;
  const clean = term.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  return Prisma.sql`to_tsquery('simple', ${`"${clean}":*`})`;
}

/**
 * One SELECT per field. Keeping the fields in separate statements is what
 * makes PostgreSQL use the GIN full-text indexes — an OR of three tsvector
 * expressions over two tables degrades to recomputing tsvectors for all
 * 644k rows, which is what caused the request timeouts.
 */
function fieldQueries(tsq: Prisma.Sql, scope: QuestionSearchInput['scope']): Prisma.Sql[] {
  const queries: Prisma.Sql[] = [];
  if (scope === 'all' || scope === 'question') {
    queries.push(Prisma.sql`
      SELECT q."id" FROM "questions" q
      WHERE to_tsvector('simple', q."question_text") @@ ${tsq}
    `);
  }
  if (scope === 'all' || scope === 'explanation') {
    queries.push(Prisma.sql`
      SELECT q."id" FROM "questions" q
      WHERE to_tsvector('simple', q."explanation") @@ ${tsq}
    `);
  }
  if (scope === 'all' || scope === 'topics') {
    queries.push(Prisma.sql`
      SELECT q."id" FROM "questions" q
      JOIN "question_sets" qs ON qs."id" = q."question_set_id"
      WHERE to_tsvector('simple', qs."topics") @@ ${tsq}
    `);
  }
  return queries;
}

function scopeFilters(input: QuestionSearchInput): Prisma.Sql {
  const filters: Prisma.Sql[] = [];
  if (input.questionSetId) filters.push(Prisma.sql`q."question_set_id" = ${input.questionSetId}`);
  if (input.subCategoryId) filters.push(Prisma.sql`qs."sub_exam_category_id" = ${input.subCategoryId}`);
  if (input.categoryId) filters.push(Prisma.sql`sc."exam_category_id" = ${input.categoryId}`);
  return filters.length
    ? Prisma.sql` AND ${Prisma.join(filters, ' AND ')}`
    : Prisma.empty;
}

export class AdminSearchPrismaRepository implements AdminSearchRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async searchQuestions(input: QuestionSearchInput): Promise<QuestionSearchResultDto> {
    const exact = input.mode === 'exact';
    const terms = exact
      ? [input.query]
      : input.query
          .split(/\s+/)
          .filter(Boolean)
          .slice(0, TERM_LIMIT)
          .map((term) => term.replace(/[^\p{L}\p{M}\p{N}]/gu, ''))
          .filter(Boolean);

    if (terms.length === 0) {
      return { query: input.query, total: 0, totalCapped: false, items: [], nextCursor: null };
    }

    const fetchLimit = Math.max(MAX_COUNT, input.limit) + 1;

    const termCtes = terms.map((term, index) => {
      const tsq = tsqueryFor(term, exact);
      return Prisma.sql`${Prisma.raw(`t${index}`)} AS (${Prisma.join(fieldQueries(tsq, input.scope), ' UNION ')})`;
    });
    // Default / exact = all words; "any word" = union of the per-term sets.
    const setOp = !exact && input.anyWord ? ' UNION ' : ' INTERSECT ';
    const idsCte = Prisma.sql`
      ids AS (
        SELECT q."id" ${FROM}
        WHERE q."id" IN (${Prisma.join(
          terms.map((_, index) => Prisma.sql`SELECT "id" FROM ${Prisma.raw(`t${index}`)}`),
          setOp,
        )})${scopeFilters(input)}
      )
    `;

    const rows = await this.prisma.$queryRaw<RawHit[]>(Prisma.sql`
      WITH ${Prisma.join([...termCtes, idsCte], ', ')}
      SELECT ${COLUMNS} ${FROM}
      WHERE q."id" IN (
        SELECT "id" FROM ids
        ${input.cursor ? Prisma.sql`WHERE "id" > ${input.cursor}` : Prisma.empty}
        ORDER BY "id" LIMIT ${fetchLimit}
      )
      ORDER BY q."id"
    `);
    return this.buildResult(input, terms, rows);
  }

  private buildResult(
    input: QuestionSearchInput,
    terms: string[],
    rows: RawHit[],
  ): QuestionSearchResultDto {
    // Reaching the cap means there are more results; otherwise this is the
    // exact count. No separate COUNT pass over the whole database.
    const totalCapped = rows.length >= Math.max(MAX_COUNT, input.limit) + 1;
    const total = totalCapped ? MAX_COUNT : rows.length;
    const hasNext = rows.length > input.limit;
    const items = hasNext ? rows.slice(0, input.limit) : rows;
    return {
      query: input.query,
      total,
      totalCapped,
      items: items.map((row) => toHit(row, terms, input.scope)),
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
