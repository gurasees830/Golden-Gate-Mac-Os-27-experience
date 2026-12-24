import { describe, expect, it } from 'vitest';
import { detect } from '../lib/detect';
import { exposeLayout } from '../lib/expose';
import { Spring, rubberBand, springs, springToCss } from '../lib/spring';
import { settle, widgetBox, GAP } from '../stores/widgets';

describe('Visual Intelligence: finding things in text', () => {
  const kinds = (t: string) => detect(t).map((f) => `${f.kind}:${f.value}`);
  it('finds emails, phone numbers, links and dates', () => {
    const r = kinds('Dinner with Asha tomorrow at 7pm\nCall +91 98765 43210 or asha@example.com\nSee www.example.com/menu.');
    expect(r).toContain('email:asha@example.com');
    expect(r).toContain('phone:+91 98765 43210');
    expect(r).toContain('url:www.example.com/menu');
    expect(r).toContain('date:tomorrow at 7pm');
  });
  it('works out a sum inside a sentence', () => {
    expect(detect('Budget 1200 * 3 + 450')).toContainEqual({ kind: 'math', value: '1200 * 3 + 450', result: '4,050' });
  });
  it('does not mistake dates or phone numbers for sums', () => {
    expect(detect('Due 25/12/2026').some((f) => f.kind === 'math')).toBe(false);
    expect(detect('Call 555-010-9999').some((f) => f.kind === 'math')).toBe(false);
  });
});

describe('Mission Control layout', () => {
  const area = { x: 0, y: 160, w: 1440, h: 640 };
  const win = (id: string, x: number, y: number, w: number, h: number) => ({ id, x, y, w, h });
  it('keeps every window inside the area without overlaps', () => {
    const items = [win('a', 100, 80, 900, 600), win('b', 300, 120, 700, 500), win('c', 600, 60, 420, 640), win('d', 20, 300, 1200, 500), win('e', 500, 400, 300, 200)];
    const out = exposeLayout(items, area, 28, 1);
    expect(out.map((o) => o.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
    for (const b of out) {
      expect(b.x).toBeGreaterThanOrEqual(area.x - 0.5);
      expect(b.y).toBeGreaterThanOrEqual(area.y - 0.5);
      expect(b.x + b.w).toBeLessThanOrEqual(area.x + area.w + 0.5);
      expect(b.y + b.h).toBeLessThanOrEqual(area.y + area.h + 0.5);
    }
    out.forEach((a, i) => out.slice(i + 1).forEach((b) => expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(false)));
  });
});

describe('springs', () => {
  it('land exactly on the target at any frame rate', () => {
    for (const fps of [30, 60, 144]) {
      const s = new Spring(0, springs.window).to(100);
      for (let i = 0; i < fps * 3 && s.step(1 / fps); i++);
      expect(s.value).toBe(100);
    }
  });
  it('keep their speed when they are sent somewhere else', () => {
    const s = new Spring(0, springs.window).to(100);
    for (let i = 0; i < 5; i++) s.step(1 / 60);
    const v = s.velocity;
    s.to(-50);
    expect(s.velocity).toBe(v);
  });
  it('become valid CSS easings', () => expect(springToCss(springs.bouncy).easing).toMatch(/^linear\(0,.*,1\)$/));
  it('resist more the further you pull', () => {
    expect(rubberBand(100, 600)).toBeLessThan(100);
    expect(rubberBand(400, 600) - rubberBand(300, 600)).toBeLessThan(rubberBand(200, 600) - rubberBand(100, 600));
  });
});

describe('desktop widgets', () => {
  const area = { w: 1440, h: 900 };
  it('line up with a neighbour dropped nearby', () => {
    const calendar = { x: 20, y: 46, ...widgetBox('s') };
    expect(settle('s', { x: 205, y: 60 }, [calendar], area)).toEqual({ x: 20 + calendar.w + GAP, y: 46 });
  });
  it('move aside when the spot is taken', () => {
    const calendar = { x: 20, y: 46, ...widgetBox('s') };
    const p = settle('s', { x: 30, y: 50 }, [calendar], area);
    expect(p.x >= calendar.x + calendar.w || p.y >= calendar.y + calendar.h).toBe(true);
  });
  it('never leave the screen', () => {
    const p = settle('l', { x: 5000, y: 5000 }, [], area);
    expect(p.x + widgetBox('l').w).toBeLessThanOrEqual(area.w);
    expect(p.y + widgetBox('l').h).toBeLessThanOrEqual(area.h);
  });
});
