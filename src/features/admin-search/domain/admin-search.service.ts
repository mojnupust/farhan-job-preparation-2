import type { AdminSearchRepository } from './repository.contract.js';
import type { QuestionSearchInput, QuestionSearchResultDto } from './types.js';

type CacheEntry = { at: number; value: QuestionSearchResultDto };

const CACHE_TTL_MS = 30_000;
const CACHE_MAX = 300;

/** Admin-only search across every question and explanation in the database. */
export class AdminSearchService {
  private readonly cache = new Map<string, CacheEntry>();

  constructor(private readonly repository: AdminSearchRepository) {}

  async searchQuestions(input: QuestionSearchInput): Promise<QuestionSearchResultDto> {
    const normalized: QuestionSearchInput = {
      ...input,
      // Collapse whitespace; the repository ANDs the remaining terms.
      query: input.query.replace(/\s+/g, ' ').trim(),
    };
    const key = JSON.stringify([
      normalized.query, normalized.scope, normalized.mode, normalized.anyWord,
      normalized.limit, normalized.cursor, normalized.categoryId,
      normalized.subCategoryId, normalized.questionSetId,
    ]);

    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;

    const value = await this.repository.searchQuestions(normalized);
    if (this.cache.size >= CACHE_MAX) this.cache.clear();
    this.cache.set(key, { at: Date.now(), value });
    return value;
  }
}
