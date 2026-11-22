/** A single question hit with its full hierarchy for the admin search results UI. */
export type QuestionSearchScope = 'all' | 'question' | 'explanation' | 'topics';

export interface QuestionSearchHitDto {
  id: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string | null;
  subject: string | null;
  topic: string | null;
  subTopic: string | null;
  sortOrder: number;
  /** Which field(s) matched the query — useful for semantic result labelling. */
  matchedIn: Array<'question' | 'explanation' | 'topics'>;
  questionSet: {
    id: string;
    title: string;
    topics: string | null;
    date: Date;
    isLive: boolean;
    isFree: boolean;
    subExamCategory: {
      id: string;
      name: string;
      examCategory: {
        id: string;
        name: string;
        slug: string;
      };
    };
  };
}

export interface QuestionSearchResultDto {
  query: string;
  /** Exact below 200; capped at 200 for very broad terms (see totalCapped). */
  total: number;
  totalCapped: boolean;
  items: QuestionSearchHitDto[];
  nextCursor: string | null;
}

export type QuestionSearchMode = 'partial' | 'exact';

export interface QuestionSearchInput {
  query: string;
  scope: QuestionSearchScope;
  /** partial = each word is a substring; exact = the whole phrase in sequence. */
  mode: QuestionSearchMode;
  /** In partial mode: OR the words instead of AND. */
  anyWord?: boolean;
  limit: number;
  cursor?: string;
  categoryId?: string;
  subCategoryId?: string;
  questionSetId?: string;
}
