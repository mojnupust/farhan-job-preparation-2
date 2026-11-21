export interface TopicSetHitDto {
  setId: string;
  title: string;
  topics: string | null;
  date: Date;
  examName: string;
  questionCount: number;
  isLive: boolean;
  isFree: boolean;
  subExamCategory: { id: string; name: string };
  examCategory: { id: string; name: string };
}

export interface TopicSearchResultDto {
  query: string;
  total: number;
  totalCapped: boolean;
  items: TopicSetHitDto[];
  nextCursor: string | null;
}

export interface SimilarQuestionDto {
  questionId: string;
  questionText: string;
  score: number;
  setTitle: string;
  topics: string | null;
  date: Date;
  category: string;
  subCategory: string;
  examName: string;
  year: string | null;
}

export interface QuestionAnalysisDto {
  questionId: string;
  questionText: string;
  matched: SimilarQuestionDto[];
  matchCount: number;
  jobSolutionCount: number;
  primaryJobCount: number;
  examSummary: string;
  modification: string;
  cameInPublicExam: boolean;
}

export interface JobStatusDto {
  id: string;
  status: 'PENDING' | 'PROCESSING' | 'DONE' | 'FAILED';
  total: number;
  processed: number;
  fileName: string | null;
  error: string | null;
  createdAt: Date;
}
