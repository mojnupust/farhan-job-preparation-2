import type { Question, QuestionSet } from '@prisma/client';

import { normalizePreviousYearExams } from '../../../shared/utils/previous-year-exams.js';
import type { ExamQuestionDto, QuestionDto, QuestionSetDto } from './types.js';

type QuestionSetWithCount = QuestionSet & { _count?: { questions: number } };

export const questionSetMapper = {
  toDto(entity: QuestionSetWithCount): QuestionSetDto {
    const isFree = entity.isFree;
    return {
      id: entity.id,
      subExamCategoryId: entity.subExamCategoryId,
      title: entity.title,
      date: entity.date,
      totalMarks: entity.totalMarks,
      duration: entity.duration,
      subject: entity.subject,
      topics: entity.topics,
      sourceMaterial: entity.sourceMaterial,
      markPerQuestion: entity.markPerQuestion,
      negativeMark: entity.negativeMark,
      isFree,
      isLive: entity.isLive,
      isActive: entity.isActive,
      createdAt: entity.createdAt,
      questionCount: entity._count?.questions ?? 0,
      // Default public state; member endpoints replace these with real access state.
      canAccess: isFree,
      isLocked: !isFree,
    };
  },
};

export const questionMapper = {
  toDto(entity: Question): QuestionDto {
    return {
      id: entity.id,
      questionSetId: entity.questionSetId,
      questionText: entity.questionText,
      optionA: entity.optionA,
      optionB: entity.optionB,
      optionC: entity.optionC,
      optionD: entity.optionD,
      correctAnswer: entity.correctAnswer,
      explanation: entity.explanation,
      examName: entity.examName,
      subject: entity.subject,
      topic: entity.topic,
      subTopic: entity.subTopic,
      slug: entity.slug,
      frequencyTag: entity.frequencyTag,
      previousYearExams: normalizePreviousYearExams(entity.previousYearExams),
      sortOrder: entity.sortOrder,
    };
  },

  toExamDto(entity: Question): ExamQuestionDto {
    return {
      id: entity.id,
      questionText: entity.questionText,
      optionA: entity.optionA,
      optionB: entity.optionB,
      optionC: entity.optionC,
      optionD: entity.optionD,
      optionOrder: 'ABCD',
      subject: entity.subject,
      previousYearExams: normalizePreviousYearExams(entity.previousYearExams),
      sortOrder: entity.sortOrder,
    };
  },
};
