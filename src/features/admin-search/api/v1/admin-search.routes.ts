import type { PrismaClient } from '@prisma/client';
import type { AwilixContainer } from 'awilix';
import { Router } from 'express';

import { authenticate, authorize } from '../../../../infrastructure/middleware/authenticate.js';
import { validate } from '../../../../infrastructure/middleware/validate.js';
import { asyncHandler } from '../../../../shared/utils/async-handler.js';
import { AdminSearchService } from '../../domain/admin-search.service.js';
import type { QuestionSearchInput } from '../../domain/types.js';
import { AdminSearchPrismaRepository } from '../../infra/admin-search.prisma-repository.js';
import { questionSearchSchema } from '../validation.js';

export function createAdminSearchRoutes(container: AwilixContainer): Router {
  const router = Router();
  const prisma = container.resolve<PrismaClient>('prismaClient');
  const service = new AdminSearchService(new AdminSearchPrismaRepository(prisma));

  // Admin-only global search across question text and explanations.
  router.get(
    '/questions',
    authenticate,
    authorize('ADMIN'),
    validate({ query: questionSearchSchema }),
    asyncHandler(async (req, res) => {
      const params = req.query as unknown as QuestionSearchInput;
      const data = await service.searchQuestions({
        query: params.query,
        scope: params.scope ?? 'all',
        mode: params.mode ?? 'partial',
        anyWord: params.anyWord ?? false,
        limit: params.limit,
        ...(params.cursor && { cursor: params.cursor }),
        ...(params.categoryId && { categoryId: params.categoryId }),
        ...(params.subCategoryId && { subCategoryId: params.subCategoryId }),
        ...(params.questionSetId && { questionSetId: params.questionSetId }),
      });
      res.json({ data });
    }),
  );

  return router;
}
