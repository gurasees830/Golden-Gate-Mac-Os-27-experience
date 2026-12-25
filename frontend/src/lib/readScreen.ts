/**
 * Reads the text inside part of the screen. Golden Gate draws its own windows, so there is no need
 * to recognise letters in a picture: the words are taken from the page itself, in reading order.
 */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Word {
  text: string;
  x: number;
  y: number;
  h: number;
  right: number;
}

const meets = (r: DOMRect, b: Box) => r.width > 0 && r.right > b.left && r.left < b.right && r.bottom > b.top && r.top < b.bottom;
/** A word counts when its middle is inside, so clipped neighbours stay out. */
const holds = (r: DOMRect, b: Box) => {
  const cx = (r.left + r.right) / 2;
  const cy = (r.top + r.bottom) / 2;
  return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
};

export function readScreen(root: HTMLElement, box: Box): { text: string; blocked: boolean; pictures: HTMLImageElement[] } {
  const words: Word[] = [];
  /** Only what is really in front counts: the topmost element at the word must be its own. */
  const visible = (el: Element, r: DOMRect) => {
    const at = document.elementFromPoint(Math.max(0, (r.left + r.right) / 2), Math.max(0, (r.top + r.bottom) / 2));
    return !!at && (at === el || el.contains(at) || at.contains(el));
  };
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, {
    acceptNode: (n) => {
      if (n instanceof Element) {
        if (n.hasAttribute('data-vision') || n instanceof SVGElement || n instanceof HTMLScriptElement || n instanceof HTMLStyleElement) return NodeFilter.FILTER_REJECT;
        const r = n.getBoundingClientRect();
        // zero-sized boxes can still have visible children
        if (r.width && r.height && !meets(r, box) && getComputedStyle(n).overflow !== 'visible') return NodeFilter.FILTER_REJECT;
        return n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
      return n.nodeValue?.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
    },
  });
  const range = document.createRange();
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n instanceof HTMLInputElement || n instanceof HTMLTextAreaElement) {
      const r = n.getBoundingClientRect();
      if (n.type !== 'password' && n.value && holds(r, box) && visible(n, r)) words.push({ text: n.value, x: r.left, y: r.top, h: Math.min(r.height, 24), right: r.right });
      continue;
    }
    const host = n.parentElement!;
    range.selectNodeContents(n);
    if (!meets(range.getBoundingClientRect(), box)) continue;
    const text = n.nodeValue!;
    for (const m of text.matchAll(/\S+/g)) {
      range.setStart(n, m.index);
      range.setEnd(n, m.index + m[0].length);
      const r = range.getBoundingClientRect();
      if (holds(r, box) && visible(host, r)) words.push({ text: m[0], x: r.left, y: r.top, h: r.height, right: r.right });
    }
  }
  // words on the same line share (nearly) the same middle
  const lines: Word[][] = [];
  for (const w of words) {
    const mid = w.y + w.h / 2;
    const line = lines.find((l) => Math.abs(l[0].y + l[0].h / 2 - mid) < Math.min(w.h, l[0].h) * 0.45);
    if (line) line.push(w);
    else lines.push([w]);
  }
  lines.sort((a, b) => a[0].y - b[0].y);
  let prev: Word | null = null;
  const text = lines
    .map((l) => {
      l.sort((a, b) => a.x - b.x);
      const s = l.map((w, i) => (i && w.x - l[i - 1].right > w.h * 2.4 ? `   ${w.text}` : i ? ` ${w.text}` : w.text)).join('');
      const gap = prev && l[0].y - (prev.y + prev.h) > prev.h * 1.1 ? '\n' : '';
      prev = l[0];
      return gap + s;
    })
    .join('\n');
  const frames = [...root.querySelectorAll('iframe')].some((f) => f.offsetParent && meets(f.getBoundingClientRect(), box) && visible(f, clip(f.getBoundingClientRect(), box)));
  const pictures = [...root.querySelectorAll('img')].filter((i) => i.offsetParent && i.naturalWidth > 24 && meets(i.getBoundingClientRect(), box) && visible(i, clip(i.getBoundingClientRect(), box)));
  return { text: text.trim(), blocked: frames, pictures };
}

function clip(r: DOMRect, b: Box) {
  const l = Math.max(r.left, b.left);
  const t = Math.max(r.top, b.top);
  return new DOMRect(l, t, Math.max(0, Math.min(r.right, b.right) - l), Math.max(0, Math.min(r.bottom, b.bottom) - t));
}
