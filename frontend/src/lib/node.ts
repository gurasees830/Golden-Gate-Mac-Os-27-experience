import { nodes, resolve, type ShellIO, type ShellState } from './shell';
import { readText } from '../stores/fs';

/**
 * `node` for Terminal: runs JavaScript in a sandboxed frame with no access to this page, and
 * finishes when the script and everything it scheduled has finished.
 */
const BRIDGE = `(() => {
  const send = (kind, text) => parent.postMessage({ ggNode: KEY, kind, text }, '*');
  const show = (v, depth = 0) => {
    if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
    if (v instanceof Error) return v.stack || String(v);
    if (typeof v === 'function') return '[Function: ' + (v.name || 'anonymous') + ']';
    if (typeof v === 'bigint') return v + 'n';
    if (v === null || typeof v !== 'object') return String(v);
    if (depth > 2) return Array.isArray(v) ? '[Array]' : '[Object]';
    if (Array.isArray(v)) return '[ ' + v.slice(0, 100).map((x) => show(x, depth + 1)).join(', ') + (v.length > 100 ? ', … ' + (v.length - 100) + ' more' : '') + ' ]';
    if (v instanceof Map) return 'Map(' + v.size + ') { ' + [...v].map(([k, x]) => show(k, depth + 1) + ' => ' + show(x, depth + 1)).join(', ') + ' }';
    if (v instanceof Set) return 'Set(' + v.size + ') { ' + [...v].map((x) => show(x, depth + 1)).join(', ') + ' }';
    if (v instanceof Date) return v.toISOString();
    const e = Object.entries(v);
    const name = v.constructor && v.constructor !== Object ? v.constructor.name + ' ' : '';
    return e.length ? name + '{ ' + e.map(([k, x]) => (/^[\\w$]+$/.test(k) ? k : JSON.stringify(k)) + ': ' + show(x, depth + 1)).join(', ') + ' }' : name + '{}';
  };
  let open = 1;
  const done = () => { if (--open === 0) setTimeout0(() => open === 0 && send('exit', '0'), 0); };
  const setTimeout0 = setTimeout.bind(window), clear0 = clearTimeout.bind(window), si = setInterval.bind(window), ci = clearInterval.bind(window);
  const live = new Set();
  window.setTimeout = (f, ms, ...a) => { open++; const id = setTimeout0(() => { live.delete(id); try { f(...a); } finally { done(); } }, ms); live.add(id); return id; };
  window.clearTimeout = (id) => { if (live.delete(id)) { clear0(id); done(); } };
  window.setInterval = (f, ms, ...a) => { open++; const id = si(() => f(...a), ms); live.add(id); return id; };
  window.clearInterval = (id) => { if (live.delete(id)) { ci(id); done(); } };
  const fetch0 = window.fetch.bind(window);
  window.fetch = (...a) => { open++; return fetch0(...a).finally(() => setTimeout0(done, 0)); };
  for (const k of ['log', 'info', 'debug']) console[k] = (...a) => send('out', a.map((x) => show(x)).join(' ') + '\\n');
  for (const k of ['warn', 'error', 'trace']) console[k] = (...a) => send('err', a.map((x) => show(x)).join(' ') + '\\n');
  console.table = (rows) => { const r = Array.isArray(rows) ? rows : Object.values(rows); const cols = [...new Set(r.flatMap((x) => Object.keys(Object(x))))]; const cells = [cols, ...r.map((x) => cols.map((c) => show(Object(x)[c], 1)))]; const w = cols.map((_, i) => Math.max(...cells.map((c) => String(c[i]).length))); console.log(cells.map((c) => c.map((x, i) => String(x).padEnd(w[i])).join('  ')).join('\\n')); };
  window.process = { argv: ARGV, env: {}, platform: 'browser', version: 'v22 (browser)', exit: (c = 0) => { send('exit', String(c)); throw EXIT; }, stdout: { write: (t) => (send('out', String(t)), true) }, hrtime: { bigint: () => BigInt(Math.round(performance.now() * 1e6)) }, nextTick: (f, ...a) => queueMicrotask(() => f(...a)) };
  window.require = (name) => { throw new Error("Cannot find module '" + name + "'. Node's own modules don't exist in the browser."); };
  const EXIT = {};
  addEventListener('error', (e) => { e.preventDefault(); if (e.error !== EXIT) { send('err', (e.error && e.error.stack || e.message) + '\\n'); send('exit', '1'); } });
  addEventListener('unhandledrejection', (e) => { e.preventDefault(); if (e.reason !== EXIT) { send('err', 'Uncaught ' + (e.reason && e.reason.stack || e.reason) + '\\n'); send('exit', '1'); } });
  window.__done = done;
  window.__show = (v) => send('out', show(v, 1) + '\\n');
})();`;

const red = (s: string) => `\x1b[31m${s}\x1b[0m`;

export async function nodeCommand(argv: string[], st: ShellState, io: ShellIO, stdin: string | null): Promise<string> {
  if (argv[0] === '--version' || argv[0] === '-v') return 'JavaScript in your browser (not Node.js itself)';
  let code: string;
  let print = false;
  if (argv[0] === '-e' || argv[0] === '-p') {
    code = argv[1] ?? '';
    print = argv[0] === '-p';
  } else if (argv[0]) {
    const id = resolve(st, argv[0]);
    if (!id || nodes()[id].kind === 'folder') return red(`node: cannot find module '${argv[0]}'`);
    code = await readText(id);
  } else if (stdin !== null) code = stdin;
  else return 'usage: node file.js   or   node -e "code"';

  const tty = stdin === null ? io.tty : undefined;
  const captured: string[] = [];
  const key = Math.random().toString(36).slice(2);
  const frame = document.createElement('iframe');
  frame.setAttribute('sandbox', 'allow-scripts');
  frame.style.display = 'none';
  const safe = (s: string) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
  const body = print ? `window.__show(await (async () => (${code}))());` : code;
  // an uncaught error never reaches the last line; the bridge ends the run in that case
  frame.srcdoc = `<!doctype html><script>const KEY=${JSON.stringify(key)},ARGV=${safe(JSON.stringify(['node', ...argv]))};${BRIDGE}</script><script type="module">${safe(body)}\n;window.__done();</script>`;
  await new Promise<void>((ok) => {
    const finish = () => {
      window.removeEventListener('message', hear);
      io.tty?.onInterrupt(null);
      frame.remove();
      ok();
    };
    const hear = (e: MessageEvent) => {
      const d = e.data as { ggNode?: string; kind?: string; text?: string };
      if (d?.ggNode !== key || e.source !== frame.contentWindow) return;
      if (d.kind === 'exit') return finish();
      const t = d.kind === 'err' ? red(d.text ?? '') : (d.text ?? '');
      if (tty) tty.write(t);
      else captured.push(t);
    };
    window.addEventListener('message', hear);
    io.tty?.onInterrupt(() => {
      io.tty?.write('\n');
      finish();
    });
    document.body.append(frame);
  });
  return captured.join('').replace(/\n$/, '');
}
