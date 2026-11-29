import { Packer } from 'docx';
import JSZip from 'jszip';

import type { AdminTopicDownloadRepository } from './repository.contract.js';
import { buildSearchDocx, type SearchDocxStyle } from './render/search-docx.js';
import {
  generateQuestionsSeedFile,
  generateSeedFile,
  seedFileName,
  type SeedSetInput,
} from './seed-generator.js';
import { describeModification, SimilarityEngine } from './similarity-engine.js';
import type { JobStatusDto, QuestionAnalysisDto, TopicSearchResultDto } from './types.js';

type Job = JobStatusDto & {
  setIds: string[];
  questionIds: string[];
  files: Array<{ name: string; data: Buffer }>;
  zip: Buffer | null;
};

export class AdminTopicDownloadService {
  private readonly jobs = new Map<string, Job>();

  constructor(
    private readonly repository: AdminTopicDownloadRepository,
    private readonly engine: SimilarityEngine,
  ) {}

  async search(query: string, limit: number, cursor?: string): Promise<TopicSearchResultDto> {
    return this.repository.searchSets(query, limit, cursor);
  }

  /** Enrich a set's explanations with similar public-exam questions. */
  async analyzeSet(set: SeedSetInput): Promise<{ set: SeedSetInput; analyses: Map<string, QuestionAnalysisDto> }> {
    await this.engine.ensureReady();
    const analyses = new Map<string, QuestionAnalysisDto>();
    for (const q of set.questions) {
      const matched = this.engine.findMatches(q.questionText, [q.optionA, q.optionB, q.optionC, q.optionD], set.id, 10);
      const jobSolutionCount = matched.filter(m =>
        m.category === 'জব সল্যুশন' || m.subCategory.includes('জব সল্যুশন'),
      ).length;
      const primaryJobCount = matched.filter(m =>
        m.subCategory.includes('প্রাইমারি জব সল্যুশন') || /ntrca/i.test(m.subCategory),
      ).length;
      const examNames = new Map<string, string>();
      for (const m of matched) {
        if (m.examName) examNames.set(`${m.examName} (${m.year ?? '—'})`, m.year ?? '');
      }
      const examSummary = [...examNames.keys()].slice(0, 6).join('; ');
      const best = matched[0];
      analyses.set(q.id, {
        questionId: q.id,
        questionText: q.questionText,
        matched,
        matchCount: matched.length,
        jobSolutionCount,
        primaryJobCount,
        examSummary,
        modification: best ? describeModification(q.questionText, best.questionText) : '',
        cameInPublicExam: matched.length > 0,
      });
    }
    return { set, analyses };
  }

  async buildSeed(setId: string): Promise<{ fileName: string; content: string } | null> {
    const set = await this.repository.getSetForSeed(setId);
    if (!set) return null;
    const { analyses } = await this.analyzeSet(set);
    return { fileName: seedFileName(set), content: generateSeedFile(set, analyses) };
  }

  createJob(setIds: string[]): string {
    const id = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.jobs.set(id, {
      id, status: 'PENDING', total: setIds.length, processed: 0,
      fileName: null, error: null, createdAt: new Date(), setIds, questionIds: [], files: [], zip: null,
    });
    void this.runJob(id, setIds);
    return id;
  }

  /** Seed file from arbitrary question IDs (admin search results). */
  createQuestionJob(questionIds: string[]): string {
    const id = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.jobs.set(id, {
      id, status: 'PENDING', total: questionIds.length, processed: 0,
      fileName: null, error: null, createdAt: new Date(), setIds: [], questionIds, files: [], zip: null,
    });
    void this.runQuestionJob(id, questionIds);
    return id;
  }

  /**
   * Advanced Word export: all selected search-result questions in one continuous
   * sequence, with topic/date meta and repeat analysis. Near-identical questions
   * that appear in different exams are emitted only once.
   */
  createDocxQuestionJob(questionIds: string[], style: SearchDocxStyle): string {
    const id = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    this.jobs.set(id, {
      id, status: 'PENDING', total: questionIds.length, processed: 0,
      fileName: null, error: null, createdAt: new Date(), setIds: [], questionIds, files: [], zip: null,
    });
    void this.runDocxQuestionJob(id, questionIds, style);
    return id;
  }

  private async runDocxQuestionJob(
    id: string,
    questionIds: string[],
    style: SearchDocxStyle,
  ): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) return;
    job.status = 'PROCESSING';
    try {
      const rows = await this.repository.getQuestionsByIds(questionIds);
      await this.engine.ensureReady();
      const selected = new Set(questionIds);
      const emitted = new Set<string>();
      const seenText = new Set<string>();
      const kept = new Set<string>();
      const analyses = new Map<string, QuestionAnalysisDto>();

      for (const row of rows) {
        const matched = this.engine.findMatches(
          row.questionText,
          [row.optionA, row.optionB, row.optionC, row.optionD],
          row.setId,
          50,
        );
        const normalized = row.questionText.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
        const duplicate = seenText.has(normalized)
          || matched.some((m) => emitted.has(m.questionId) && selected.has(m.questionId) && m.score >= 70);
        if (!duplicate) {
          kept.add(row.id);
          seenText.add(normalized);
          emitted.add(row.id);
          const examNames = new Map<string, string>();
          for (const m of matched) if (m.examName) examNames.set(`${m.examName} (${m.year ?? '—'})`, m.year ?? '');
          analyses.set(row.id, {
            questionId: row.id, questionText: row.questionText, matched,
            matchCount: matched.length,
            jobSolutionCount: matched.filter(m =>
              m.category === 'জব সল্যুশন' || m.subCategory.includes('জব সল্যুশন'),
            ).length,
            primaryJobCount: matched.filter(m =>
              m.subCategory.includes('প্রাইমারি জব সল্যুশন') || /ntrca/i.test(m.subCategory),
            ).length,
            examSummary: [...examNames.keys()].slice(0, 30).join('; '),
            modification: matched[0] ? describeModification(row.questionText, matched[0].questionText) : '',
            cameInPublicExam: matched.length > 0,
          });
        }
        job.processed++;
      }

      const uniqueRows = rows.filter((row) => kept.has(row.id));
      const document = buildSearchDocx(uniqueRows, analyses, style);
      job.zip = await Packer.toBuffer(document);
      job.fileName = `search_results_${uniqueRows.length}_questions.docx`;
      job.status = 'DONE';
    } catch (err) {
      job.status = 'FAILED';
      job.error = err instanceof Error ? err.message : String(err);
    }
  }

  private async runQuestionJob(id: string, questionIds: string[]): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) return;
    job.status = 'PROCESSING';
    try {
      const rows = await this.repository.getQuestionsByIds(questionIds);
      await this.engine.ensureReady();
      const analyses = new Map<string, QuestionAnalysisDto>();
      for (const q of rows) {
        const matched = this.engine.findMatches(q.questionText, [q.optionA, q.optionB, q.optionC, q.optionD], q.setId, 10);
        const examNames = new Map<string, string>();
        for (const m of matched) if (m.examName) examNames.set(`${m.examName} (${m.year ?? '—'})`, m.year ?? '');
        analyses.set(q.id, {
          questionId: q.id, questionText: q.questionText, matched,
          matchCount: matched.length,
          jobSolutionCount: matched.filter(m => m.category === 'জব সল্যুশন' || m.subCategory.includes('জব সল্যুশন')).length,
          primaryJobCount: matched.filter(m => m.subCategory.includes('প্রাইমারি জব সল্যুশন') || /ntrca/i.test(m.subCategory)).length,
          examSummary: [...examNames.keys()].slice(0, 6).join('; '),
          modification: matched[0] ? describeModification(q.questionText, matched[0].questionText) : '',
          cameInPublicExam: matched.length > 0,
        });
        job.processed++;
      }
      const built = generateQuestionsSeedFile(rows, analyses);
      const zip = new JSZip();
      zip.file(built.fileName, built.content);
      job.zip = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      job.fileName = `search_results_seed_${rows.length}_questions.zip`;
      job.status = 'DONE';
    } catch (err) {
      job.status = 'FAILED';
      job.error = err instanceof Error ? err.message : String(err);
    }
  }

  private async runJob(id: string, setIds: string[]): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) return;
    job.status = 'PROCESSING';
    try {
      await this.engine.ensureReady();
      const zip = new JSZip();
      const usedNames = new Map<string, number>();
      let fileCount = 0;
      for (const setId of setIds) {
        const built = await this.buildSeed(setId);
        if (built) {
          // Safety net: never let two sets overwrite each other in the zip.
          const seen = usedNames.get(built.fileName) ?? 0;
          usedNames.set(built.fileName, seen + 1);
          const name = seen === 0
            ? built.fileName
            : built.fileName.replace(/\.ts$/, `_${seen + 1}.ts`);
          zip.file(name, built.content);
          fileCount++;
        }
        job.processed++;
      }
      job.zip = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      job.fileName = `ntrca_topic_seed_files_${fileCount}_sets.zip`;
      job.status = 'DONE';
    } catch (err) {
      job.status = 'FAILED';
      job.error = err instanceof Error ? err.message : String(err);
    }
  }

  getJob(id: string): JobStatusDto | null {
    const j = this.jobs.get(id);
    if (!j) return null;
    return {
      id: j.id, status: j.status, total: j.total, processed: j.processed,
      fileName: j.fileName, error: j.error, createdAt: j.createdAt,
    };
  }

  getJobZip(id: string): Buffer | null {
    return this.jobs.get(id)?.zip ?? null;
  }
}
