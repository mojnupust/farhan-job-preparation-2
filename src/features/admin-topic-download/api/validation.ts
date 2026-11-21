import { z } from 'zod';

export const topicSearchSchema = z.object({
  query: z.string().trim().min(2, 'কমপক্ষে ২টি অক্ষর লিখুন').max(200),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  cursor: z.string().min(1).optional(),
});

export const seedJobSchema = z.object({
  setIds: z.array(z.string().min(1)).min(1).max(200),
});

export const seedJobByQuerySchema = z.object({
  query: z.string().trim().min(2).max(200),
  cap: z.coerce.number().int().min(1).max(200).default(100),
});
