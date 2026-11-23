import { Prisma, type PrismaClient } from '@prisma/client';

import type { AdminTopicDownloadRepository } from '../domain/repository.contract.js';
import { extractExamInfo } from '../domain/similarity-engine.js';
import type { QuestionSeedRow, SeedSetInput } from '../domain/seed-generator.js';
import type { TopicSearchResultDto, TopicSetHitDto } from '../domain/types.js';

type SetRow = {
  id: string;
  title: string;
  topics: string | null;
  date: Date;
  is_live: boolean;
  is_free: boolean;
  question_count: number;
  sub_id: string;
  sub_name: string;
  cat_id: string;
  cat_name: string;
};

const MAX_COUNT = 200;

export class AdminTopicDownloadPrismaRepository implements AdminTopicDownloadRepository {
  constructor(private readonly prisma: PrismaClient) {}

  private where(query: string, includeCursor: boolean, cursor?: string): Prisma.Sql {
    const terms = query.split(/\s+/).filter(Boolean).slice(0, 8);
    const parts = terms.map(t => Prisma.sql`qs."topics" ILIKE ${'%' + t + '%'}`);
    if (includeCursor && cursor) parts.push(Prisma.sql`qs."id" > ${cursor}`);
    return Prisma.sql`WHERE ${Prisma.join(parts, ' AND ')}`;
  }

  private readonly from = Prisma.sql`
    FROM "question_sets" qs
    JOIN "sub_exam_categories" sc ON sc."id" = qs."sub_exam_category_id"
    JOIN "exam_categories" ec ON ec."id" = sc."exam_category_id"
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS c FROM "questions" q WHERE q."question_set_id" = qs."id"
    ) qc ON true
  `;

  private mapRow(r: SetRow): TopicSetHitDto {
    return {
      setId: r.id,
      title: r.title,
      topics: r.topics,
      date: r.date,
      examName: extractExamInfo(r.topics, r.date).name,
      questionCount: r.question_count || 0,
      isLive: r.is_live,
      isFree: r.is_free,
      subExamCategory: { id: r.sub_id, name: r.sub_name },
      examCategory: { id: r.cat_id, name: r.cat_name },
    };
  }

  async searchSets(query: string, limit: number, cursor?: string): Promise<TopicSearchResultDto> {
    const counted = await this.prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
      SELECT count(*)::int AS count FROM (
        SELECT qs."id" ${this.from} ${this.where(query, false)}
        LIMIT ${MAX_COUNT + 1}
      ) t
    `);
    const total = counted[0]?.count ?? 0;
    const rows = await this.prisma.$queryRaw<SetRow[]>(Prisma.sql`
      SELECT qs."id", qs."title", qs."topics", qs."date", qs."is_live", qs."is_free",
             qc."c" AS question_count,
             sc."id" AS sub_id, sc."name" AS sub_name,
             ec."id" AS cat_id, ec."name" AS cat_name
      ${this.from} ${this.where(query, true, cursor)}
      ORDER BY qs."id"
      LIMIT ${limit + 1}
    `);
    const hasNext = rows.length > limit;
    const items = (hasNext ? rows.slice(0, limit) : rows).map(r => this.mapRow(r));
    return {
      query,
      total: total > MAX_COUNT ? MAX_COUNT : total,
      totalCapped: total > MAX_COUNT,
      items,
      nextCursor: hasNext ? items[items.length - 1]!.setId : null,
    };
  }

  async getSetIdsForQuery(query: string, cap: number): Promise<string[]> {
    const terms = query.split(/\s+/).filter(Boolean).slice(0, 8);
    const parts = terms.map(t => Prisma.sql`qs."topics" ILIKE ${'%' + t + '%'}`);
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>(Prisma.sql`
      SELECT qs."id"
      FROM "question_sets" qs
      WHERE ${Prisma.join(parts, ' AND ')}
      ORDER BY qs."id"
      LIMIT ${cap}
    `);
    return rows.map(r => r.id);
  }

  async getSetIdsByScope(
    scope: 'all' | 'category' | 'subcategory',
    id: string | undefined,
    cap: number,
  ): Promise<string[]> {
    const rows = await this.prisma.questionSet.findMany({
      where:
        scope === 'category'
          ? { subExamCategory: { examCategoryId: id! } }
          : scope === 'subcategory'
            ? { subExamCategoryId: id! }
            : {},
      select: { id: true },
      orderBy: { id: 'asc' },
      take: cap,
    });
    return rows.map((r) => r.id);
  }

  async getQuestionsByIds(ids: string[]): Promise<QuestionSeedRow[]> {
    const rows = await this.prisma.question.findMany({
      where: { id: { in: ids } },
      include: {
        questionSet: {
          select: {
            title: true, topics: true, date: true,
            subExamCategory: { select: { name: true, examCategory: { select: { name: true } } } },
          },
        },
      },
    });
    const byId = new Map(rows.map(r => [r.id, r]));
    // preserve the caller's order (search result order)
    return ids.flatMap(id => {
      const r = byId.get(id);
      if (!r) return [];
      return [{
        id: r.id, setId: r.questionSetId, slug: r.slug,
        questionText: r.questionText, optionA: r.optionA, optionB: r.optionB,
        optionC: r.optionC, optionD: r.optionD, correctAnswer: r.correctAnswer,
        explanation: r.explanation, examName: r.examName, subject: r.subject,
        topic: r.topic, subTopic: r.subTopic, sortOrder: r.sortOrder,
        setTitle: r.questionSet.title, subCategory: r.questionSet.subExamCategory.name,
        category: r.questionSet.subExamCategory.examCategory.name,
        setTopics: r.questionSet.topics, setDate: r.questionSet.date,
      }];
    });
  }

  async getSetForSeed(setId: string): Promise<SeedSetInput | null> {
    const set = await this.prisma.questionSet.findUnique({
      where: { id: setId },
      include: {
        subExamCategory: { include: { examCategory: true } },
        questions: { orderBy: { sortOrder: 'asc' } },
      },
    });
    if (!set) return null;
    return {
      id: set.id,
      title: set.title,
      topics: set.topics,
      date: set.date,
      category: set.subExamCategory.examCategory.name,
      subCategory: set.subExamCategory.name,
      questions: set.questions.map(q => ({
        id: q.id, slug: q.slug, questionText: q.questionText,
        optionA: q.optionA, optionB: q.optionB, optionC: q.optionC, optionD: q.optionD,
        correctAnswer: q.correctAnswer, explanation: q.explanation,
        examName: q.examName, subject: q.subject, topic: q.topic, subTopic: q.subTopic,
        sortOrder: q.sortOrder,
      })),
    };
  }
}
