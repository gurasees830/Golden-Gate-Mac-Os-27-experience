import { evaluate, formatNumber, looksLikeMath } from './calc';
import { convert, tidy } from './units';

/** Finds things in text that you can act on: links, addresses, numbers, dates and sums. */
export type Found =
  | { kind: 'email' | 'phone' | 'url'; value: string }
  | { kind: 'date'; value: string }
  | { kind: 'math' | 'convert'; value: string; result: string };

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const TIME = '(?:\\s*(?:,|at|@|from)?\\s*\\d{1,2}(?::\\d{2})?\\s*(?:am|pm)|\\s*(?:,|at|@|from)\\s*\\d{1,2}:\\d{2})?';
const DATE = new RegExp(
  `\\b(?:(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?,?\\s+)?(?:${MONTH}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?|\\d{1,2}(?:st|nd|rd|th)?\\s+${MONTH}(?:,?\\s+\\d{4})?)${TIME}\\b|\\b(?:today|tonight|tomorrow|(?:next\\s+|this\\s+)?(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday))${TIME}\\b`,
  'gi',
);

export function detect(text: string): Found[] {
  const out: Found[] = [];
  const add = (f: Found) => {
    if (!out.some((x) => x.kind === f.kind && x.value.toLowerCase() === f.value.toLowerCase())) out.push(f);
  };
  for (const m of text.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) add({ kind: 'email', value: m[0].replace(/\.$/, '') });
  const rest = text.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, ' ');
  for (const m of rest.matchAll(/\bhttps?:\/\/[^\s<>"')]+|\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|org|net|io|dev|app|in|co|edu|gov|ai)\b(?:\/[^\s<>"')]*)?/gi)) add({ kind: 'url', value: m[0].replace(/[.,;:]$/, '') });
  for (const m of rest.matchAll(/(?<![\d.,/-])\+?\d[\d\s().-]{7,16}\d(?![\d/-])/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length >= 10 && digits.length <= 13 && !/^\d{4}\s?-\s?\d{2}\s?-\s?\d{2}/.test(m[0])) add({ kind: 'phone', value: m[0].trim() });
  }
  for (const m of rest.matchAll(DATE)) add({ kind: 'date', value: m[0].trim() });
  for (const line of rest.split('\n')) {
    const t = line.trim();
    // A sum may sit inside a sentence. Spaces around the operator (or a × or ÷) tell it from dates and phone numbers.
    const sum = line.match(/(?<![\w.])\(?\d[\d,.]*%?\)?(?:\s*[-+*/×÷^]\s*\(*\d[\d,.]*%?\)*)+/)?.[0].trim();
    if (sum && looksLikeMath(sum) && (/\d\)?\s+[-+*/]\s+\(?\d/.test(sum) || /[*×÷^]/.test(sum))) {
      try {
        add({ kind: 'math', value: sum, result: formatNumber(evaluate(sum)) });
      } catch {
        /* not a sum after all */
      }
    } else if (/^[\d.,]+\s?[a-z°/²]+$/i.test(t)) {
      const other = OTHER_UNIT[t.replace(/^[\d.,\s]+/, '').toLowerCase()];
      const c = other && convert(`${t} to ${other}`);
      if (c) add({ kind: 'convert', value: t, result: `${tidy(c.result)} ${c.to}` });
    }
  }
  return out.slice(0, 8);
}
const OTHER_UNIT: Record<string, string> = { km: 'miles', mi: 'km', miles: 'km', kg: 'pounds', lb: 'kg', lbs: 'kg', cm: 'inches', in: 'cm', ft: 'm', m: 'feet', '°c': 'f', '°f': 'c', l: 'gallons', oz: 'g', g: 'oz' };
