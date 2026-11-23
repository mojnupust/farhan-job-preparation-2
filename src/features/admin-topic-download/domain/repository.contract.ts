import type { QuestionSeedRow, SeedSetInput } from './seed-generator.js';
import type { TopicSearchResultDto } from './types.js';

export interface AdminTopicDownloadRepository {
  searchSets(query: string, limit: number, cursor?: string): Promise<TopicSearchResultDto>;
  getSetForSeed(setId: string): Promise<SeedSetInput | null>;
  getSetIdsForQuery(query: string, cap: number): Promise<string[]>;
  getSetIdsByScope(
    scope: 'all' | 'category' | 'subcategory',
    id: string | undefined,
    cap: number,
  ): Promise<string[]>;
  getQuestionsByIds(ids: string[]): Promise<QuestionSeedRow[]>;
}
