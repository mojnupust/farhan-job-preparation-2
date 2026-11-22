import { z } from 'zod';

export const questionSearchSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'কমপক্ষে ২টি অক্ষর লিখুন')
    .max(200, 'সার্চ খুব দীর্ঘ'),
  scope: z.enum(['all', 'question', 'explanation', 'topics']).default('all'),
  mode: z.enum(['partial', 'exact']).default('partial'),
  anyWord: z.coerce.boolean().default(false),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().min(1).optional(),
  categoryId: z.string().min(1).optional(),
  subCategoryId: z.string().min(1).optional(),
  questionSetId: z.string().min(1).optional(),
});
