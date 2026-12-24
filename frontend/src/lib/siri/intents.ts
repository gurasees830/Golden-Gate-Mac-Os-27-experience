import { parseEvent } from '../nlDate';
import { convert, type Conversion } from '../units';
import { looksLikeMath } from '../calc';
import { LANGUAGES } from '../ai';

/** Turning a sentence into something the Mac can do. Pure, so it can be tested on its own. */
export type Toggle = 'dark' | 'wifi' | 'bluetooth' | 'nightshift' | 'dnd' | 'stage' | 'lowpower' | 'motion' | 'fullscreen' | 'magnification' | 'dockhiding';
export type Intent =
  | { do: 'open'; name: string }
  | { do: 'quit'; name: string }
  | { do: 'hide'; name: string }
  | { do: 'settings'; name: string }
  | { do: 'toggle'; what: Toggle; on: boolean | null }
  | { do: 'level'; what: 'volume' | 'brightness'; to?: number; by?: number }
  | { do: 'accent'; color: string }
  | { do: 'wallpaper'; name: string }
  | { do: 'window'; what: 'left' | 'right' | 'fill' | 'center' | 'minimize' | 'close' | 'full' | 'mission' | 'expose' | 'desktop' | 'next-space' | 'prev-space' | 'new-space' }
  | { do: 'timer'; ms: number; label: string }
  | { do: 'timer-status' }
  | { do: 'timer-cancel' }
  | { do: 'alarm'; hour: number; minute: number; label: string }
  | { do: 'remind'; title: string; due: number | null; hasTime: boolean }
  | { do: 'event'; title: string; start: number; end: number; allDay: boolean }
  | { do: 'agenda'; when: 'today' | 'tomorrow' | 'week' | 'next' }
  | { do: 'reminders-list' }
  | { do: 'note'; text: string }
  | { do: 'find'; what: 'files' | 'notes'; query: string }
  | { do: 'math'; expr: string }
  | { do: 'convert'; c: Conversion }
  | { do: 'time'; place: string | null }
  | { do: 'date' }
  | { do: 'until'; title: string; date: number }
  | { do: 'weather'; place: string | null; day: number }
  | { do: 'media'; what: 'play' | 'pause' | 'next' | 'prev' | 'what' }
  | { do: 'system'; what: 'screenshot' | 'lock' | 'sleep' | 'restart' | 'shutdown' | 'trash' | 'battery' | 'storage' | 'about' | 'network' }
  | { do: 'random'; what: 'coin' | 'dice' | 'number'; max: number; min: number }
  | { do: 'translate'; text: string; to: string; lang: string }
  | { do: 'define'; word: string }
  | { do: 'lookup'; topic: string }
  | { do: 'web'; query: string }
  | { do: 'summarize' }
  | { do: 'chat'; what: 'hello' | 'thanks' | 'who' | 'help' | 'joke' | 'bye' };

const NUM: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, ninety: 90, half: 0.5 };
const num = (s: string) => NUM[s] ?? Number(s);
const N = '(\\d+(?:\\.\\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|ninety|half)';

/** "1 hour and 20 minutes" → milliseconds. */
export function parseDuration(t: string): number | null {
  let ms = 0;
  let hit = false;
  if (/half an hour/.test(t)) {
    ms += 1800000;
    hit = true;
    t = t.replace(/half an hour/, '');
  }
  for (const m of t.matchAll(new RegExp(`${N}\\s*(?:-\\s*)?(hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\\b(\\s+and a half)?`, 'g'))) {
    const n = num(m[1]) + (m[3] ? 0.5 : 0);
    ms += n * (m[2][0] === 'h' ? 3600000 : m[2][0] === 'm' ? 60000 : 1000);
    hit = true;
  }
  return hit && ms > 0 ? ms : null;
}

const TOGGLES: [RegExp, Toggle][] = [
  [/dark (?:mode|appearance|theme)/, 'dark'],
  [/wi-?\s?fi/, 'wifi'],
  [/bluetooth/, 'bluetooth'],
  [/night shift/, 'nightshift'],
  [/(?:do not disturb|dnd|focus(?: mode)?)/, 'dnd'],
  [/stage manager/, 'stage'],
  [/low power(?: mode)?/, 'lowpower'],
  [/reduce motion/, 'motion'],
  [/dock magnification/, 'magnification'],
  [/(?:dock hiding|auto-?hide(?: the)? dock)/, 'dockhiding'],
];

export function parseIntent(raw: string, now = new Date()): Intent | null {
  const said = raw.trim().replace(/^(?:hey |ok(?:ay)? )?siri[,!]?\s+/i, '').replace(/^(?:please|can you|could you|would you|will you|i want (?:you )?to|i'd like (?:you )?to)\s+/i, '').replace(/\s+please[.!?]*$/i, '').trim();
  const t = said.toLowerCase().replace(/[’]/g, "'").replace(/[.!?]+$/, '').trim();
  let m: RegExpMatchArray | null;
  if (!t) return null;

  // ---- small talk
  if (/^(hi|hello|hey|hiya|good (?:morning|afternoon|evening)|namaste|sat sri akal|yo)( there)?$/.test(t)) return { do: 'chat', what: 'hello' };
  if (/^(thanks|thank you|thx|cheers|great|perfect|awesome|nice)( so much| a lot)?$/.test(t)) return { do: 'chat', what: 'thanks' };
  if (/^(bye|goodbye|good ?night|see you)$/.test(t)) return { do: 'chat', what: 'bye' };
  if (/^(who are you|what are you|are you (?:real |the real )?siri|what's your name)/.test(t)) return { do: 'chat', what: 'who' };
  if (/^(help|what can (?:you|i) (?:do|ask|say).*|what do you do)$/.test(t)) return { do: 'chat', what: 'help' };
  if (/\bjoke\b/.test(t)) return { do: 'chat', what: 'joke' };
  if (/^(summari[sz]e|tl;?dr|give me (?:a|the) summary|what(?:'s| is) (?:this|it) about)\b/.test(t)) return { do: 'summarize' };

  // ---- translation and definitions (before anything that might grab their words)
  if ((m = t.match(/^(?:translate|how do (?:you|i) say|what(?:'s| is))\s+["“]?(.+?)["”]?\s+(?:in|to|into)\s+([a-z]+)$/)) && LANGUAGES[m[2]]) {
    const at = said.toLowerCase().indexOf(m[1]);
    return { do: 'translate', text: at >= 0 ? said.slice(at, at + m[1].length) : m[1], to: LANGUAGES[m[2]], lang: m[2] };
  }
  if ((m = t.match(/^(?:define|definition of|what(?:'s| is) the (?:meaning|definition) of|what does)\s+["“]?([\p{L}'-]+)["”]?(?:\s+mean)?$/u))) return { do: 'define', word: m[1] };

  // ---- timers and alarms
  if (/^(?:cancel|stop|delete|clear)\b.*\btimers?\b/.test(t)) return { do: 'timer-cancel' };
  if (/\b(?:how (?:much|long)|time) (?:is |time is )?(?:left|remaining)\b|^(?:check|show)(?: my)? timers?$/.test(t)) return { do: 'timer-status' };
  if (/\btimer\b|^count ?down\b/.test(t)) {
    const ms = parseDuration(t);
    if (ms) {
      const l = said.match(/\b(?:called|named|labelled|for (?:the |my )?)(?!\d|a\b|an\b|half|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|ninety)\s*([\p{L}][\p{L}\s'-]{1,30})$/iu);
      return { do: 'timer', ms, label: l ? l[1].trim() : '' };
    }
  }
  if ((m = t.match(/^(?:wake me(?: up)?|(?:set|create|add)(?: an?| my)? alarm)\s*(?:at|for)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|o'clock)?(?:\s+(?:tomorrow|today|tonight|in the (morning|evening)))?(?:\s+(?:called|for|named)\s+(.+))?$/))) {
    let h = Number(m[1]);
    const pm = m[3]?.startsWith('p') || m[4] === 'evening';
    const am = m[3]?.startsWith('a') || m[4] === 'morning';
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    if (h < 24) return { do: 'alarm', hour: h, minute: Number(m[2] ?? 0), label: m[5] ?? '' };
  }

  // ---- reminders, events, notes
  if ((m = said.match(/^(?:remind me|set a reminder|add a reminder|create a reminder|reminder)\s*(?:to|that|about|for)?[:\s]+(.+)$/i))) {
    let body = m[1].replace(/[.!?]+$/, '');
    const rel = body.match(/\bin\s+((?:\d+|an?|one|two|three|four|five|ten|fifteen|twenty|thirty|half an)\s*(?:hours?|hrs?|h|minutes?|mins?|m|hour)(?:\s+and\s+\d+\s*(?:minutes?|mins?))?)\b/i);
    if (rel) {
      const ms = parseDuration(rel[1].toLowerCase());
      if (ms) {
        body = body.replace(rel[0], '').replace(/^\s*to\s+/i, '').replace(/\s{2,}/g, ' ').trim();
        return { do: 'remind', title: cap(body || 'Reminder'), due: now.getTime() + ms, hasTime: true };
      }
    }
    const when = /\b(today|tonight|tomorrow|tmrw|(?:mon|tues|wednes|thurs|fri|satur|sun)day|\d{1,2}(?::\d{2})?\s*(?:am|pm)|at \d|noon|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d)/i.test(body);
    if (!when) return { do: 'remind', title: cap(body), due: null, hasTime: false };
    const e = parseEvent(body, now);
    return { do: 'remind', title: cap(e.title.replace(/^to\s+/i, '')), due: e.start.getTime(), hasTime: !e.allDay };
  }
  if ((m = said.match(/^(?:(?:schedule|book|plan)|(?:add|create|make|put|set up)(?: an?| my)?(?: new)?(?= .*\b(?:event|meeting|appointment|calendar|call|lunch|dinner|breakfast)\b))\s+(.+)$/i))) {
    const body = m[1].replace(/^(?:an?\s+)?(?:new\s+)?(?:calendar\s+)?(?:event|appointment)\s*(?:called|named|for|:)?\s*/i, '').replace(/\s*(?:to|on|in) my calendar\b/i, '').replace(/^an?\s+/i, '').replace(/[.!?]+$/, '');
    const e = parseEvent(body || 'New Event', now);
    return { do: 'event', title: e.title, start: e.start.getTime(), end: e.end.getTime(), allDay: e.allDay };
  }
  if (/\b(?:calendar|schedule|agenda|events?|meetings?|appointments?)\b/.test(t) && /^(?:what|do i|show|any|when|check|am i|open my schedule)/.test(t))
    return { do: 'agenda', when: /tomorrow/.test(t) ? 'tomorrow' : /week/.test(t) ? 'week' : /next/.test(t) ? 'next' : 'today' };
  if (/^(?:what(?:'s| is| are)|show|read|list)(?: me)?(?: on)?(?: my| all)? (?:reminders|to-?dos?|tasks)/.test(t)) return { do: 'reminders-list' };
  if ((m = said.match(/^(?:(?:make|create|take|add|write|start)(?: a| me a)?(?: new)? note|note(?: down)?|jot down|write down)(?:\s+(?:that says|saying|that|about|to|called|:))?[:,]?\s*(.*)$/i))) return { do: 'note', text: m[1].trim() };

  // ---- searching
  if ((m = t.match(/^(?:find|search(?: for)?|show(?: me)?|look for|where (?:is|are))\s+(?:my |the |all )?notes?\s+(?:about|on|for|with|called|named)?\s*(.+)$/))) return { do: 'find', what: 'notes', query: m[1] };
  if ((m = t.match(/^(?:find|search for|look for|where (?:is|are)|show me)\s+(?:my |the |all |a )?(?:files?|documents?|pdfs?|pictures?|photos?)\s*(?:about|on|for|with|called|named)?\s*(.+)$/)) || (m = t.match(/^where(?:'s| is) (?:my |the )(.+)$/))) return { do: 'find', what: 'files', query: m[1] };
  if ((m = said.match(/^(?:search(?: the)? (?:web|internet|google)(?: for)?|google|look up online)\s+(.+)$/i))) return { do: 'web', query: m[1] };

  // ---- switches and levels
  const on = /\b(?:turn|switch) on\b|\b(?:enable|activate|start)\b|\bon$/.test(t);
  const off = /\b(?:turn|switch) off\b|\b(?:disable|deactivate|stop)\b|\boff$/.test(t);
  if (/^(?:use |switch to |go |make it |change to |turn on |enable )?light (?:mode|appearance|theme)$/.test(t) || t === 'light mode') return { do: 'toggle', what: 'dark', on: false };
  for (const [re, what] of TOGGLES) if (re.test(t) && (on || off || /^(?:toggle|use|switch to|go|make it|change to)\b/.test(t) || new RegExp(`^${re.source}$`).test(t))) return { do: 'toggle', what, on: off ? false : on ? true : /^toggle/.test(t) ? null : true };
  if (/^(?:mute|silence)\b/.test(t)) return { do: 'level', what: 'volume', to: 0 };
  if (/^unmute\b/.test(t)) return { do: 'level', what: 'volume', to: 0.5 };
  if ((m = t.match(/\b(volume|sound|brightness|screen|display)\b/)) && !/settings/.test(t)) {
    const what = /volume|sound/.test(m[1]) ? 'volume' : 'brightness';
    const pct = t.match(/(\d{1,3})\s*(?:%|percent)?$/);
    if (pct && /\b(?:set|to|at|change|make|turn)\b/.test(t)) return { do: 'level', what, to: Math.min(100, Number(pct[1])) / 100 };
    if (/\b(?:max|maximum|full|all the way up)\b/.test(t)) return { do: 'level', what, to: 1 };
    if (/\b(?:up|increase|raise|louder|brighter|higher)\b/.test(t)) return { do: 'level', what, by: 0.15 };
    if (/\b(?:down|decrease|lower|quieter|dimmer|reduce)\b/.test(t)) return { do: 'level', what, by: -0.15 };
  }
  if (/^(?:make it )?louder$/.test(t)) return { do: 'level', what: 'volume', by: 0.15 };
  if (/^(?:make it )?quieter$/.test(t)) return { do: 'level', what: 'volume', by: -0.15 };
  if ((m = t.match(/accent (?:colou?r )?(?:to )?(blue|purple|pink|red|orange|yellow|green|graphite|multicolor)/))) return { do: 'accent', color: m[1] };
  if ((m = t.match(/^(?:change|set|switch)(?: the| my)? (?:wallpaper|background)(?: to| picture to)?\s*(.*)$/))) return { do: 'wallpaper', name: m[1] };

  // ---- windows
  const W: [RegExp, Extract<Intent, { do: 'window' }>['what']][] = [
    [/^(?:show |open )?mission control$|^show (?:me )?all(?: my)?(?: open)? windows$/, 'mission'],
    [/^(?:app )?expos[eé]$/, 'expose'],
    [/^(?:show|reveal)(?: me)?(?: the| my)? desktop$/, 'desktop'],
    [/^(?:go to |switch to |move to )?(?:the )?next (?:desktop|space)$/, 'next-space'],
    [/^(?:go to |switch to |move to )?(?:the )?previous (?:desktop|space)$/, 'prev-space'],
    [/^(?:add|create|make|open)(?: a)? new (?:desktop|space)$/, 'new-space'],
    [/^(?:move|snap|tile|put)(?: this| the)?(?: window)?(?: to)?(?: the)? left(?: half| side)?$/, 'left'],
    [/^(?:move|snap|tile|put)(?: this| the)?(?: window)?(?: to)?(?: the)? right(?: half| side)?$/, 'right'],
    [/^(?:maximi[sz]e|fill the screen)(?: with)?(?: this| the)?(?: window)?$/, 'fill'],
    [/^center(?: this| the)?(?: window)?$/, 'center'],
    [/^minimi[sz]e(?: this| the)?(?: window)?$/, 'minimize'],
    [/^close(?: this| the)? window$/, 'close'],
    [/^(?:enter |go |make (?:this|it) )?full ?screen$/, 'full'],
  ];
  for (const [re, what] of W) if (re.test(t)) return { do: 'window', what };

  // ---- system
  if (/^(?:take|grab|capture)(?: a)? (?:screenshot|screen ?shot|screen)$|^screenshot$/.test(t)) return { do: 'system', what: 'screenshot' };
  if (/^lock(?: the| my)?(?: screen| mac| computer)?$/.test(t)) return { do: 'system', what: 'lock' };
  if (/^(?:go to )?sleep(?: now)?$|^put (?:the|my) (?:mac|computer) to sleep$/.test(t)) return { do: 'system', what: 'sleep' };
  if (/^(?:restart|reboot)(?: the| my)?(?: mac| computer)?$/.test(t)) return { do: 'system', what: 'restart' };
  if (/^(?:shut ?down|power off|turn off)(?: the| my)?(?: mac| computer)?$/.test(t)) return { do: 'system', what: 'shutdown' };
  if (/^empty(?: the| my)? trash$/.test(t)) return { do: 'system', what: 'trash' };
  if (/\bbattery\b/.test(t) && !/settings/.test(t)) return { do: 'system', what: 'battery' };
  if (/\b(?:storage|disk space|free space)\b/.test(t) && !/settings/.test(t)) return { do: 'system', what: 'storage' };
  if (/^(?:am i online|(?:check|what(?:'s| is)) my (?:internet|network|connection|wi-?fi).*|how fast is my (?:internet|wi-?fi))$/.test(t)) return { do: 'system', what: 'network' };
  if (/^(?:about this mac|what (?:mac|computer) (?:is this|do i have)|what version.*)$/.test(t)) return { do: 'system', what: 'about' };

  // ---- music
  if (/^(?:play|resume|start)(?: some| the| my)?(?: music| song| songs| playback)?$/.test(t)) return { do: 'media', what: 'play' };
  if (/^(?:pause|stop)(?: the)?(?: music| song| playback)?$/.test(t)) return { do: 'media', what: 'pause' };
  if (/^(?:next|skip)(?: this| the)?(?: song| track)?$/.test(t)) return { do: 'media', what: 'next' };
  if (/^(?:previous|last|go back a)(?: song| track)$/.test(t)) return { do: 'media', what: 'prev' };
  if (/^what(?:'s| is) (?:playing|this song)/.test(t)) return { do: 'media', what: 'what' };

  // ---- numbers
  if (/^(?:flip|toss) a coin$|^heads or tails$/.test(t)) return { do: 'random', what: 'coin', min: 0, max: 1 };
  if (/^roll (?:a |the )?(?:dice|die)$/.test(t)) return { do: 'random', what: 'dice', min: 1, max: 6 };
  if ((m = t.match(/random number(?: (?:between|from) (\d+) (?:and|to) (\d+))?/))) return { do: 'random', what: 'number', min: Number(m[1] ?? 1), max: Number(m[2] ?? 100) };
  const c = convert(t);
  if (c) return { do: 'convert', c };
  const pct = t.match(/^(?:what(?:'s| is)\s+)?([\d.]+)\s*(?:%|percent) (?:of|off) ([\d.,]+)$/);
  if (pct) return { do: 'math', expr: / off /.test(t) ? `${pct[2].replace(/,/g, '')}*(1-${pct[1]}/100)` : `${pct[1]}/100*${pct[2].replace(/,/g, '')}` };
  const expr = t.replace(/^(?:what(?:'s| is)|calculate|compute|how much is|solve)\s+/, '').replace(/\bplus\b/g, '+').replace(/\bminus\b/g, '-').replace(/\b(?:times|multiplied by|x)\b/g, '*').replace(/\bdivided by\b/g, '/').replace(/\bsquared\b/g, '^2').replace(/\bcubed\b/g, '^3').replace(/\b(?:the )?square root of\s+([\d.]+)/g, 'sqrt($1)').replace(/=$/, '');
  if (/\d/.test(expr) && looksLikeMath(expr)) return { do: 'math', expr };

  // ---- time and weather
  if ((m = t.match(/^(?:what(?:'s| is)(?: the)?(?: current)? time|what time is it|time|current time)(?: now| right now)?(?: (?:in|at) (.+?))?(?: now| right now)?$/))) return { do: 'time', place: m[1] ?? null };
  if (/^(?:what(?:'s| is)(?: the| today's)? date(?: today)?|what day is (?:it|today)|today's date|date)(?: today)?$/.test(t)) return { do: 'date' };
  if ((m = said.match(/^how (?:many days|long)(?: is it| are there)? (?:until|till|to) (.+?)\??$/i))) {
    const known: Record<string, [number, number]> = { christmas: [11, 25], 'new year': [0, 1], "new year's": [0, 1], "new year's day": [0, 1], halloween: [9, 31], "valentine's day": [1, 14], 'independence day': [7, 15], 'republic day': [0, 26] };
    const k = known[m[1].toLowerCase().replace(/^the /, '')];
    let d: Date;
    if (k) {
      d = new Date(now.getFullYear(), k[0], k[1]);
      if (d < new Date(now.getFullYear(), now.getMonth(), now.getDate())) d.setFullYear(d.getFullYear() + 1);
    } else d = parseEvent(m[1], now).start;
    return { do: 'until', title: m[1].replace(/\?$/, ''), date: d.getTime() };
  }
  if (/\b(?:weather|forecast|temperature|rain(?:ing)?|umbrella|snow(?:ing)?|hot|cold|sunny)\b/.test(t) && !/^(?:who|define|open)/.test(t)) {
    const p = t.match(/\b(?:in|at|for)\s+(?!the\b|today|tomorrow|now)([\p{L}\s'-]+?)(?:\s+(?:today|tomorrow|tonight|now|right now|this week))?$/u);
    const wd = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].findIndex((d) => t.includes(d));
    const day = /tomorrow/.test(t) ? 1 : wd >= 0 ? (wd - now.getDay() + 7) % 7 : 0;
    const place = p ? p[1].replace(/\b(?:on )?(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/, '').trim() : '';
    return { do: 'weather', place: place || null, day };
  }

  // ---- apps
  if ((m = t.match(/^(?:open|go to|show)(?: the)? (.+?) settings$/))) return { do: 'settings', name: m[1] };
  if ((m = t.match(/^(?:open|launch|start|run|go to|bring up|switch to)(?: the| my| up)? (.+?)(?: app)?$/))) return { do: 'open', name: m[1] };
  if ((m = t.match(/^(?:quit|exit|close|kill|force quit)(?: the)? (.+?)(?: app)?$/))) return { do: 'quit', name: m[1] };
  if ((m = t.match(/^hide(?: the)? (.+?)(?: app)?$/))) return { do: 'hide', name: m[1] };

  // ---- general knowledge
  if ((m = said.match(/^(?:who|what|where|when)(?:'s| is| are| was| were) (?:an? |the )?(.+?)\??$/i)) || (m = said.match(/^(?:tell me (?:about|something about)|explain|wiki(?:pedia)?)\s+(?:an? |the )?(.+?)[.?]?$/i))) return { do: 'lookup', topic: m[1] };
  return null;
}

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

/** Does this look like something to ask Siri rather than something to search for? */
export function isQuestion(q: string): boolean {
  const t = q.trim().toLowerCase();
  if (t.length < 3) return false;
  if (/\?$/.test(t)) return true;
  if (/^(?:hey |ok(?:ay)? )?siri\b/.test(t)) return true;
  if (/^(?:how|what|who|why|when|where|which|can|could|should|is|are|do|does|did|will|would|tell|explain|write|draft|give me|help me|remind|set|schedule|wake|translate|define|summari[sz]e|turn|mute|unmute|play|pause|flip|roll|create|make|add|take|compare|suggest|recommend)\b/.test(t) && /\s/.test(t)) return true;
  return t.split(/\s+/).length >= 5;
}
