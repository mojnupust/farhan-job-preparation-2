import { Packer } from 'docx';
import JSZip from 'jszip';

import { docxStyleConfigSchema } from '../../docx/api/validation.js';
import { buildDocument } from '../../docx/domain/render/build-docx.js';
import type { DocxSetInput } from '../../docx/domain/types.js';
import type { AdminTopicDownloadRepository } from './repository.contract.js';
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
   * Word document from arbitrary question IDs (admin search results), rendered
   * with the same engine as the /docs Word generator.
   */
  createDocxQuestionJob(questionIds: string[], styleConfig?: unknown): string {
    const id = `job_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const style = docxStyleConfigSchema.parse(styleConfig ?? {});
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
    style: ReturnType<typeof docxStyleConfigSchema.parse>,
  ): Promise<void> {
    const job = this.jobs.get(id);
    if (!job) return;
    job.status = 'PROCESSING';
    try {
      const rows = await this.repository.getQuestionsByIds(questionIds);
      // Group selected questions by their parent set; each group becomes a
      // section with a page break, exactly like a normal set-based export.
      const groups = new Map<string, DocxSetInput>();
      for (const row of rows) {
        let group = groups.get(row.setId);
        if (!group) {
          group = {
            meta: {
              title: row.setTitle,
              subject: row.subCategory || row.category || row.setTitle,
              date: row.setDate,
            },
            questions: [],
          };
          groups.set(row.setId, group);
        }
        group.questions.push({
          id: row.id,
          questionText: row.questionText,
          optionA: row.optionA,
          optionB: row.optionB,
          optionC: row.optionC,
          optionD: row.optionD,
          correctAnswer: row.correctAnswer,
          explanation: row.explanation,
          slug: row.slug,
          sortOrder: row.sortOrder,
        });
        job.processed++;
      }
      const document = buildDocument([...groups.values()], style);
      job.zip = await Packer.toBuffer(document);
      job.fileName = `search_results_${rows.length}_questions.docx`;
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
      for (const setId of setIds) {
        const built = await this.buildSeed(setId);
        if (built) zip.file(built.fileName, built.content);
        job.processed++;
      }
      job.zip = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      job.fileName = `ntrca_topic_seed_files_${setIds.length}_sets.zip`;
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
