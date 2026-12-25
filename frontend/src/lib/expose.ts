/**
 * Mission Control's arrangement: every window visible at one common scale, none overlapping, and
 * each staying close to where it was so the eye can follow it.
 */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface ExposeItem extends Rect {
  id: string;
}
export interface ExposeSlot extends Rect {
  id: string;
  scale: number;
}

export function exposeLayout(items: ExposeItem[], area: Rect, gap = 34, maxScale = 0.86): ExposeSlot[] {
  if (!items.length) return [];
  const byY = [...items].sort((a, b) => a.y + a.h / 2 - (b.y + b.h / 2) || a.x - b.x);
  let best: { scale: number; rows: ExposeItem[][]; score: number } | null = null;

  for (let n = 1; n <= Math.min(items.length, 6); n++) {
    // split the windows, top to bottom, into rows of roughly equal width
    const total = byY.reduce((s, i) => s + i.w, 0);
    const rows: ExposeItem[][] = [];
    let row: ExposeItem[] = [];
    let acc = 0;
    byY.forEach((it, i) => {
      const left = byY.length - i;
      if (row.length && rows.length < n - 1 && (acc + it.w / 2 > (total * (rows.length + 1)) / n || left <= n - 1 - rows.length)) {
        rows.push(row);
        row = [];
      }
      row.push(it);
      acc += it.w;
    });
    rows.push(row);
    if (rows.length !== n) continue;
    const usableH = area.h - gap * (n - 1);
    const sumH = rows.reduce((s, r) => s + Math.max(...r.map((i) => i.h)), 0);
    let scale = Math.min(maxScale, usableH / sumH);
    for (const r of rows) scale = Math.min(scale, (area.w - gap * (r.length - 1)) / r.reduce((s, i) => s + i.w, 0));
    if (scale <= 0) continue;
    // prefer the biggest windows, then the fewest vertical moves
    const score = scale - n * 0.004;
    if (!best || score > best.score) best = { scale, rows, score };
  }
  if (!best) return [];

  const { scale, rows } = best;
  const heights = rows.map((r) => Math.max(...r.map((i) => i.h)) * scale);
  const blockH = heights.reduce((a, b) => a + b, 0) + gap * (rows.length - 1);
  let y = area.y + (area.h - blockH) / 2;
  const out: ExposeSlot[] = [];
  rows.forEach((r, ri) => {
    const sorted = [...r].sort((a, b) => a.x + a.w / 2 - (b.x + b.w / 2));
    const rowW = sorted.reduce((s, i) => s + i.w * scale, 0) + gap * (sorted.length - 1);
    // spread the row a little when there is room, instead of bunching everything in the middle
    const slack = Math.min(gap * 1.6, sorted.length > 1 ? (area.w - rowW) / (sorted.length + 1) : 0);
    const spread = rowW + slack * (sorted.length - 1);
    let x = area.x + (area.w - spread) / 2;
    for (const it of sorted) {
      const w = it.w * scale;
      const h = it.h * scale;
      out.push({ id: it.id, x, y: y + (heights[ri] - h) / 2, w, h, scale });
      x += w + gap + slack;
    }
    y += heights[ri] + gap;
  });
  return out;
}
