/**
 * Copies the Farhan MCQ book exam category (category, sub-categories, sets and
 * questions) from the local dev DB to the remote Supabase Postgres DB.
 * Uses idempotent upserts and touches only examcat_farhan_mcq_book.
 *
 * Run:
 *   $env:SUPABASE_DATABASE_URL='postgresql://...'
 *   npx tsx --env-file=.env scripts/seed_book_to_remote.ts
 */
import { PrismaClient, type Prisma } from '@prisma/client';

const REMOTE_URL = process.env.SUPABASE_DATABASE_URL;
if (!REMOTE_URL) throw new Error('SUPABASE_DATABASE_URL is not set');

const CATEGORY_ID = 'examcat_farhan_mcq_book';
const source = new PrismaClient();
const target = new PrismaClient({ datasources: { db: { url: REMOTE_URL } } });

async function main() {
  const category = await source.examCategory.findUnique({
    where: { id: CATEGORY_ID },
    include: {
      subCategories: {
        orderBy: { sortOrder: 'asc' },
        include: {
          questionSets: {
            orderBy: { id: 'asc' },
            include: { questions: { orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] } },
          },
        },
      },
    },
  });
  if (!category) throw new Error(`Local category ${CATEGORY_ID} not found`);

  const setIds = category.subCategories.flatMap((s) => s.questionSets.map((q) => q.id));
  const questionCount = category.subCategories.reduce(
    (n, s) => n + s.questionSets.reduce((m, q) => m + q.questions.length, 0), 0,
  );
  console.log(JSON.stringify({
    source: { subCategories: category.subCategories.length, sets: setIds.length, questions: questionCount },
  }));

  await target.examCategory.upsert({
    where: { id: category.id },
    update: {
      name: category.name, slug: category.slug, icon: category.icon,
      sortOrder: category.sortOrder, isActive: category.isActive,
    },
    create: {
      id: category.id, name: category.name, slug: category.slug, icon: category.icon,
      sortOrder: category.sortOrder, isActive: category.isActive,
      createdAt: category.createdAt, updatedAt: category.updatedAt,
    },
  });

  for (const sub of category.subCategories) {
    await target.subExamCategory.upsert({
      where: { id: sub.id },
      update: {
        examCategoryId: category.id, name: sub.name, slug: sub.slug,
        description: sub.description, sortOrder: sub.sortOrder, isActive: sub.isActive,
      },
      create: {
        id: sub.id, examCategoryId: category.id, name: sub.name, slug: sub.slug,
        description: sub.description, sortOrder: sub.sortOrder, isActive: sub.isActive,
        createdAt: sub.createdAt, updatedAt: sub.updatedAt,
      },
    });
  }
  console.log('[PROGRESS] sub-categories done:', category.subCategories.length);

  let setsDone = 0;
  let questionsDone = 0;
  for (const sub of category.subCategories) {
    for (const set of sub.questionSets) {
      await target.questionSet.upsert({
        where: { id: set.id },
        update: {
          subExamCategoryId: sub.id, title: set.title, date: set.date,
          totalMarks: set.totalMarks, duration: set.duration, subject: set.subject,
          topics: set.topics, sourceMaterial: set.sourceMaterial,
          markPerQuestion: set.markPerQuestion, negativeMark: set.negativeMark,
          isFree: set.isFree, isLive: set.isLive, isActive: set.isActive,
        },
        create: {
          id: set.id, subExamCategoryId: sub.id, title: set.title, date: set.date,
          totalMarks: set.totalMarks, duration: set.duration, subject: set.subject,
          topics: set.topics, sourceMaterial: set.sourceMaterial,
          markPerQuestion: set.markPerQuestion, negativeMark: set.negativeMark,
          isFree: set.isFree, isLive: set.isLive, isActive: set.isActive,
          createdAt: set.createdAt, updatedAt: set.updatedAt,
        },
      });
      setsDone++;

      for (const q of set.questions) {
        const data = {
          questionSetId: set.id, questionText: q.questionText,
          optionA: q.optionA, optionB: q.optionB, optionC: q.optionC, optionD: q.optionD,
          correctAnswer: q.correctAnswer, explanation: q.explanation,
          examName: q.examName, subject: q.subject, topic: q.topic, subTopic: q.subTopic,
          slug: q.slug, frequencyTag: q.frequencyTag,
          previousYearExams: q.previousYearExams as Prisma.InputJsonValue,
          sortOrder: q.sortOrder,
        };
        await target.question.upsert({
          where: { id: q.id },
          update: data,
          create: {
            id: q.id, ...data,
            createdAt: q.createdAt, updatedAt: q.updatedAt,
          },
        });
        questionsDone++;
      }
      if (setsDone % 20 === 0) console.log(`[PROGRESS] sets=${setsDone} questions=${questionsDone}`);
    }
  }

  const verify = await target.question.count({ where: { questionSetId: { in: setIds } } });
  console.log('[DONE]', JSON.stringify({
    category: CATEGORY_ID,
    subCategories: category.subCategories.length,
    sets: setsDone,
    questions: questionsDone,
    remoteQuestionsVerified: verify,
  }));
}

main()
  .catch((e) => { console.error('[FATAL]', e); process.exit(1); })
  .finally(async () => { await source.$disconnect(); await target.$disconnect(); });
