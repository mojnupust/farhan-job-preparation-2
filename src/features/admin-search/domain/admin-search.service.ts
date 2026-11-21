import type { AdminSearchRepository } from './repository.contract.js';
import type { QuestionSearchInput, QuestionSearchResultDto } from './types.js';

/** Admin-only search across every question and explanation in the database. */
export class AdminSearchService {
  constructor(private readonly repository: AdminSearchRepository) {}

  async searchQuestions(input: QuestionSearchInput): Promise<QuestionSearchResultDto> {
    return this.repository.searchQuestions({
      ...input,
      // Collapse whitespace; the repository ANDs the remaining terms.
      query: input.query.replace(/\s+/g, ' ').trim(),
    });
  }
}
