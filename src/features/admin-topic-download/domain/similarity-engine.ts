import type { PrismaClient } from '@prisma/client';

import type { SimilarQuestionDto } from './types.js';

const BENGALI_DIGITS: Record<string, string> = {
  '০':'0','১':'1','২':'2','৩':'3','৪':'4','৫':'5','৬':'6','৭':'7','৮':'8','৯':'9',
};
const STOP = new Set([
  'কি','কোন','কোনটি','কে','কার','কখন','কোথায়','কোথায়','কেন','কত','কতটি','কেমন',
  'নিচের','নীচের','নিম্নলিখিত','নিচে','উপরের','এর','এ','এই','এটি','একটি','এক',
  'অন্য','অনেক','সব','সমস্ত','প্রত্যেক','প্রতি','থেকে','দ্বারা','দিয়ে','দিয়ে','সহ',
  'সাথে','সঙ্গে','বা','ও','আর','আরো','আরও','এবং','তবে','কিন্তু','যদি','তাহলে',
  'তা','তাই','তার','তাদের','তিনি','তাকে','তারা','এটা','ওটা','সেটা','যা','যে',
  'যার','যাদের','যাকে','যাতে','যেহেতু','যখন','যেখানে','যেমন','যেভাবে','যেগুলো','যেগুলি',
  'হয়','হয়','হলো','হল','আছে','আছেন','নেই','ছিল','ছিলেন','হবে','হবেন','হয়েছে',
  'হয়েছে','হয়নি','হয়নি','হচ্ছে','হচ্ছেন','ব্যবহার','ব্যবহৃত','বলা','বলে',
  'is','are','was','were','the','a','an','of','to','in','on','at','for','with','and','or',
  'which','what','who','whom','whose','when','where','why','how','that','this','these','those',
  'it','its','as','by','from','be','been','being','do','does','did','have','has','had','will',
  'would','can','could','should','may','might','must','not','no','yes','here','there','word',
  'choose','correct','following','sentence','underlined','make','change','name',
  'their','his','her','she','he','you','your','i','we','our','they','them','me','my','us',
]);

function normalize(s: string): string {
  return (s || '')
    .toLowerCase()
    .replace(/[\u09e6-\u09ef]/g, d => BENGALI_DIGITS[d] || d)
    .replace(/[\u200b-\u200f\u00a0\u2028\u2029]/g, ' ')
    .replace(/\u09df/g, '\u09af')
    .replace(/\u09bc/g, '')
    .replace(/[^0-9a-z\u0980-\u09ff]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
function tokens(s: string): string[] {
  return normalize(s).split(' ').filter(t => t.length > 1 && !STOP.has(t));
}
function trigrams(s: string): Set<string> {
  const n = normalize(s).replace(/ /g, '_');
  const out = new Set<string>();
  for (let i = 0; i <= n.length - 3; i++) out.add(n.slice(i, i + 3));
  return out;
}
function dice(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return 2 * inter / (a.size + b.size);
}
function weightSim(a: Map<string, number>, b: Map<string, number>): number {
  let inter = 0, uni = 0;
  for (const [t, w] of a) { if (b.has(t)) inter += Math.min(w, b.get(t)!); uni += w; }
  for (const [t, w] of b) if (!a.has(t)) uni += w;
  return uni ? inter / uni : 0;
}

type PoolItem = {
  id: string;
  rawText: string;
  text: string;
  tokenSet: Set<string>;
  tri: Set<string>;
  options: string[];
  setTitle: string;
  topics: string | null;
  date: Date;
  category: string;
  subCategory: string;
};

export function extractExamInfo(topics: string | null, date: Date): { name: string; year: string | null } {
  const flat = (topics || '').replace(/\r/g, '');
  const firstLine = flat.split('\n').map(x => x.trim()).filter(Boolean)[0] || '';
  const name = (firstLine || 'জব সল্যুশন পরীক্ষা').replace(/\s+/g, ' ').slice(0, 140);
  const ascii = flat.replace(/[\u09e6-\u09ef]/g, d => BENGALI_DIGITS[d] || d);
  const years = ascii.match(/(?:19|20)\d{2}/g);
  const year = years && years.length ? years[0] : String(date.getUTCFullYear());
  return { name, year };
}

export function sanitizeFileName(s: string): string {
  return (s || '')
    .replace(/[\\/:*?"<>|\r\n]/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 90) || 'question_set';
}

/** Compares two question wordings and describes the modification in Bengali. */
export function describeModification(target: string, matched: string): string {
  const a = tokens(target), b = tokens(matched);
  const sa = new Set(a), sb = new Set(b);
  const removed = a.filter(t => !sb.has(t) && t.length > 2).slice(0, 6);
  const added = b.filter(t => !sa.has(t) && t.length > 2).slice(0, 6);
  const numA = normalize(target).match(/\d+/g) || [];
  const numB = normalize(matched).match(/\d+/g) || [];
  const parts: string[] = [];
  if (removed.length) parts.push(`মূল প্রশ্ন থেকে “${removed.join(', ')}” অংশটি বাদ দেওয়া হয়েছে`);
  if (added.length) parts.push(`নতুন করে “${added.join(', ')}” যোগ করা হয়েছে`);
  if (numA.join(',') !== numB.join(',')) {
    parts.push(`সংখ্যাগত তথ্য পরিবর্তন করা হয়েছে (${numA.slice(0, 3).join(', ') || '—'} → ${numB.slice(0, 3).join(', ') || '—'})`);
  }
  if (!parts.length) parts.push('শব্দের ক্রম বা ছোটখাটো ভাষাগত সম্পাদনা ছাড়া মূলত একই প্রশ্ন');
  return parts.join('; ') + '।';
}

export class SimilarityEngine {
  private items: PoolItem[] = [];
  private index = new Map<string, number[]>();
  private docFreq = new Map<string, number>();
  private idf = new Map<string, number>();
  private ready: Promise<void> | null = null;
  private resultCache = new Map<string, SimilarQuestionDto[]>();

  constructor(private readonly prisma: PrismaClient) {}

  ensureReady(): Promise<void> {
    if (!this.ready) this.ready = this.build();
    return this.ready;
  }

  private async build(): Promise<void> {
    const rows = await this.prisma.question.findMany({
      where: {
        questionSet: {
          OR: [
            { subExamCategory: { examCategoryId: 'examcat_6b757fcb5f5f824c94fe76d8' } },
            { subExamCategoryId: 'subcat_51052af904788062ddb1a69c' },
            { subExamCategory: { examCategoryId: 'examcat_02ed6bce054997be43f1d522', name: { contains: 'জব সল্যুশন' } } },
          ],
        },
      },
      select: {
        id: true, questionText: true, optionA: true, optionB: true, optionC: true, optionD: true,
        questionSet: {
          select: {
            title: true, topics: true, date: true,
            subExamCategory: { select: { name: true, examCategory: { select: { id: true, name: true } } } },
          },
        },
      },
    });

    const N = rows.length;
    this.items = rows.map(r => {
      const text = normalize(r.questionText + ' ' + (r.optionA || '') + ' ' + (r.optionB || '') + ' ' + (r.optionC || '') + ' ' + (r.optionD || ''));
      return {
        id: r.id, rawText: r.questionText, text, tokenSet: new Set(tokens(r.questionText)), tri: trigrams(r.questionText),
        options: [r.optionA, r.optionB, r.optionC, r.optionD].map(normalize),
        setTitle: r.questionSet.title, topics: r.questionSet.topics, date: r.questionSet.date,
        category: r.questionSet.subExamCategory.examCategory.name,
        subCategory: r.questionSet.subExamCategory.name,
      };
    });
    for (const it of this.items) {
      for (const t of it.tokenSet) this.docFreq.set(t, (this.docFreq.get(t) || 0) + 1);
    }
    for (const [t, df] of this.docFreq) this.idf.set(t, Math.log((N + 1) / (df + 1)));
    const MAX_DF = 4000;
    this.items.forEach((it, idx) => {
      for (const t of it.tokenSet) {
        if ((this.docFreq.get(t) || 0) > MAX_DF) continue;
        let arr = this.index.get(t);
        if (!arr) { arr = []; this.index.set(t, arr); }
        arr.push(idx);
      }
    });
  }

  findMatches(questionText: string, options: string[], excludeSetId?: string, limit = 10): SimilarQuestionDto[] {
    const cacheKey = normalize(questionText).slice(0, 200) + '|' + (excludeSetId || '');
    const cached = this.resultCache.get(cacheKey);
    if (cached) return cached;

    const tw = new Map<string, number>();
    for (const t of new Set(tokens(questionText))) tw.set(t, this.idf.get(t) ?? Math.log(1001));
    const keyTokens = [...tw.keys()].sort((a, b) => tw.get(b)! - tw.get(a)!).slice(0, 3);
    const topHitToken = keyTokens[0];
    if (!topHitToken) return [];

    const cand = new Set<number>();
    for (const t of tw.keys()) {
      const arr = this.index.get(t);
      if (arr) for (const i of arr) cand.add(i);
    }
    const targetTri = trigrams(questionText);
    const targetOpts = options.map(normalize);
    const scored: Array<{ item: PoolItem; score: number }> = [];

    for (const i of cand) {
      const it = this.items[i]!;
      if (!it.tokenSet.has(topHitToken)) continue;
      const pw = new Map<string, number>();
      for (const t of it.tokenSet) pw.set(t, this.idf.get(t) ?? 0);
      const tokSim = weightSim(tw, pw);
      const ch = dice(targetTri, it.tri);
      let optHit = 0;
      for (const o of targetOpts) if (o && it.options.includes(o)) optHit++;
      const optSim = targetOpts.length ? optHit / targetOpts.length : 0;
      const overlap = keyTokens.filter(k => it.tokenSet.has(k)).length / keyTokens.length;
      const score = 0.55 * tokSim + 0.12 * ch + 0.13 * optSim + 0.20 * overlap;
      if (overlap >= 0.34 && score >= 0.42) scored.push({ item: it, score });
    }
    scored.sort((a, b) => b.score - a.score);
    const out = scored.slice(0, limit).map(({ item, score }) => {
      const info = extractExamInfo(item.topics, item.date);
      return {
        questionId: item.id,
        questionText: item.rawText.slice(0, 500),
        score: Math.round(score * 100),
        setTitle: item.setTitle,
        topics: item.topics,
        date: item.date,
        category: item.category,
        subCategory: item.subCategory,
        examName: info.name,
        year: info.year,
      };
    });
    if (this.resultCache.size > 5000) this.resultCache.clear();
    this.resultCache.set(cacheKey, out);
    return out;
  }
}
