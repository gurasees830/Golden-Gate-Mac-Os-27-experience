import { nodes, resolve, type ShellIO, type ShellState } from '../shell';
import { pathString, readText, useFs, uniqueName } from '../../stores/fs';
import { PythonSession, type PyHooks } from './index';

/** `python` and `pip` for Terminal. Each window keeps its own interpreter, so it only starts once. */
const sessions = new WeakMap<ShellIO, PythonSession>();
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;

function session(io: ShellIO, hooks: PyHooks) {
  let s = sessions.get(io);
  if (!s) {
    const made = (s = new PythonSession(hooks));
    sessions.set(io, made);
    io.cleanup = () => made.dispose();
  }
  s.hooks = hooks;
  return s;
}

export async function pythonCommand(argv: string[], st: ShellState, io: ShellIO, stdin: string | null): Promise<string> {
  const tty = stdin === null ? io.tty : undefined; // a program in a pipe returns its text instead
  const captured: string[] = [];
  let note = false;
  let pictures = 0;
  const lines = stdin?.split('\n') ?? [];
  const hooks: PyHooks = {
    out: (t) => {
      hooks.status(null);
      if (tty) tty.write(t);
      else captured.push(t);
    },
    err: (t) => {
      hooks.status(null);
      if (tty) tty.write(red(t));
      else captured.push(red(t));
    },
    status: (t) => {
      // one line that is replaced as the download moves on
      if (!io.tty) return;
      if (t) io.tty.write(`${note ? '\r\x1b[K' : ''}${dim(t)}`);
      else if (note) io.tty.write('\r\x1b[K');
      note = !!t;
    },
    image: (png) => {
      const name = uniqueName(useFs.getState().nodes, st.cwd, pictures++ ? `Plot ${pictures}.png` : 'Plot.png');
      void useFs.getState().createFile(st.cwd, name, png, 'image/png').then((f) => io.open(f.id, 'preview'));
      hooks.out(`${dim(`Saved ${name}`)}\n`);
    },
    input: async () => (stdin !== null ? (lines.shift() ?? null) : tty ? tty.readLine('') : null),
  };
  const py = session(io, hooks);

  if (argv[0] === '--version' || argv[0] === '-V') return 'Python 3.14 (Pyodide, running in your browser)';
  if (argv[0] === '-c' || (argv[0] && argv[0] !== '-i') || stdin !== null) {
    let code: string;
    let filename = '<string>';
    let args = argv;
    if (argv[0] === '-c') {
      code = argv[1] ?? '';
      args = ['-c', ...argv.slice(2)];
    } else if (argv[0]) {
      const id = resolve(st, argv[0]);
      const n = id ? nodes()[id] : undefined;
      if (!n) return red(`python: can't open file '${argv[0]}': No such file or directory`);
      if (n.kind === 'folder') return red(`python: '${argv[0]}' is a directory`);
      code = await readText(n.id);
      filename = pathString(nodes(), n.id);
    } else {
      code = stdin!;
      args = ['-'];
    }
    io.tty?.onInterrupt(() => py.stop());
    try {
      await py.run({ code, filename, argv: args, folderId: st.cwd });
    } catch (e) {
      const m = (e as Error).message;
      return red(m);
    } finally {
      io.tty?.onInterrupt(null);
    }
    return captured.join('').replace(/\n$/, '');
  }

  // the interactive prompt
  if (!tty) return red('python: the interactive prompt needs a Terminal window');
  try {
    tty.onInterrupt(() => py.stop());
    const cwd = await py.enter(st.cwd);
    const v = await py.push('import sys; sys.version', cwd);
    tty.write(`Python ${v[1].replace(/^'|'$/g, '').split(' ')[0]} (WebAssembly, in your browser)\n${dim('Type exit() or press Ctrl+D to leave. numpy, pandas and matplotlib load when you import them.')}\n`);
    let more = false;
    for (;;) {
      const line = await tty.readLine(more ? '... ' : '>>> ', (t) => py.complete(t));
      if (line === null) break;
      if (!more && /^\s*(exit|quit)(\(\))?\s*$/.test(line)) break;
      const [state, text] = await py.push(line, cwd);
      more = state === 'more';
      if (state === 'exit') break;
      if (text) tty.write(`${state === 'error' ? red(text.replace(/\n$/, '')) : text}\n`);
    }
    return '';
  } catch (e) {
    return red((e as Error).message);
  } finally {
    tty.onInterrupt(null);
  }
}

export async function pipCommand(argv: string[], io: ShellIO): Promise<string> {
  const [verb, ...names] = argv.filter((a) => !a.startsWith('-'));
  if (verb !== 'install' || !names.length) return 'usage: pip install <package> [<package>…]\n\nWorks with pure-Python packages from PyPI and the packages built for the browser, such as numpy, pandas, scipy and matplotlib.';
  let note = false;
  const py = session(io, {
    out: () => undefined, // the package loader's own chatter
    err: (t) => io.tty?.write(`${note ? '\r\x1b[K' : ''}${red(t)}`),
    status: (t) => {
      if (t) io.tty?.write(`${note ? '\r\x1b[K' : ''}${dim(t)}`);
      else if (note) io.tty?.write('\r\x1b[K');
      note = !!t;
    },
    image: () => undefined,
    input: async () => null,
  });
  try {
    await py.pip(names);
    return `Successfully installed ${names.join(' ')}`;
  } catch (e) {
    const m = (e as Error).message.trim().split('\n').pop() ?? '';
    return red(`pip: ${m.replace(/^\w+Error:\s*/, '') || `couldn’t install ${names.join(', ')}`}`);
  }
}
