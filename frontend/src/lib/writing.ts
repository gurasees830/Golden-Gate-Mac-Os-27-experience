import { askModel, keySentences, summarize, useAi } from './ai';

/**
 * Writing Tools. With the browser's on-device model these are real rewrites. Without it, everything
 * except Rewrite still works from plain rules: common spelling and grammar slips, wordy phrases,
 * contractions, and picking out the sentences that matter.
 */
export type Tool = 'proofread' | 'rewrite' | 'friendly' | 'professional' | 'concise' | 'summary' | 'points' | 'list';
export const TOOLS: { id: Tool; name: string; done: string; ask: string }[] = [
  { id: 'proofread', name: 'Proofread', done: 'Proofread', ask: 'Correct the spelling, grammar and punctuation. Change nothing else.' },
  { id: 'rewrite', name: 'Rewrite', done: 'Rewritten', ask: 'Rewrite it so it reads better. Keep the meaning, the facts and roughly the length.' },
  { id: 'friendly', name: 'Friendly', done: 'Friendly', ask: 'Rewrite it in a warm, friendly tone. Keep every fact.' },
  { id: 'professional', name: 'Professional', done: 'Professional', ask: 'Rewrite it in a clear, professional tone. Keep every fact.' },
  { id: 'concise', name: 'Concise', done: 'Concise', ask: 'Rewrite it with as few words as possible. Keep every fact.' },
  { id: 'summary', name: 'Summary', done: 'Summary', ask: 'Summarise it in one short paragraph.' },
  { id: 'points', name: 'Key Points', done: 'Key Points', ask: 'List its key points, one per line, each starting with "• ".' },
  { id: 'list', name: 'List', done: 'List', ask: 'Turn it into a list, one item per line, each starting with "• ".' },
];

export interface Written {
  text: string;
  /** What wrote it: the browser's model, or the built-in rules. */
  by: 'browser' | 'rules';
}

/* ------------------------------------------------------------------ rules */
const SPELLING: Record<string, string> = Object.fromEntries(
  `teh the|hte the|adn and|recieve receive|recieved received|seperate separate|seperately separately|definately definitely|definatly definitely|occured occurred|occurence occurrence|untill until|wich which|becuase because|becasue because|adress address|accomodate accommodate|acheive achieve|beleive believe|belive believe|calender calendar|collegue colleague|collegues colleagues|commitee committee|dissapoint disappoint|dissapointed disappointed|embarass embarrass|enviroment environment|existance existence|foriegn foreign|freind friend|freinds friends|goverment government|grammer grammar|happend happened|immediatly immediately|independant independent|knowlege knowledge|lenght length|neccessary necessary|necesary necessary|noticable noticeable|occassion occasion|ocasion occasion|peice piece|persistant persistent|posession possession|prefered preferred|priviledge privilege|publically publicly|recomend recommend|reccomend recommend|reccommend recommend|refered referred|relevent relevant|succesful successful|successfull successful|sucess success|suprise surprise|tommorow tomorrow|tommorrow tomorrow|tomorow tomorrow|truely truly|wierd weird|writting writing|alot a lot|thier their|buisness business|bussiness business|comming coming|diffrent different|finaly finally|gratefull grateful|greatful grateful|intrested interested|maintainance maintenance|mispell misspell|responsability responsibility|similiar similar|speach speech|strenght strength|temperture temperature|togather together|tounge tongue|usefull useful|vaccum vacuum|visable visible|wether whether|yesturday yesterday|intership internship|developement development|experiance experience|proffesional professional|profesional professional|sincerly sincerely|oppurtunity opportunity|oportunity opportunity|acknowlege acknowledge|langauge language|probaly probably|basicly basically|begining beginning|completly completely|convinient convenient|decison decision|excercise exercise|familar familiar|fourty forty|gaurantee guarantee|heigth height|hieght height|importent important|libary library|milion million|minuet minute|nieghbour neighbour|orignal original|poeple people|prepair prepare|questionaire questionnaire|realy really|restaraunt restaurant|shedule schedule|sentance sentence|technolgy technology|wonderfull wonderful`
    .split('|')
    .map((p) => [p.slice(0, p.indexOf(' ')), p.slice(p.indexOf(' ') + 1)]),
);
const APOSTROPHES: Record<string, string> = { dont: 'don’t', cant: 'can’t', wont: 'won’t', didnt: 'didn’t', doesnt: 'doesn’t', isnt: 'isn’t', arent: 'aren’t', wasnt: 'wasn’t', werent: 'weren’t', couldnt: 'couldn’t', shouldnt: 'shouldn’t', wouldnt: 'wouldn’t', havent: 'haven’t', hasnt: 'hasn’t', hadnt: 'hadn’t', im: 'I’m', ive: 'I’ve', youre: 'you’re', youve: 'you’ve', theyre: 'they’re', theyve: 'they’ve', weve: 'we’ve', thats: 'that’s', whats: 'what’s', theres: 'there’s', heres: 'here’s' };
const NAMES = /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|april|june|july|august|september|october|november|december|english|hindi|india|indian|american|google|christmas)\b/g;
const caps = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** Gives a replacement the capitals of the word it replaces. */
const like = (was: string, now: string) => (was.length > 1 && was === was.toUpperCase() && /[A-Z]{2}/.test(was) ? now.toUpperCase() : /^[A-Z]/.test(was) ? caps(now) : now);
const ABBREVIATION = /\b(e\.g|i\.e|etc|vs|mr|mrs|ms|dr|prof|st|no|approx|a\.m|p\.m)\.$/i;

export function proofread(text: string): string {
  const straight = text.includes("'") && !text.includes('’');
  let t = text.replace(/[\p{L}][\p{L}'’]*/gu, (w) => {
    const k = w.toLowerCase();
    if (Object.hasOwn(SPELLING, k)) return like(w, SPELLING[k]);
    if (Object.hasOwn(APOSTROPHES, k) && w !== 'IM') return APOSTROPHES[k].startsWith('I') ? APOSTROPHES[k] : like(w, APOSTROPHES[k]);
    return w;
  });
  t = t
    .replace(/(^|[\s("“])i(?=['’](?:m|ve|ll|d)\b|[\s,;:!?)]|$)/gm, '$1I')
    .replace(/\b(should|could|would|must|might) of\b/gi, '$1 have')
    .replace(NAMES, caps)
    // the same word twice, except where that is correct English
    .replace(/\b([\p{L}]+)(\s+)\1\b/giu, (m, w: string) => (/^(had|that|very|so|no|bye|ha|really)$/i.test(w) ? m : w))
    .replace(/\b([Aa]) (?=[aeiou])(?!(?:uni|use|usu|eu|one\b|once\b|ubi|ut[ei]))/g, (_, a: string) => `${a}n `)
    .replace(/\b([Aa])n (?=[bcdfgjklmnpqrstvwyz][a-z]{2})/g, '$1 ')
    .replace(/[ \t\u00a0]{2,}/g, ' ')
    .replace(/[ \u00a0]+([,.;:!?])(?=\s|$)/g, '$1')
    .replace(/([a-z]),(?=[a-zA-Z])/g, '$1, ')
    .replace(/([a-z])([.!?])(?=[A-Z][a-z])/g, '$1$2 ');
  // capitals at the start of sentences, unless this is code
  if (!/&&|\|\||=>|[{}<>=`]|\(\)|(^|\s)--?\w/.test(t)) t = t.replace(/(^|[.!?]["”’)]?\s+|\n\s*(?:[•\-*]\s*)?)(["“(]?)(\p{Ll})([\p{L}'’]*)(?![\p{L}'’]*[.@/_]\S)/gu, (m, before: string, quote: string, a: string, rest: string, at: number) => {
    if (before && !/\n/.test(before) && ABBREVIATION.test(t.slice(0, at + 1))) return m;
    if (!before && !/[.!?]\s*$|\n/.test(t) && (t.includes(',') || t.trim().split(/\s+/).length < 6)) return m; // words picked out of a sentence
    return before + quote + a.toUpperCase() + rest;
  });
  return straight ? t.replace(/’/g, "'") : t;
}

type Swap = [RegExp, string];
const swaps = (list: string): Swap[] =>
  list.split('|').map((p) => {
    const [from, to] = p.split('>');
    return [new RegExp(`(?<![\\p{L}\\p{N}'’])${from.replace(/'/g, "['’]")}(?![\\p{L}\\p{N}])`, 'giu'), to ?? ''];
  });
const apply = (text: string, list: Swap[]) =>
  proofread(
    list
      .reduce((t, [from, to]) => t.replace(from, (m) => (to ? (/^I\b/.test(to) ? to : like(m.length === 1 ? m.toLowerCase() : m, to)) : '')), proofread(text))
      .replace(/[ \t]{2,}/g, ' ')
      .replace(/(^|[.!?]\s+|\n)[ ,]+/g, '$1')
      .replace(/ +([,.;:!?])/g, '$1')
      .trim(),
  );
const CONCISE = swaps(
  `due to the fact that>because|in spite of the fact that>although|at this point in time>now|at the present time>now|in the event that>if|in order to>to|so as to>to|for the purpose of>for|with regard to>about|with regards to>about|in regards to>about|in relation to>about|a large number of>many|the majority of>most|a number of>several|has the ability to>can|have the ability to>can|is able to>can|are able to>can|make a decision>decide|made a decision>decided|take into consideration>consider|come to an agreement>agree|prior to>before|subsequent to>after|in the near future>soon|on a regular basis>regularly|on a daily basis>daily|each and every>every|first and foremost>first|as a matter of fact,>|needless to say,>|it is important to note that>|it should be noted that>|i am writing to inform you that>|i just wanted to>I want to|in my opinion,>|at the end of the day,>|the reason why is that>because|until such time as>until|in close proximity to>near|end result>result|past history>history|completely finished>finished|free gift>gift|very>|really>|basically,?>|actually,?>|literally>|quite>|simply>|kind of>|sort of>`,
);
const PROFESSIONAL = swaps(
  `can't>cannot|won't>will not|don't>do not|doesn't>does not|didn't>did not|isn't>is not|aren't>are not|wasn't>was not|weren't>were not|couldn't>could not|shouldn't>should not|wouldn't>would not|haven't>have not|hasn't>has not|hadn't>had not|i'm>I am|i've>I have|i'll>I will|i'd like>I would like|you're>you are|you've>you have|you'll>you will|we're>we are|we've>we have|we'll>we will|they're>they are|they've>they have|that's>that is|there's>there is|it's>it is|let's>let us|hey there>hello|hey>hello|hi there>hello|hi>hello|thanks a lot>thank you very much|thanks so much>thank you very much|thanks>thank you|thank u>thank you|thx>thank you|yeah>yes|yep>yes|nope>no|gonna>going to|wanna>want to|gotta>have to|kinda>somewhat|asap>as soon as possible|btw>by the way|pls>please|plz>please|u>you|ur>your|guys>everyone|a lot of>many|lots of>many|a bunch of>several|get back to>reply to|figure out>determine|find out>determine|look into>investigate|set up>arrange|talk about>discuss|need to know>need to understand|big>significant|cool>|super>very`,
);
const FRIENDLY = swaps(
  `cannot>can't|can not>can't|will not>won't|do not>don't|does not>doesn't|did not>didn't|is not>isn't|are not>aren't|was not>wasn't|could not>couldn't|should not>shouldn't|would not>wouldn't|have not>haven't|i am>I'm|i have>I've|i will>I'll|you are>you're|you will>you'll|we are>we're|we have>we've|we will>we'll|they are>they're|it is>it's|that is>that's|dear sir or madam>hi there|dear sir/madam>hi there|to whom it may concern>hi there|dear>hi|kind regards>thanks so much|best regards>thanks so much|yours sincerely>warmly|yours faithfully>warmly|regards>thanks|i would like to>I'd love to|please find attached>I've attached|i apologise for>sorry about|i apologize for>sorry about|regarding>about|assistance>help|assist>help|inquire>ask|enquire>ask|commence>start|purchase>buy|obtain>get|require>need|additional>more|however,>but|therefore,>so|thank you for>thanks so much for|thank you>thanks so much`,
);
const sentences = (t: string) => t.match(/[^.!?\n]+[.!?]*/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
const bullets = (list: string[]) => list.map((s) => `• ${caps(s.replace(/^[•\-*]\s*/, '').replace(/^(and|but|so|also|then)\s+/i, '').replace(/[.;,]$/, ''))}`).join('\n');

/** What the rules make of it, or null when only a language model could do it. */
export function byRules(tool: Tool, text: string): string | null {
  if (tool === 'proofread') return proofread(text);
  if (tool === 'concise') return apply(text, CONCISE);
  if (tool === 'professional') return apply(text, PROFESSIONAL).replace(/!+/g, '.').replace(/\s*\p{Extended_Pictographic}️?/gu, '');
  if (tool === 'friendly') return apply(text, FRIENDLY);
  if (tool === 'points') return bullets(sentences(keySentences(text, 4)));
  if (tool === 'list') {
    const s = sentences(text);
    if (s.length > 1) return bullets(s);
    const parts = text.replace(/^[^:]*:\s*/, '').split(/,\s*(?:and\s+)?|;\s*|\s+and\s+/).filter((p) => p.trim());
    return bullets(parts);
  }
  return null;
}

export async function write(tool: Tool, text: string, onText: (t: string) => void, signal?: AbortSignal): Promise<Written | null> {
  if (useAi.getState().model === 'available') {
    try {
      const out = await askModel('You edit text for a writer. Reply with only the edited text, in the language it is written in: no introduction, no quotation marks, no comments.', [], `${TOOLS.find((t) => t.id === tool)!.ask}\n\n${text.slice(0, 8000)}`, onText, signal);
      if (out) return { text: out.replace(/^["“]([\s\S]*)["”]$/, '$1'), by: 'browser' };
    } catch (e) {
      if (signal?.aborted) throw e;
    }
  }
  if (tool === 'summary') {
    const s = await summarize(text);
    return { text: s.text, by: s.by === 'browser' ? 'browser' : 'rules' };
  }
  const t = byRules(tool, text);
  return t === null ? null : { text: t, by: 'rules' };
}

/* ------------------------------------------------------------------ what changed */
export interface Piece {
  text: string;
  kind: 'same' | 'new' | 'gone';
}
/** Word-by-word difference between two texts. */
export function changes(a: string, b: string): Piece[] {
  const cut = (t: string) => t.match(/\s+|[\p{L}\p{N}]+(?:['’][\p{L}]+)*|[^\s\p{L}\p{N}]/gu) ?? [];
  const x = cut(a);
  const y = cut(b);
  if (x.length * y.length > 4e6) return [{ text: b, kind: 'same' }];
  const w = y.length + 1;
  const best = new Uint16Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) best[i * w + j] = x[i] === y[j] ? best[(i + 1) * w + j + 1] + 1 : Math.max(best[(i + 1) * w + j], best[i * w + j + 1]);
  const out: Piece[] = [];
  const put = (text: string, kind: Piece['kind']) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text;
    else out.push({ text, kind });
  };
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      put(x[i], 'same');
      i++;
      j++;
    } else if (i < x.length && (j >= y.length || best[(i + 1) * w + j] >= best[i * w + j + 1])) put(x[i++], 'gone');
    else put(y[j++], 'new');
  }
  return out;
}
/** How many places differ: a removal next to an addition is one change. */
export function countChanges(p: Piece[]): number {
  let n = 0;
  p.forEach((x, i) => {
    if (x.kind !== 'same' && (i === 0 || p[i - 1].kind === 'same')) n++;
  });
  return n;
}
