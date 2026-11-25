import type { PrismaClient } from '@prisma/client';
import type { AwilixContainer } from 'awilix';
import { Router } from 'express';

import { authenticate, authorize } from '../../../../infrastructure/middleware/authenticate.js';
import { validate } from '../../../../infrastructure/middleware/validate.js';
import { NotFoundError } from '../../../../shared/errors/http-errors.js';
import { asyncHandler } from '../../../../shared/utils/async-handler.js';
import { AdminTopicDownloadService } from '../../domain/admin-topic-download.service.js';
import type { SearchDocxStyle } from '../../domain/render/search-docx.js';
import { AdminTopicDownloadPrismaRepository } from '../../infra/admin-topic-download.prisma-repository.js';
import { SimilarityEngine } from '../../domain/similarity-engine.js';
import {
  docxJobByQuestionsSchema,
  seedJobByQuestionsSchema,
  seedJobByQuerySchema,
  seedJobByScopeSchema,
  seedJobSchema,
  topicSearchSchema,
} from '../validation.js';

function attachment(res: any, fileName: string, contentType: string) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
}

export function createAdminTopicDownloadRoutes(container: AwilixContainer): Router {
  const router = Router();
  const prisma = container.resolve<PrismaClient>('prismaClient');
  const service = new AdminTopicDownloadService(
    new AdminTopicDownloadPrismaRepository(prisma),
    new SimilarityEngine(prisma),
  );

  // Partial topic search across every question set.
  router.get(
    '/search',
    authenticate,
    authorize('ADMIN'),
    validate({ query: topicSearchSchema }),
    asyncHandler(async (req, res) => {
      const p = req.query as unknown as { query: string; limit: number; cursor?: string };
      res.json({ data: await service.search(p.query, p.limit, p.cursor) });
    }),
  );

  // Single seed-ready file.
  router.get(
    '/set/:setId',
    authenticate,
    authorize('ADMIN'),
    asyncHandler(async (req, res) => {
      const built = await service.buildSeed(req.params.setId!);
      if (!built) throw new NotFoundError('Question set not found');
      attachment(res, built.fileName, 'text/plain; charset=utf-8');
      res.send(built.content);
    }),
  );

  // Bulk job for selected sets.
  router.post(
    '/jobs',
    authenticate,
    authorize('ADMIN'),
    validate({ body: seedJobSchema }),
    asyncHandler(async (req, res) => {
      const id = service.createJob(req.body.setIds);
      res.status(202).json({ data: { jobId: id } });
    }),
  );

  // Bulk job for all sets matching a topic query.
  router.post(
    '/jobs/by-query',
    authenticate,
    authorize('ADMIN'),
    validate({ body: seedJobByQuerySchema }),
    asyncHandler(async (req, res) => {
      const { query, cap } = req.body as { query: string; cap: number };
      const repo = new AdminTopicDownloadPrismaRepository(prisma);
      const ids = await repo.getSetIdsForQuery(query, cap);
      const id = service.createJob(ids);
      res.status(202).json({ data: { jobId: id, setCount: ids.length } });
    }),
  );

  // Seed file from admin-search result question IDs.
  router.post(
    '/jobs/by-questions',
    authenticate,
    authorize('ADMIN'),
    validate({ body: seedJobByQuestionsSchema }),
    asyncHandler(async (req, res) => {
      const id = service.createQuestionJob(req.body.questionIds);
      res.status(202).json({ data: { jobId: id, questionCount: req.body.questionIds.length } });
    }),
  );

  // Word document from admin-search result question IDs.
  router.post(
    '/jobs/docx-by-questions',
    authenticate,
    authorize('ADMIN'),
    validate({ body: docxJobByQuestionsSchema }),
    asyncHandler(async (req, res) => {
      const { questionIds, styleConfig } = req.body as {
        questionIds: string[];
        styleConfig: SearchDocxStyle;
      };
      const id = service.createDocxQuestionJob(questionIds, styleConfig);
      res.status(202).json({ data: { jobId: id, questionCount: questionIds.length } });
    }),
  );

  // Bulk job by scope: whole DB, one main category, or one sub-category.
  router.post(
    '/jobs/by-scope',
    authenticate,
    authorize('ADMIN'),
    validate({ body: seedJobByScopeSchema }),
    asyncHandler(async (req, res) => {
      const { scope, categoryId, subCategoryId, cap } = req.body as {
        scope: 'all' | 'category' | 'subcategory';
        categoryId?: string;
        subCategoryId?: string;
        cap: number;
      };
      const repo = new AdminTopicDownloadPrismaRepository(prisma);
      const ids = await repo.getSetIdsByScope(
        scope,
        scope === 'category' ? categoryId : subCategoryId,
        cap,
      );
      const id = service.createJob(ids);
      res.status(202).json({ data: { jobId: id, setCount: ids.length, scope } });
    }),
  );

  router.get(
    '/jobs/:id',
    authenticate,
    authorize('ADMIN'),
    asyncHandler(async (req, res) => {
      const job = service.getJob(req.params.id!);
      if (!job) throw new NotFoundError('Job not found');
      res.json({ data: job });
    }),
  );

  router.get(
    '/jobs/:id/file',
    authenticate,
    authorize('ADMIN'),
    asyncHandler(async (req, res) => {
      const zip = service.getJobZip(req.params.id!);
      if (!zip) throw new NotFoundError('Job file not ready');
      const job = service.getJob(req.params.id!);
      const fileName = job?.fileName || 'seed-files.zip';
      const contentType = fileName.toLowerCase().endsWith('.docx')
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/zip';
      attachment(res, fileName, contentType);
      res.send(zip);
    }),
  );

  return router;
}
