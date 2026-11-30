export interface QuestionSetDto {
  id: string;
  subExamCategoryId: string;
  title: string;
  date: Date;
  totalMarks: number;
  duration: number;
  subject: string;
  topics: string | null;
  sourceMaterial: string | null;
  markPerQuestion: number;
  negativeMark: number;
  isFree: boolean;
  isLive: boolean;
  isActive: boolean;
  createdAt: Date;
  /** Number of questions in this set (for the member-facing details view). */
  questionCount?: number;
  /** Whether the current user may start/see this set. Always true for public responses to free sets. */
  canAccess?: boolean;
  /** True when a member must buy a package to open a paid set. */
  isLocked?: boolean;
  lockReason?: 'NEEDS_SUBSCRIPTION' | 'FREE_LIMIT_REACHED';
}

export interface CreateQuestionSetInput {
  subExamCategoryId: string;
  title: string;
  date: string;
  totalMarks: number;
  duration: number;
  subject: string;
  topics?: string;
  sourceMaterial?: string;
  markPerQuestion?: number;
  negativeMark?: number;
  isFree?: boolean;
  isLive?: boolean;
  isActive?: boolean;
}

export interface UpdateQuestionSetInput {
  title?: string;
  date?: string;
  totalMarks?: number;
  duration?: number;
  subject?: string;
  topics?: string;
  sourceMaterial?: string;
  markPerQuestion?: number;
  negativeMark?: number;
  isFree?: boolean;
  isLive?: boolean;
  isActive?: boolean;
}

export interface BulkUpsertQuestionSetItem {
  id?: string;
  subExamCategoryId: string;
  title: string;
  date: string;
  totalMarks: number;
  duration: number;
  subject: string;
  topics?: string;
  sourceMaterial?: string;
  markPerQuestion?: number;
  negativeMark?: number;
  isFree?: boolean;
  isLive?: boolean;
  isActive?: boolean;
}

export interface MarksheetDto {
  attemptId: string;
  questionSetId: string;
  questionSetTitle: string;
  startedAt: Date;
  submittedAt: Date | null;
  totalCorrect: number;
  totalWrong: number;
  totalUnanswered: number;
  totalMarks: number;
  obtainedMarks: number;
  markPerQuestion: number;
  negativeMark: number;
  subjectWise: SubjectWiseMark[];
}

export interface SubjectWiseMark {
  subject: string;
  correct: number;
  wrong: number;
  unanswered: number;
  finalMark: number;
}

// --- Question types ---

import type { PreviousYearExam } from '../../../shared/utils/previous-year-exams.js';

export interface QuestionDto {
  id: string;
  questionSetId: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string | null;
  examName: string | null;
  subject: string | null;
  topic: string | null;
  subTopic: string | null;
  slug: string | null;
  frequencyTag: string | null;
  previousYearExams: PreviousYearExam[];
  sortOrder: number;
}

/** Full question page data for public SEO endpoint */
export interface PublicQuestionDto {
  id: string;
  slug: string;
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
  frequencyTag: string | null;
  previousYearExams: PreviousYearExam[];
  questionSetId: string;
  questionSetTitle: string;
  examCategoryName: string;
  examCategorySlug: string;
  subExamCategoryName: string;
  subExamCategorySlug: string;
  relatedQuestions: RelatedQuestionDto[];
}

export interface RelatedQuestionDto {
  id: string;
  slug: string;
  questionText: string;
  subject: string | null;
  topic: string | null;
}

/** Question returned during exam (hides correctAnswer & explanation) */
export interface ExamQuestionDto {
  id: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  /** Original keys in displayed order — echoed back when answering so grading can map it. */
  optionOrder: string;
  subject: string | null;
  previousYearExams: PreviousYearExam[];
  sortOrder: number;
}

export interface CreateQuestionInput {
  questionSetId: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation?: string;
  examName?: string;
  subject?: string;
  topic?: string;
  subTopic?: string;
  slug?: string;
  frequencyTag?: string;
  sortOrder?: number;
}

export interface UpdateQuestionInput {
  questionText?: string;
  optionA?: string;
  optionB?: string;
  optionC?: string;
  optionD?: string;
  correctAnswer?: string;
  explanation?: string;
  examName?: string;
  subject?: string;
  topic?: string;
  subTopic?: string;
  slug?: string;
  frequencyTag?: string;
  sortOrder?: number;
}

export interface BulkUpsertQuestionItem {
  /** Present for existing questions (update); absent for new questions (create). */
  id?: string;
  questionSetId: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation?: string;
  examName?: string;
  subject?: string;
  topic?: string;
  subTopic?: string;
  slug?: string;
  frequencyTag?: string;
  sortOrder?: number;
}

// --- Exam attempt types ---

export interface ExamAttemptDto {
  id: string;
  userId: string;
  questionSetId: string;
  startedAt: Date;
  submittedAt: Date | null;
  totalCorrect: number;
  totalWrong: number;
  totalUnanswered: number;
  totalMarks: number;
  obtainedMarks: number;
  isCompleted: boolean;
}

export interface AnswerQuestionInput {
  questionId: string;
  selectedAnswer: string; // displayed position: A, B, C, D
  optionOrder?: string; // permutation token from the exam question view
}

// --- Review types ---

export interface ReviewQuestionDto {
  id: string;
  questionText: string;
  optionA: string;
  optionB: string;
  optionC: string;
  optionD: string;
  correctAnswer: string;
  explanation: string | null;
  subject: string | null;
  previousYearExams: PreviousYearExam[];
  sortOrder: number;
  userAnswer: string | null;
  isCorrect: boolean;
  isFavorite: boolean;
}

export interface QuestionStatsDto {
  questionId: string;
  totalAttempts: number;
  correctCount: number;
  wrongCount: number;
  unansweredCount: number;
}

// --- App settings ---

export interface AppSettingsDto {
  freeLiveLimit: number;
  freeArchiveLimit: number;
  freePaidSetLimit: number;
  newUserWindowDays: number;
}

export interface UpdateAppSettingsInput {
  freeLiveLimit?: number;
  freeArchiveLimit?: number;
  freePaidSetLimit?: number;
  newUserWindowDays?: number;
}

/** Member-readable state of the new-user free trial (no admin endpoint needed). */
export interface FreeTierStatusDto {
  isNewUser: boolean;
  limit: number;
  used: number;
  remaining: number;
  hasActivePackage: boolean;
  eligibleForFreeTrial: boolean;
}
