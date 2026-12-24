import { create } from 'zustand';

/**
 * AI that runs on this computer, provided by the browser itself. Chrome ships a language model, a
 * summarizer, a translator and a language detector that work offline once downloaded and never send
 * text anywhere. Browsers without them simply report "unavailable" and callers fall back.
 */
export type Availability = 'unknown' | 'unavailable' | 'downloadable' | 'downloading' | 'available';

interface Monitor {
  addEventListener(type: 'downloadprogress', l: (e: { loaded: number }) => void): void;
}
interface Session {
  prompt(input: string, o?: { signal?: AbortSignal }): Promise<string>;
  promptStreaming(input: string, o?: { signal?: AbortSignal }): ReadableStream<string>;
  destroy(): void;
}
interface ModelApi {
  availability(o?: object): Promise<Exclude<Availability, 'unknown'>>;
  create(o?: object): Promise<Session>;
}
interface SummarizerApi {
  availability(o?: object): Promise<Exclude<Availability, 'unknown'>>;
  create(o?: object): Promise<{ summarize(t: string, o?: object): Promise<string>; destroy(): void }>;
}
interface TranslatorApi {
  availability(o: { sourceLanguage: string; targetLanguage: string }): Promise<Exclude<Availability, 'unknown'>>;
  create(o: object): Promise<{ translate(t: string): Promise<string>; destroy(): void }>;
}
interface DetectorApi {
  availability(): Promise<Exclude<Availability, 'unknown'>>;
  create(o?: object): Promise<{ detect(t: string): Promise<{ detectedLanguage: string; confidence: number }[]>; destroy(): void }>;
}
const api = globalThis as unknown as { LanguageModel?: ModelApi; Summarizer?: SummarizerApi; Translator?: TranslatorApi; LanguageDetector?: DetectorApi };

export const useAi = create<{ model: Availability; summarizer: Availability; translator: boolean; progress: number | null }>(() => ({ model: 'unknown', summarizer: 'unknown', translator: !!api.Translator, progress: null }));

const LANG = { expectedInputs: [{ type: 'text', languages: ['en'] }], expectedOutputs: [{ type: 'text', languages: ['en'] }] };

export async function refreshAi() {
  const ask = async (a?: { availability(o?: object): Promise<Availability> }, o?: object): Promise<Availability> => {
    try {
      return a ? await a.availability(o) : 'unavailable';
    } catch {
      return 'unavailable';
    }
  };
  const [model, summarizer] = await Promise.all([ask(api.LanguageModel, LANG), ask(api.Summarizer)]);
  useAi.setState((s) => ({ model: s.progress != null ? 'downloading' : model, summarizer, translator: !!api.Translator }));
  return model;
}

/** Downloading the model takes a few gigabytes, so it only ever starts from the button in Settings. */
export async function downloadModel(): Promise<boolean> {
  if (!api.LanguageModel) return false;
  useAi.setState({ progress: 0, model: 'downloading' });
  try {
    const s = await api.LanguageModel.create({ ...LANG, monitor: (m: Monitor) => m.addEventListener('downloadprogress', (e) => useAi.setState({ progress: e.loaded })) });
    s.destroy();
    return true;
  } catch {
    return false;
  } finally {
    useAi.setState({ progress: null });
    await refreshAi();
  }
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** Ask the on-device model, streaming its answer. Throws when it isn't ready. */
export async function askModel(system: string, history: ChatTurn[], question: string, onText: (full: string) => void, signal?: AbortSignal): Promise<string> {
  if (!api.LanguageModel || useAi.getState().model !== 'available') throw new Error('no on-device model');
  const session = await api.LanguageModel.create({ ...LANG, initialPrompts: [{ role: 'system', content: system }, ...history.slice(-8)], signal });
  try {
    const reader = session.promptStreaming(question, { signal }).getReader();
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      // early versions sent the whole text each time, current ones send only the new part
      text = value.startsWith(text) && text.length > 3 ? value : text + value;
      onText(text);
    }
    return text.trim();
  } finally {
    session.destroy();
  }
}

/** The most telling sentences of a text, in order. Used when the browser has no summarizer. */
export function keySentences(text: string, count = 3): string {
  const sentences = text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter((s) => s.length > 20) ?? [];
  if (sentences.length <= count) return sentences.join(' ') || text.trim();
  const stop = new Set('the a an and or but of to in on at for with is are was were be been it its this that these those as by from i you he she we they not have has had do does did will would can could should if then than so such which who what when where how all any more most some no our your their his her my me us them there here into over under about after before'.split(' '));
  const freq = new Map<string, number>();
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu)?.filter((w) => w.length > 2 && !stop.has(w)) ?? [];
  for (const s of sentences) for (const w of words(s)) freq.set(w, (freq.get(w) ?? 0) + 1);
  const scored = sentences.map((s, i) => {
    const w = words(s);
    const sum = w.reduce((n, x) => n + (freq.get(x) ?? 0), 0);
    return { s, i, score: (sum / Math.pow(w.length || 1, 0.6)) * (i === 0 ? 1.3 : 1) };
  });
  return scored.sort((a, b) => b.score - a.score).slice(0, count).sort((a, b) => a.i - b.i).map((x) => x.s).join(' ');
}

export async function summarize(text: string): Promise<{ text: string; by: 'browser' | 'local' }> {
  if (api.Summarizer && useAi.getState().summarizer === 'available') {
    try {
      const s = await api.Summarizer.create({ type: 'tldr', format: 'plain-text', length: 'medium' });
      const out = await s.summarize(text.slice(0, 12000));
      s.destroy();
      if (out.trim()) return { text: out.trim(), by: 'browser' };
    } catch {
      /* fall through to the built-in method */
    }
  }
  return { text: keySentences(text), by: 'local' };
}

export const LANGUAGES: Record<string, string> = {
  arabic: 'ar', bengali: 'bn', chinese: 'zh', mandarin: 'zh', czech: 'cs', danish: 'da', dutch: 'nl', english: 'en', finnish: 'fi', french: 'fr', german: 'de', greek: 'el', gujarati: 'gu', hebrew: 'iw', hindi: 'hi', hungarian: 'hu', indonesian: 'id', italian: 'it', japanese: 'ja', kannada: 'kn', korean: 'ko', marathi: 'mr', norwegian: 'no', polish: 'pl', portuguese: 'pt', punjabi: 'pa', romanian: 'ro', russian: 'ru', spanish: 'es', swedish: 'sv', tamil: 'ta', telugu: 'te', thai: 'th', turkish: 'tr', ukrainian: 'uk', urdu: 'ur', vietnamese: 'vi',
};

/** Translate on this computer. Returns null when the browser or the language pair isn't supported. */
export async function translate(text: string, target: string, onProgress?: (p: number) => void): Promise<{ text: string; from: string } | null> {
  if (!api.Translator) return null;
  try {
    let from = 'en';
    if (api.LanguageDetector && (await api.LanguageDetector.availability()) !== 'unavailable') {
      const d = await api.LanguageDetector.create();
      const best = (await d.detect(text))[0];
      d.destroy();
      if (best && best.confidence > 0.4 && best.detectedLanguage !== 'und') from = best.detectedLanguage.split('-')[0];
    }
    if (from === target) return { text, from };
    const pair = { sourceLanguage: from, targetLanguage: target };
    if ((await api.Translator.availability(pair)) === 'unavailable') return null;
    const t = await api.Translator.create({ ...pair, monitor: (m: Monitor) => m.addEventListener('downloadprogress', (e) => onProgress?.(e.loaded)) });
    const out = await t.translate(text);
    t.destroy();
    return { text: out, from };
  } catch {
    return null;
  }
}
