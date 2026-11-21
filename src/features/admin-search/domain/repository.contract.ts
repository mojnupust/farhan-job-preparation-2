import type { QuestionSearchInput, QuestionSearchResultDto } from './types.js';

export interface AdminSearchRepository {
  searchQuestions(input: QuestionSearchInput): Promise<QuestionSearchResultDto>;
}
