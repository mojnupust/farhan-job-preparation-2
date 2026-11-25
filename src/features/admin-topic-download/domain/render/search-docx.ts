import {
  AlignmentType,
  BorderStyle,
  Document,
  Paragraph,
  ShadingType,
  TabStopType,
  TextRun,
} from 'docx';

import { CONTENT_WIDTH, contentWidthFor } from '../../../docx/domain/render/build-docx.js';
import { optionLetterFor, toBengaliNumber } from '../../../docx/domain/render/bengali-utils.js';
import { buildTheme } from '../../../docx/domain/render/theme.js';
import type { QuestionSeedRow } from '../seed-generator.js';
import type { QuestionAnalysisDto } from '../types.js';

export interface SearchDocxStyle {
  columnCount: 1 | 2;
  templateStyle: 'COLORFUL' | 'PLAIN';
  showAnswer: boolean;
  showExplanation: boolean;
  showAnalysis: boolean;
  fontSizePt: number | null;
  brandName: string;
}

const bn = (n: number) => toBengaliNumber(n);
const isoDate = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

/** First topic line, falling back to the question's own topic fields. */
function displayTopic(row: QuestionSeedRow): string {
  const fromSet = (row.setTopics || '')
    .split('\n')
    .map((x) => x.trim())
    .filter(Boolean)[0];
  return (row.subTopic || row.topic || fromSet || row.setTitle || '').slice(0, 160);
}

/** Split on real newlines so Word renders each line separately (not collapsed). */
function multilineRuns(
  text: string,
  props: { font: string; size: number; color?: string },
): TextRun[] {
  return text.split(/\r\n|\r|\n/).map(
    (line, i) =>
      new TextRun({
        font: props.font,
        size: props.size,
        ...(props.color ? { color: props.color } : {}),
        text: line,
        ...(i > 0 ? { break: 1 } : {}),
      }),
  );
}

/** Distinct public exams with their exact names and dates, in encounter order. */
function examOccurrences(analysis: QuestionAnalysisDto): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of analysis.matched) {
    const key = `${m.examName}|${isoDate(m.date)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(`${m.examName} — ${isoDate(m.date)}`);
  }
  return out;
}

/**
 * Renders search-result questions as ONE continuous sequence (no page break
 * per source set), with topic/date meta and the same repeat/exam analysis the
 * seed-file export produces.
 */
export function buildSearchDocx(
  rows: QuestionSeedRow[],
  analyses: Map<string, QuestionAnalysisDto>,
  style: SearchDocxStyle,
): Document {
  const theme = buildTheme({
    fontBn: 'Kalpurush',
    fontSizePt: style.fontSizePt ?? null,
    templateStyle: style.templateStyle,
  });
  const width = contentWidthFor(style.columnCount);
  const font = theme.fontBn;
  const c = (key: string) => theme.colors[key];
  const color = (key: string) => {
    const value = c(key);
    return value ? { color: value } : {};
  };
  const shade = (key: string) => {
    const value = c(key);
    return value ? { shading: { type: ShadingType.CLEAR, fill: value } } : {};
  };
  const children: Paragraph[] = [];

  children.push(
    new Paragraph({
      spacing: { after: 80 },
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: style.brandName,
          bold: true,
          font,
          size: theme.sizes.brandTitle!,
          ...color('brand'),
        }),
      ],
    }),
    new Paragraph({
      spacing: { after: 200 },
      alignment: AlignmentType.CENTER,
      border: {
        bottom: {
          style: BorderStyle.SINGLE,
          size: 6,
          color: c('ruleLine') || '000000',
        },
      },
      children: [
        new TextRun({
          text: `সার্চ ফলাফল প্রশ্নসংগ্রহ — ${bn(rows.length)}টি প্রশ্ন`,
          font,
          size: theme.sizes.meta!,
          ...color('metaText'),
        }),
      ],
    }),
  );

  rows.forEach((row, index) => {
    const analysis = analyses.get(row.id);
    const accent = theme.questionAccents[index % theme.questionAccents.length]!;

    // Source meta: topic name + date are always shown, in one line per question.
    children.push(
      new Paragraph({
        spacing: { before: 140, after: 30 },
        children: [
          new TextRun({
            text: `টপিক: ${displayTopic(row)}   |   সেট: ${row.setTitle}   |   তারিখ: ${isoDate(row.setDate)}`,
            italics: true,
            font,
            size: theme.sizes.meta!,
            ...color('metaText'),
          }),
        ],
      }),
      new Paragraph({
        spacing: { after: 30 },
        children: [
          new TextRun({
            text: `${row.category} › ${row.subCategory}`,
            font,
            size: theme.sizes.meta!,
            ...color('metaText'),
          }),
        ],
      }),
      new Paragraph({
        spacing: { before: 40, after: 60 },
        children: [
          new TextRun({
            text: ` ${bn(index + 1)}. `,
            bold: true,
            font,
            size: theme.sizes.questionNumber!,
            ...color('numberChipText'),
            ...shade('numberChip'),
          }),
          new TextRun({ text: '  ', size: theme.sizes.questionNumber! }),
          new TextRun({
            text: row.questionText,
            bold: true,
            color: accent,
            font,
            size: theme.sizes.questionText!,
          }),
        ],
      }),
    );

    const options: Array<[string, string]> = [
      ['ক', row.optionA],
      ['খ', row.optionB],
      ['গ', row.optionC],
      ['ঘ', row.optionD],
    ];
    const totalLen = options.reduce((sum, [, text]) => sum + (text?.length ?? 0), 0);
    const fontRatio = theme.sizes.questionText! / 24;
    const gridThreshold = Math.max(16, Math.round(44 * (width / CONTENT_WIDTH) / fontRatio));
    const useGrid = totalLen > gridThreshold;
    const letter = optionLetterFor(row.correctAnswer);
    const answerRun = style.showAnswer
      ? new TextRun({
          text: ` উত্তর: ${letter}`,
          bold: true,
          font,
          size: theme.sizes.answerBadge!,
          ...color('answerBadgeText'),
          ...shade('answerBadgeBg'),
        })
      : null;
    const optionRuns = (pairs: Array<[string, string]>) =>
      pairs.flatMap(([label, text], i) => [
        ...(i > 0 ? [new TextRun({ text: '\t' })] : []),
        new TextRun({
          text: `(${label}) ${text}`,
          font,
          size: theme.sizes.optionText!,
          ...color('optionText'),
        }),
      ]);

    if (!useGrid) {
      children.push(
        new Paragraph({
          spacing: { after: 100 },
          tabStops: [
            { type: TabStopType.LEFT, position: Math.round(width * 0.24) },
            { type: TabStopType.LEFT, position: Math.round(width * 0.48) },
            { type: TabStopType.LEFT, position: Math.round(width * 0.72) },
            ...(answerRun ? [{ type: TabStopType.RIGHT, position: width - 140 }] : []),
          ],
          children: answerRun
            ? [...optionRuns(options), new TextRun({ text: '\t' }), answerRun]
            : optionRuns(options),
        }),
      );
    } else {
      children.push(
        new Paragraph({
          spacing: { after: 40 },
          tabStops: [{ type: TabStopType.LEFT, position: Math.round(width * 0.5) }],
          children: optionRuns(options.slice(0, 2)),
        }),
        new Paragraph({
          spacing: { after: 100 },
          tabStops: [
            { type: TabStopType.LEFT, position: Math.round(width * 0.5) },
            ...(answerRun ? [{ type: TabStopType.RIGHT, position: width - 140 }] : []),
          ],
          children: answerRun
            ? [...optionRuns(options.slice(2)), new TextRun({ text: '\t' }), answerRun]
            : optionRuns(options.slice(2)),
        }),
      );
    }

    // Repeat / public-exam analysis — same data as the seed file, rendered inline.
    if (style.showAnalysis && analysis) {
      const exams = examOccurrences(analysis);
      const analysisLines = [
        `🔁 পুনরাবৃত্তি: মোট ${bn(analysis.matchCount)}টি মিল — জব সল্যুশন ক্যাটাগরিতে ${bn(analysis.jobSolutionCount)}টি; প্রাইমারি/NTRCA জব সল্যুশনে ${bn(analysis.primaryJobCount)}টি।`,
        exams.length
          ? `পাবলিক পরীক্ষার নাম ও তারিখ: ${exams.slice(0, 30).join('; ')}${exams.length > 30 ? ` …এবং আরো ${bn(exams.length - 30)}টি।` : ''}`
          : 'পাবলিক পরীক্ষায় অনুরূপ প্রশ্নের কোনো মিল পাওয়া যায়নি।',
      ];
      if (analysis.modification) analysisLines.push(`পরিবর্তন: ${analysis.modification}`);
      children.push(
        new Paragraph({
          spacing: { before: 60, after: 30 },
          children: multilineRuns(analysisLines.join('\n'), {
            font,
            size: theme.sizes.explanationText!,
            color: c('explanationLabel') || '',
          }),
        }),
      );
    }

    if (style.showExplanation && row.explanation?.trim()) {
      children.push(
        new Paragraph({
          spacing: { before: 40, after: 80 },
          children: [
            new TextRun({
              text: 'ব্যাখ্যা: ',
              bold: true,
              font,
              size: theme.sizes.explanationText!,
              ...color('explanationLabel'),
            }),
            ...multilineRuns(row.explanation.trim(), {
              font,
              size: theme.sizes.explanationText!,
              color: c('explanationText') || '',
            }),
          ],
        }),
      );
    }

    // Light separator instead of a page break — questions stay in one sequence.
    children.push(
      new Paragraph({
        spacing: { after: 60 },
        border: {
          bottom: {
            style: BorderStyle.SINGLE,
            size: 2,
            color: c('ruleLine') || 'CCCCCC',
          },
        },
        children: [new TextRun({ text: '', font, size: 2 })],
      }),
    );
  });

  return new Document({
    sections: [
      {
        properties: {
          page: {
            size: { width: 11906, height: 16838 },
            margin: { top: 720, bottom: 720, left: 900, right: 900 },
          },
          ...(style.columnCount === 2 ? { column: { count: 2, space: 400 } } : {}),
        },
        children,
      },
    ],
  });
}
