import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();

async function main() {
  const total = await prisma.question.count({
    where: { questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } } },
  });
  const v3 = await prisma.question.count({
    where: {
      questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } },
      explanation: { contains: 'ফারহান এমসিকিউ নোট · v3' },
    },
  });
  const empty = await prisma.question.count({
    where: {
      questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } },
      OR: [{ explanation: null }, { explanation: '' }],
    },
  });
  const oldStep = await prisma.question.count({
    where: {
      questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } },
      explanation: { contains: 'ধাপ ১ — প্রশ্নটা কী চায়' },
    },
  });
  console.log(JSON.stringify({ total, v3, empty, oldStep, allNew: total === v3 && empty === 0 && oldStep === 0 }, null, 2));
}

main().finally(() => prisma.$disconnect());
