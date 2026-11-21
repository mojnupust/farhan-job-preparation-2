import type { SeedSetInput } from './seed-generator.js';
import type { TopicSearchResultDto } from './types.js';

export interface AdminTopicDownloadRepository {
  searchSets(query: string, limit: number, cursor?: string): Promise<TopicSearchResultDto>;
  getSetForSeed(setId: string): Promise<SeedSetInput | null>;
  getSetIdsForQuery(query: string, cap: number): Promise<string[]>;
}
