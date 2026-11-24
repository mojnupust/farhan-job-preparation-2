import { z } from 'zod';

import { docxStyleConfigSchema } from '../../docx/api/validation.js';

export const topicSearchSchema = z.object({
  query: z.string().trim().min(2, 'কমপক্ষে ২টি অক্ষর লিখুন').max(200),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().min(1).optional(),
});

export const seedJobSchema = z.object({
  setIds: z.array(z.string().min(1)).min(1).max(200),
});

export const seedJobByQuestionsSchema = z.object({
  questionIds: z.array(z.string().min(1)).min(1).max(200),
});

export const docxJobByQuestionsSchema = z.object({
  questionIds: z.array(z.string().min(1)).min(1).max(200),
  styleConfig: docxStyleConfigSchema.optional(),
});

export const seedJobByQuerySchema = z.object({
  query: z.string().trim().min(2).max(200),
  cap: z.coerce.number().int().min(1).max(200).default(100),
});

/** Bulk scope: all sets, one main category, or one sub-category. */
export const seedJobByScopeSchema = z
  .object({
    scope: z.enum(['all', 'category', 'subcategory']),
    categoryId: z.string().min(1).optional(),
    subCategoryId: z.string().min(1).optional(),
    cap: z.coerce.number().int().min(1).max(500).default(200),
  })
  .refine((v) => v.scope !== 'category' || Boolean(v.categoryId), {
    message: 'categoryId is required for category scope',
  })
  .refine((v) => v.scope !== 'subcategory' || Boolean(v.subCategoryId), {
    message: 'subCategoryId is required for subcategory scope',
  });
