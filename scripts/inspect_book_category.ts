import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const cat = await prisma.examCategory.findFirst({
    where: { OR: [{ slug: 'farhan-mcq-book' }, { id: 'examcat_farhan_mcq_book' }] },
    select: { id: true, name: true, slug: true },
  });
  console.log('category', cat);
  if (!cat) return;
  const n = await prisma.question.count({
    where: { questionSet: { subExamCategory: { examCategoryId: cat.id } } },
  });
  console.log('questions', n);
  const sets = await prisma.questionSet.count({
    where: { subExamCategory: { examCategoryId: cat.id } },
  });
  console.log('sets', sets);
  const sample = await prisma.question.findMany({
    where: { questionSet: { subExamCategory: { examCategoryId: cat.id } } },
    select: {
      id: true,
      questionText: true,
      optionA: true,
      optionB: true,
      optionC: true,
      optionD: true,
      correctAnswer: true,
      explanation: true,
      topic: true,
      subTopic: true,
    },
    orderBy: { sortOrder: 'asc' },
    take: 3,
  });
  for (const q of sample) {
    console.log('\n====', q.id, q.subTopic, '====');
    console.log(q.questionText.slice(0, 120));
    console.log('ANS', q.correctAnswer);
    console.log((q.explanation || '').slice(0, 500));
  }
}

main().finally(() => prisma.$disconnect());
