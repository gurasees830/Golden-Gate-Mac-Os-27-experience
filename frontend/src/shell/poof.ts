/** The puff of smoke when something is pulled off the Dock. */
export function poof(x: number, y: number) {
  const host = document.getElementById('overlay-root');
  if (!host) return;
  const el = document.createElement('div');
  el.style.cssText = `position:absolute;left:${x}px;top:${y}px;pointer-events:none;z-index:9700`;
  host.append(el);
  const puffs = [
    [0, 0, 34], [-17, -8, 24], [16, -11, 26], [-10, 13, 22], [14, 12, 24], [0, -19, 20], [-24, 6, 16], [25, 2, 16],
  ];
  puffs.forEach(([px, py, s], i) => {
    const p = document.createElement('div');
    p.style.cssText = `position:absolute;left:${px - s / 2}px;top:${py - s / 2}px;width:${s}px;height:${s}px;border-radius:50%;background:radial-gradient(circle at 38% 32%,#fff,rgba(236,238,244,.92) 45%,rgba(206,210,220,.55) 72%,transparent)`;
    el.append(p);
    p.animate(
      [
        { transform: 'scale(.3)', opacity: 0.2 },
        { transform: `translate(${px * 0.35}px,${py * 0.35}px) scale(1.15)`, opacity: 0.95, offset: 0.28 },
        { transform: `translate(${px * 1.1}px,${py * 1.1 - 6}px) scale(1.5)`, opacity: 0.5, offset: 0.62 },
        { transform: `translate(${px * 1.7}px,${py * 1.7 - 12}px) scale(.7)`, opacity: 0 },
      ],
      { duration: 420 + i * 12, easing: 'ease-out', fill: 'both' },
    );
  });
  setTimeout(() => el.remove(), 620);
}
