import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
} from '../../../shared/errors/http-errors.js';
import {
  shuffleExamOptions,
  shuffleOptions,
  toDisplayedAnswer,
  toStoredAnswer,
} from '../../../shared/utils/options-shuffle.js';

import type { QuestionSetRepository } from './repository.contract.js';

function paginate<T>(data: T[], total: number, page: number, pageSize: number) {
  return {
    data,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** Shuffle a review view and keep its correct/user letters pointing at the right texts. */
function shuffleReviewQuestions(questions: ReviewQuestionDto[]): ReviewQuestionDto[] {
  return questions.map((question) => {
    const shuffled = shuffleOptions(question);
    const userAnswer = question.userAnswer
      ? toDisplayedAnswer(shuffled.optionOrder, question.userAnswer)
      : null;
    return { ...shuffled, userAnswer, isCorrect: userAnswer === shuffled.correctAnswer };
  });
}

import type {
    AnswerQuestionInput,
    AppSettingsDto,
    BulkUpsertQuestionItem,
    BulkUpsertQuestionSetItem,
    CreateQuestionInput,
    CreateQuestionSetInput,
    ExamAttemptDto,
    ExamQuestionDto,
    FreeTierStatusDto,
    MarksheetDto,
    PublicQuestionDto,
    QuestionDto,
    QuestionSetDto,
    QuestionStatsDto,
    ReviewQuestionDto,
    UpdateAppSettingsInput,
    UpdateQuestionInput,
    UpdateQuestionSetInput,
} from './types.js';

export class QuestionSetService {
  constructor(private readonly repository: QuestionSetRepository) {}

  async getLiveBySubCategoryId(subCategoryId: string): Promise<QuestionSetDto | null> {
    return this.repository.findLiveBySubCategoryId(subCategoryId);
  }

  async getArchiveBySubCategoryId(subCategoryId: string): Promise<QuestionSetDto[]> {
    return this.repository.findArchiveBySubCategoryId(subCategoryId);
  }

  async getArchivePage(subCategoryId: string, page: number, pageSize: number) {
    const { items, total } = await this.repository.findArchivePage(subCategoryId, page, pageSize);
    return paginate(items, total, page, pageSize);
  }

  async getAllBySubCategoryId(subCategoryId: string, isLive?: boolean): Promise<QuestionSetDto[]> {
    return this.repository.findAllBySubCategoryId(subCategoryId, isLive);
  }

  async getById(id: string, userId?: string): Promise<QuestionSetDto> {
    const set = await this.repository.findById(id);
    if (!set) {
      throw new NotFoundError('Question set not found');
    }
    return userId ? this.withAccessState(set, userId) : set;
  }

  /**
   * Single source of truth for the new-user trial: 5 paid sets are free.
   * Free sets and active packages always pass; the 5 slots are shared by live + archive sets.
   */
  async getFreeTierStatus(userId: string): Promise<FreeTierStatusDto> {
    return this.repository.getFreeTierStatus(userId);
  }

  private async withAccessState(set: QuestionSetDto, userId: string): Promise<QuestionSetDto> {
    if (set.isFree) {
      return { ...set, canAccess: true, isLocked: false };
    }
    const status = await this.getFreeTierStatus(userId);
    if (status.hasActivePackage || status.eligibleForFreeTrial) {
      return { ...set, canAccess: true, isLocked: false };
    }
    return {
      ...set,
      canAccess: false,
      isLocked: true,
      lockReason: 'FREE_LIMIT_REACHED',
    };
  }

  /** Enforce access before handing out any question content. */
  async assertCanAccessSet(userId: string, questionSetId: string): Promise<void> {
    const set = await this.getById(questionSetId, userId);
    if (set.isLocked) {
      throw new ForbiddenError(
        'আপনি এই প্রশ্নসেটে প্রবেশ করতে পারবেন না। নতুন ব্যবহারকারী হিসেবে ৫টি পেইড প্রশ্নসেট ফ্রিতে দেওয়া যায়। আরো জন্য প্যাকেজ কিনুন।',
      );
    }
  }

  async create(input: CreateQuestionSetInput): Promise<QuestionSetDto> {
    if (input.isLive) {
      const hasLive = await this.repository.hasLiveSet(input.subExamCategoryId);
      if (hasLive) {
        throw new BadRequestError(
          'A live question set already exists for this sub-category. Archive it first.',
        );
      }
    }
    return this.repository.create(input);
  }

  async update(id: string, input: UpdateQuestionSetInput): Promise<QuestionSetDto> {
    const existing = await this.getById(id);

    if (input.isLive === true && !existing.isLive) {
      const hasLive = await this.repository.hasLiveSet(existing.subExamCategoryId, id);
      if (hasLive) {
        throw new BadRequestError(
          'A live question set already exists for this sub-category. Archive it first.',
        );
      }
    }

    return this.repository.update(id, input);
  }

  async toggleStatus(id: string): Promise<QuestionSetDto> {
    const existing = await this.getById(id);

    if (!existing.isLive) {
      const hasLive = await this.repository.hasLiveSet(existing.subExamCategoryId, id);
      if (hasLive) {
        throw new BadRequestError(
          'A live question set already exists for this sub-category. Archive it first.',
        );
      }
    }

    return this.repository.update(id, { isLive: !existing.isLive });
  }

  async delete(id: string): Promise<void> {
    await this.getById(id);
    return this.repository.delete(id);
  }

  async getMarksheet(attemptId: string): Promise<MarksheetDto> {
    const marksheet = await this.repository.getMarksheet(attemptId);
    if (!marksheet) {
      throw new NotFoundError('Marksheet not found');
    }
    return marksheet;
  }

  async getUserAttemptForSet(
    userId: string,
    questionSetId: string,
  ): Promise<{ id: string; isCompleted: boolean } | null> {
    return this.repository.getUserAttemptForSet(userId, questionSetId);
  }

  // --- Question CRUD (admin) ---

  async getQuestionsBySetId(questionSetId: string): Promise<QuestionDto[]> {
    await this.getById(questionSetId); // ensure set exists
    return this.repository.getQuestionsBySetId(questionSetId);
  }

  async getQuestionById(id: string): Promise<QuestionDto> {
    const q = await this.repository.getQuestionById(id);
    if (!q) {
      throw new NotFoundError('Question not found');
    }
    return q;
  }

  async createQuestion(input: CreateQuestionInput): Promise<QuestionDto> {
    await this.getById(input.questionSetId);
    return this.repository.createQuestion(input);
  }

  async updateQuestion(id: string, input: UpdateQuestionInput): Promise<QuestionDto> {
    await this.getQuestionById(id);
    return this.repository.updateQuestion(id, input);
  }

  async deleteQuestion(id: string): Promise<void> {
    await this.getQuestionById(id);
    return this.repository.deleteQuestion(id);
  }

  async bulkUpsertQuestions(questions: BulkUpsertQuestionItem[]): Promise<QuestionDto[]> {
    return this.repository.bulkUpsertQuestions(questions);
  }

  async bulkDeleteQuestions(ids: string[]): Promise<void> {
    return this.repository.bulkDeleteQuestions(ids);
  }

  // --- Public SEO question page ---

  async getPublicQuestionBySlug(slug: string): Promise<PublicQuestionDto> {
    const question = await this.repository.getPublicQuestionBySlug(slug);
    if (!question) {
      throw new NotFoundError('Question not found');
    }
    return question;
  }

  // --- Exam flow ---

  async getExamQuestions(questionSetId: string, userId?: string): Promise<ExamQuestionDto[]> {
    if (userId) await this.assertCanAccessSet(userId, questionSetId);
    else await this.getById(questionSetId);
    const questions = await this.repository.getExamQuestions(questionSetId);
    // Fresh permutation on every request — never cache these DTOs.
    return questions.map((question) => shuffleExamOptions(question));
  }

  async startExam(userId: string, questionSetId: string): Promise<ExamAttemptDto> {
    const set = await this.getById(questionSetId);
    const existing = await this.repository.getUserAttemptForSet(userId, questionSetId);

    // If already attempted and completed, throw error
    if (existing?.isCompleted) {
      throw new BadRequestError('You have already attempted this exam');
    }

    // If already started (not completed), return the existing attempt
    if (existing) {
      return this.repository.getExamAttempt(existing.id) as Promise<ExamAttemptDto>;
    }

    // Free sets are always open. Paid sets: new users get 5 free in total (live + archive),
    // subscribers bypass the trial entirely.
    if (!set.isFree) {
      const status = await this.getFreeTierStatus(userId);
      if (!status.hasActivePackage) {
        if (!status.eligibleForFreeTrial) {
          throw new ForbiddenError(
            'আপনার ফ্রি ট্রায়াল শেষ হয়ে গেছে। আরো পরীক্ষায় অংশ নিতে প্যাকেজ কিনুন।',
          );
        }
        const consumed = await this.repository.consumeFreePaidSet(userId, status.limit);
        if (!consumed) {
          throw new ForbiddenError(
            'আপনার ফ্রি ট্রায়াল শেষ হয়ে গেছে। আরো পরীক্ষায় অংশ নিতে প্যাকেজ কিনুন।',
          );
        }
      }
    }

    return this.repository.startExamAttempt(userId, questionSetId);
  }

  async answerQuestion(
    attemptId: string,
    userId: string,
    input: AnswerQuestionInput,
  ): Promise<void> {
    const attempt = await this.repository.getExamAttempt(attemptId);
    if (!attempt) {
      throw new NotFoundError('Exam attempt not found');
    }
    if (attempt.userId !== userId) {
      throw new BadRequestError('Unauthorized attempt access');
    }
    if (attempt.isCompleted) {
      throw new BadRequestError('Exam already submitted');
    }
    // Get the correct answer for this question
    const question = await this.repository.getQuestionById(input.questionId);
    if (!question) {
      throw new NotFoundError('Question not found');
    }
    // The client sends the displayed position; map it back to the stored letter.
    const storedAnswer = toStoredAnswer(input.optionOrder, input.selectedAnswer);
    await this.repository.answerQuestion(attemptId, { ...input, selectedAnswer: storedAnswer }, question.correctAnswer);
  }

  async submitExam(attemptId: string, userId: string): Promise<ExamAttemptDto> {
    const attempt = await this.repository.getExamAttempt(attemptId);
    if (!attempt) {
      throw new NotFoundError('Exam attempt not found');
    }
    if (attempt.userId !== userId) {
      throw new BadRequestError('Unauthorized attempt access');
    }
    if (attempt.isCompleted) {
      throw new BadRequestError('Exam already submitted');
    }
    const set = await this.getById(attempt.questionSetId);
    return this.repository.submitExam(attemptId, set.markPerQuestion, set.negativeMark);
  }

  // --- Review & stats ---

  async getReviewQuestions(attemptId: string, userId: string): Promise<ReviewQuestionDto[]> {
    return shuffleReviewQuestions(await this.repository.getReviewQuestions(attemptId, userId));
  }

  async getQuestionsForReview(questionSetId: string, userId: string): Promise<ReviewQuestionDto[]> {
    await this.assertCanAccessSet(userId, questionSetId);
    return shuffleReviewQuestions(await this.repository.getQuestionsForReview(questionSetId, userId));
  }

  async getQuestionsForReviewPage(questionSetId: string, userId: string, page: number, pageSize: number) {
    await this.assertCanAccessSet(userId, questionSetId);
    const { items, total } = await this.repository.getQuestionsForReviewPage(
      questionSetId, userId, page, pageSize,
    );
    return paginate(shuffleReviewQuestions(items), total, page, pageSize);
  }

  async getQuestionStats(questionId: string): Promise<QuestionStatsDto> {
    return this.repository.getQuestionStats(questionId);
  }

  // --- Favorites ---

  async getFavoriteQuestions(userId: string): Promise<ReviewQuestionDto[]> {
    return this.repository.getFavoriteQuestions(userId);
  }

  async toggleFavorite(userId: string, questionId: string): Promise<boolean> {
    return this.repository.toggleFavorite(userId, questionId);
  }

  // --- App settings ---

  async getAppSettings(): Promise<AppSettingsDto> {
    return this.repository.getAppSettings();
  }

  async updateAppSettings(input: UpdateAppSettingsInput): Promise<AppSettingsDto> {
    return this.repository.updateAppSettings(input);
  }

  async bulkUpsertSets(items: BulkUpsertQuestionSetItem[]): Promise<QuestionSetDto[]> {
    return this.repository.bulkUpsertSets(items);
  }

  async bulkDeleteSets(ids: string[]): Promise<void> {
    return this.repository.bulkDeleteSets(ids);
  }
}
