import { PrismaClient } from '@prisma/client';
const prisma = new PrismaClient();
const ids = ['q_book_00001', 'q_book_00002', 'q_book_00003', 'q_book_00080', 'q_book_01400'];
async function main() {
  const rows = await prisma.question.findMany({
    where: { id: { in: ids } },
    select: { id: true, questionText: true, explanation: true },
  });
  for (const r of rows) {
    console.log('\n====', r.id, r.questionText.slice(0, 70), '====');
    console.log(r.explanation);
  }
  const marked = await prisma.question.count({
    where: {
      questionSet: { subExamCategory: { examCategoryId: 'examcat_farhan_mcq_book' } },
      explanation: { contains: 'ফারহান এমসিকিউ নোট' },
    },
  });
  console.log('\nmarked', marked);
}
main().finally(() => prisma.$disconnect());
