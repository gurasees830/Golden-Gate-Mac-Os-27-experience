/// <reference lib="webworker" />
import type { PyodideInterface } from 'pyodide';

/**
 * Runs CPython (compiled to WebAssembly by the Pyodide project) away from the page, so a long
 * calculation never freezes the desktop. It has its own in-memory disk; the page copies the working
 * folder in before a run and copies changed files back out afterwards.
 */
const VERSION = '314.0.8';
const SOURCES = [`https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`, `https://cdn.jsdelivr.net/npm/pyodide@${VERSION}/`];

export type ToWorker =
  | { id: number; do: 'run'; code: string; filename: string; argv: string[]; cwd: string }
  | { id: number; do: 'push'; line: string; cwd: string }
  | { id: number; do: 'complete'; text: string }
  | { id: number; do: 'pip'; names: string[] }
  | { id: number; do: 'files'; cwd: string; files: { path: string; data: Uint8Array }[]; folders: string[] }
  | { id: number; do: 'changes'; cwd: string }
  | { id: number; do: 'input'; text: string | null };
export type FromWorker =
  | { kind: 'out'; text: string }
  | { kind: 'err'; text: string }
  | { kind: 'status'; text: string | null }
  | { kind: 'image'; png: Uint8Array }
  | { kind: 'ask' }
  | { kind: 'reply'; id: number; value?: unknown; error?: string };

const post = (m: FromWorker, transfer: Transferable[] = []) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m, transfer);

const SETUP = `
import builtins, sys, os, traceback, importlib, io
import js
from pyodide.ffi import run_sync, can_run_sync
from pyodide.code import eval_code_async
from pyodide.console import PyodideConsole

os.environ['MPLBACKEND'] = 'AGG'
os.environ.setdefault('TERM', 'xterm-256color')

def _gg_input(prompt=''):
    sys.stdout.write(str(prompt))
    sys.stdout.flush()
    if not can_run_sync():
        raise RuntimeError('input() needs a newer browser (Chrome or Edge 137, or later)')
    line = run_sync(js.ggInput())
    if line is None:
        raise EOFError('no more input')
    return line
builtins.input = _gg_input

def _gg_plots():
    # plt.show() hands each figure to the desktop as a picture
    import matplotlib
    matplotlib.use('AGG')
    import matplotlib.pyplot as plt
    def show(*args, **kwargs):
        for n in plt.get_fignums():
            out = io.BytesIO()
            plt.figure(n).savefig(out, format='png', dpi=150, bbox_inches='tight')
            js.ggImage(out.getvalue())
        plt.close('all')
    plt.show = show

def _gg_enter(cwd, first):
    os.makedirs(cwd, exist_ok=True)
    os.chdir(cwd)
    sys.path[:] = [first] + [p for p in sys.path if not p.startswith('/Users') and p != '']
    # forget modules that came from the user's files, so edits take effect
    for name, mod in list(sys.modules.items()):
        if (getattr(mod, '__file__', None) or '').startswith('/Users'):
            del sys.modules[name]
    importlib.invalidate_caches()

def _gg_report(e):
    tb = e.__traceback__
    while tb and ('_pyodide' in tb.tb_frame.f_code.co_filename or tb.tb_frame.f_code.co_filename == '<setup>'):
        tb = tb.tb_next
    sys.stdout.flush()
    traceback.print_exception(type(e), e, tb)
    sys.stderr.flush()

async def _gg_run(src, filename, argv, cwd):
    _gg_enter(cwd, os.path.dirname(filename) or cwd)
    sys.argv = list(argv)
    scope = {'__name__': '__main__', '__file__': filename, '__builtins__': builtins, '__doc__': None}
    code = 0
    try:
        await eval_code_async(src, scope, filename=filename)
    except SystemExit as e:
        code = e.code if isinstance(e.code, int) else 0 if e.code is None else 1
        if isinstance(e.code, str):
            print(e.code, file=sys.stderr)
    except BaseException as e:
        _gg_report(e)
        code = 1
    sys.stdout.flush()
    sys.stderr.flush()
    return code

_gg_console = PyodideConsole()
async def _gg_push(line):
    fut = _gg_console.push(line)
    state = fut.syntax_check
    if state == 'incomplete':
        return ['more', '']
    if state == 'syntax-error':
        return ['error', fut.formatted_error or 'SyntaxError']
    try:
        value = await fut
        if value is None:
            return ['ok', '']
        builtins._ = value
        return ['ok', repr(value)]
    except SystemExit:
        return ['exit', '']
    except BaseException as e:
        return ['error', fut.formatted_error or ''.join(traceback.format_exception_only(e))]
    finally:
        sys.stdout.flush()
        sys.stderr.flush()

def _gg_complete(text):
    options, start = _gg_console.complete(text)
    return [options, start]
`;

let ready: Promise<PyodideInterface> | null = null;
let plots = false;
let answer: ((v: string | null) => void) | null = null;
/** What each file looked like when it was copied in, to spot changes afterwards. */
const known = new Map<string, number>();

function hash(d: Uint8Array): number {
  let h = 0x811c9dc5 ^ d.length;
  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 0x01000193);
  return h >>> 0;
}

function boot(): Promise<PyodideInterface> {
  ready ??= (async () => {
    post({ kind: 'status', text: 'Getting Python ready. The first time downloads it (about 14 MB)…' });
    let problem: unknown;
    for (const base of SOURCES) {
      try {
        const { loadPyodide } = (await import(/* @vite-ignore */ `${base}pyodide.mjs`)) as typeof import('pyodide');
        const py = await loadPyodide({ indexURL: base, packageBaseUrl: SOURCES[0], env: { HOME: '/Users', PYTHONDONTWRITEBYTECODE: '1' } } as Parameters<typeof loadPyodide>[0]);
        const stream = (kind: 'out' | 'err') => {
          const text = new TextDecoder();
          return { isatty: true, write: (b: Uint8Array) => (post({ kind, text: text.decode(b, { stream: true }) }), b.length) };
        };
        py.setStdout(stream('out'));
        py.setStderr(stream('err'));
        Object.assign(self, {
          ggInput: () => new Promise<string | null>((ok) => {
            answer = ok;
            post({ kind: 'ask' });
          }),
          ggImage: (bytes: { toJs(): Uint8Array; destroy(): void }) => {
            const png = bytes.toJs().slice();
            bytes.destroy();
            post({ kind: 'image', png }, [png.buffer]);
          },
        });
        py.runPython(SETUP, { filename: '<setup>' });
        post({ kind: 'status', text: null });
        return py;
      } catch (e) {
        problem = e;
      }
    }
    ready = null; // let the next try start afresh, for instance after coming back online
    post({ kind: 'status', text: null });
    throw new Error(`Python couldn’t be downloaded. Check your connection and try again. (${(problem as Error)?.message ?? problem})`);
  })();
  return ready;
}

/** numpy, pandas and other packages arrive the first time they are imported. */
async function packagesFor(py: PyodideInterface, code: string) {
  const loaded = await py.loadPackagesFromImports(code, { messageCallback: (m) => /^Loading/.test(m) && post({ kind: 'status', text: m.length > 90 ? `${m.slice(0, 88)}…` : m }), errorCallback: (m) => post({ kind: 'err', text: `${m}\n` }) });
  post({ kind: 'status', text: null });
  if (!plots && /\b(matplotlib|seaborn|pylab)\b/.test(code) && Object.keys(py.loadedPackages).includes('matplotlib')) {
    py.globals.get('_gg_plots')();
    plots = true;
  }
  return loaded;
}

function walk(py: PyodideInterface, dir: string, out: string[] = []): string[] {
  for (const name of py.FS.readdir(dir) as string[]) {
    if (name === '.' || name === '..' || name === '__pycache__') continue;
    const p = dir === '/' ? `/${name}` : `${dir}/${name}`;
    if (py.FS.isDir(py.FS.stat(p).mode)) walk(py, p, out);
    else out.push(p);
  }
  return out;
}

async function handle(m: ToWorker): Promise<unknown> {
  if (m.do === 'input') {
    answer?.(m.text);
    answer = null;
    return null;
  }
  const py = await boot();
  switch (m.do) {
    case 'files': {
      for (const f of m.folders) py.FS.mkdirTree(f);
      const now = new Set(m.files.map((f) => f.path));
      // files deleted on the desktop since the last run go here too
      for (const p of known.keys()) if (p.startsWith(`${m.cwd}/`) && !now.has(p)) {
        try {
          py.FS.unlink(p);
        } catch {
          /* already gone */
        }
        known.delete(p);
      }
      for (const f of m.files) {
        const h = hash(f.data);
        if (known.get(f.path) === h) continue;
        py.FS.mkdirTree(f.path.slice(0, f.path.lastIndexOf('/')) || '/');
        py.FS.writeFile(f.path, f.data);
        known.set(f.path, h);
      }
      return null;
    }
    case 'run': {
      await packagesFor(py, m.code);
      const fn = py.globals.get('_gg_run');
      try {
        return await fn.callPromising?.(m.code, m.filename, m.argv, m.cwd) ?? (await fn(m.code, m.filename, m.argv, m.cwd));
      } finally {
        fn.destroy();
      }
    }
    case 'push': {
      py.runPython('import os; os.chdir(d)', { locals: py.toPy({ d: m.cwd }) });
      if (/\b(matplotlib|seaborn|pylab)\b/.test(m.line)) await packagesFor(py, m.line);
      const fn = py.globals.get('_gg_push');
      const r = await (fn.callPromising ? fn.callPromising(m.line) : fn(m.line));
      const out = r.toJs();
      r.destroy();
      fn.destroy();
      return out;
    }
    case 'complete': {
      const r = py.globals.get('_gg_complete')(m.text);
      const out = r.toJs();
      r.destroy();
      return out;
    }
    case 'pip': {
      await py.loadPackage('micropip');
      const pip = py.pyimport('micropip');
      for (const n of m.names) {
        post({ kind: 'status', text: `Collecting ${n}…` });
        await pip.install(n);
      }
      post({ kind: 'status', text: null });
      return null;
    }
    case 'changes': {
      const files: { path: string; data: Uint8Array }[] = [];
      const there = walk(py, m.cwd);
      for (const path of there) {
        const data = py.FS.readFile(path) as Uint8Array;
        const h = hash(data);
        if (known.get(path) === h) continue;
        known.set(path, h);
        files.push({ path, data });
      }
      const set = new Set(there);
      const deleted = [...known.keys()].filter((p) => p.startsWith(`${m.cwd}/`) && !set.has(p));
      deleted.forEach((p) => known.delete(p));
      return { files, deleted };
    }
  }
}

self.onmessage = async (e: MessageEvent<ToWorker>) => {
  const { id } = e.data;
  try {
    post({ kind: 'reply', id, value: await handle(e.data) });
  } catch (err) {
    post({ kind: 'reply', id, error: (err as Error).message ?? String(err) });
  }
};
