import { useEffect, useRef } from 'react';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import type { AppProps } from '../../types';
import { TitleBar, useMenus, useWindow, useWindowTitle } from '../../shell/windowContext';
import { useWindows } from '../../stores/windows';
import { useSettings } from '../../stores/settings';
import { HOME, pathString, useFs } from '../../stores/fs';
import { complete, prompt, runLine, type ShellIO, type ShellState } from '../../lib/shell';
import { openApp, openFile } from '../../shell/actions';

export default function TerminalApp({ win }: AppProps) {
  const host = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const st = useRef<ShellState>({ cwd: HOME, env: { HOME: '/Users', SHELL: '/bin/zsh', TERM: 'xterm-256color', USER: useSettings.getState().user.accountName }, history: [] });
  const { focused } = useWindow();
  const acct = useSettings((s) => s.user.accountName);
  useWindowTitle(`${acct} — -zsh — ${Math.round(win.bounds.w / 8.4)}×${Math.round((win.bounds.h - 52) / 17)}`);

  useEffect(() => {
    const term = new XTerm({
      fontFamily: '"SF Mono", Menlo, "Cascadia Mono", Consolas, "Liberation Mono", monospace',
      fontSize: 13,
      lineHeight: 1.15,
      cursorBlink: true,
      cursorStyle: 'block',
      allowProposedApi: false,
      scrollback: 3000,
      theme: { background: '#1e1e1e', foreground: '#e6e6e6', cursor: '#d0d0d0', selectionBackground: '#3a5a8a', black: '#000000', blue: '#5ea2ff', brightBlue: '#7cb7ff', green: '#5ac46a', red: '#ff6b60' },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current!);
    termRef.current = term;
    fitRef.current = fit;
    requestAnimationFrame(() => {
      try {
        fit.fit();
      } catch {
        /* not visible yet */
      }
    });

    const s = st.current;
    st.current.env.HOME = pathString(useFs.getState().nodes, HOME);
    const lastLogin = localStorage.getItem('gg-last-login');
    term.writeln(`Last login: ${lastLogin ?? new Date().toString().slice(0, 24)} on ttys00${Math.floor(Math.random() * 9)}`);
    try {
      localStorage.setItem('gg-last-login', new Date().toString().slice(0, 24));
    } catch {
      /* ignore */
    }
    term.writeln('\x1b[2mGolden Gate Terminal. Type "help" for commands, or "python" for a real Python prompt.\x1b[0m');

    // ---- the line being typed, for whoever is reading: the shell, Python's prompt or input()
    interface Reader {
      prompt: string;
      line: string;
      pos: number;
      history: string[];
      at: number;
      shell: boolean;
      complete?: (text: string) => Promise<[string[], number]>;
      done: (line: string | null) => void;
    }
    let reader: Reader | null = null;
    let interrupt: (() => void) | null = null;
    let typedAhead = '';
    let tail = ''; // what a program has printed on the current line, such as the question of an input()
    const pyHistory: string[] = [];
    let row = 0; // rows between the start of the prompt and the cursor, for lines that wrap
    const redraw = () => {
      if (!reader) return;
      const cols = Math.max(2, term.cols);
      const p = reader.prompt.replace(/\x1b\[[0-9;]*m/g, '').length;
      const end = p + reader.line.length;
      const at = p + reader.pos;
      term.write(`${row ? `\x1b[${row}A` : ''}\r\x1b[J${reader.prompt}${reader.line}${end % cols === 0 ? '\r\n' : ''}`);
      const up = Math.floor(end / cols) - Math.floor(at / cols);
      row = Math.floor(at / cols);
      term.write(`${up ? `\x1b[${up}A` : ''}\r${at % cols ? `\x1b[${at % cols}C` : ''}`);
    };
    const readLine = (p: string, opts: { shell?: boolean; complete?: Reader['complete']; history?: string[]; before?: string } = {}) =>
      new Promise<string | null>((done) => {
        reader = { prompt: (opts.before ?? '') + p, line: '', pos: 0, history: opts.history ?? [], at: -1, shell: !!opts.shell, complete: opts.complete, done };
        row = 0;
        term.write(p);
        if (typedAhead) {
          const t = typedAhead;
          typedAhead = '';
          void feed(t);
        }
      });
    const finish = (value: string | null) => {
      const r = reader!;
      reader = null;
      r.done(value);
    };

    let closed = false;
    const io: ShellIO = {
      clear: () => term.clear(),
      exit: () => void useWindows.getState().close(win.id, true),
      open: (id: string, app?: string) => openFile(id, app),
      openApp: (id: string) => openApp(id),
      tty: {
        write: (t) => {
          if (closed) return;
          term.write(t.replace(/\r?\n/g, '\r\n'));
          tail = (tail + t).split('\n').pop()!.replace(/^.*\r(?:\x1b\[K)?/, '');
        },
        readLine: (p, c) => {
          const before = tail;
          tail = '';
          return readLine(p, { complete: c, history: c ? pyHistory : [], before });
        },
        onInterrupt: (fn) => (interrupt = fn),
      },
    };

    const loop = async () => {
      while (!closed) {
        const cmd = await readLine(prompt(s), { shell: true, history: s.history });
        if (cmd === null) return io.exit();
        try {
          const out = await runLine(cmd, s, io);
          if (closed) return;
          if (out) term.write(out.replace(/\r?\n/g, '\r\n') + '\r\n');
        } catch (e) {
          term.write(`\x1b[31m${(e as Error).message}\x1b[0m\r\n`);
        }
      }
    };

    const insert = (text: string) => {
      const r = reader!;
      r.line = r.line.slice(0, r.pos) + text + r.line.slice(r.pos);
      r.pos += text.length;
      redraw();
    };
    const feed = async (data: string): Promise<void> => {
      const r = reader;
      if (data === '\x03') {
        term.write('^C\r\n');
        if (!r) interrupt?.();
        else if (r.shell) finish('');
        else if (interrupt && !r.complete) {
          // Ctrl+C at an input() question stops the program
          finish(null);
          interrupt();
        } else finish('');
        return;
      }
      if (!r) {
        typedAhead += data; // keep what is typed while a program runs for the next prompt
        return;
      }
      if (/[\r\n]/.test(data) && data.length > 1) {
        // several pasted lines run one after another
        const [first, ...rest] = data.split(/\r\n|\r|\n/);
        if (first) insert(first.replace(/\t/g, '    ').replace(/[\x00-\x1f]/g, ''));
        typedAhead = rest.join('\r') + typedAhead;
        return feed('\r');
      }
      switch (data) {
        case '\r':
          r.pos = r.line.length;
          redraw();
          term.write('\r\n');
          if (r.complete && r.line.trim()) r.history.push(r.line);
          finish(r.line);
          return;
        case '\x04': // Ctrl+D
          if (r.line) return;
          term.write('\r\n');
          finish(null);
          return;
        case '\x7f':
          if (r.pos > 0) {
            r.line = r.line.slice(0, r.pos - 1) + r.line.slice(r.pos);
            r.pos--;
            redraw();
          }
          return;
        case '\x1b[3~':
          r.line = r.line.slice(0, r.pos) + r.line.slice(r.pos + 1);
          return redraw();
        case '\x17': {
          const left = r.line.slice(0, r.pos).replace(/\S+\s*$/, '');
          r.line = left + r.line.slice(r.pos);
          r.pos = left.length;
          return redraw();
        }
        case '\x0c':
          row = 0;
          term.clear();
          return redraw();
        case '\x01':
        case '\x1b[H':
          r.pos = 0;
          return redraw();
        case '\x05':
        case '\x1b[F':
          r.pos = r.line.length;
          return redraw();
        case '\x15':
          r.line = r.line.slice(r.pos);
          r.pos = 0;
          return redraw();
        case '\t': {
          if (r.shell) {
            const c = complete(r.line, s);
            if (c.options.length > 1) {
              term.write('\r\n' + c.options.join('  ') + '\r\n');
              row = 0;
            }
            r.line = c.line;
            r.pos = r.line.length;
            return redraw();
          }
          if (!r.complete) return;
          if (!r.line.slice(0, r.pos).trim()) return insert('    '); // Tab indents at the start of a line
          const [options, start] = await r.complete(r.line.slice(0, r.pos));
          if (reader !== r) return;
          if (options.length === 1) {
            const left = r.line.slice(0, start) + options[0];
            r.line = left + r.line.slice(r.pos);
            r.pos = left.length;
          } else if (options.length) {
            term.write('\r\n' + options.slice(0, 40).join('  ') + '\r\n');
            row = 0;
          }
          return redraw();
        }
        case '\x1b[A':
        case '\x1b[B': {
          const h = r.history;
          if (!h.length) return;
          if (data === '\x1b[A') r.at = r.at === -1 ? h.length - 1 : Math.max(0, r.at - 1);
          else r.at = r.at === -1 || r.at + 1 >= h.length ? -1 : r.at + 1;
          r.line = r.at === -1 ? '' : h[r.at];
          r.pos = r.line.length;
          return redraw();
        }
        case '\x1b[D':
          if (r.pos > 0) r.pos--;
          return redraw();
        case '\x1b[C':
          if (r.pos < r.line.length) r.pos++;
          return redraw();
      }
      if (data.startsWith('\x1b')) return;
      insert(data.replace(/[\x00-\x1f]/g, ''));
    };
    const disp = term.onData((d) => void feed(d));
    void loop();

    const ro = new ResizeObserver(() => {
      try {
        fit.fit();
      } catch {
        /* ignore */
      }
    });
    ro.observe(host.current!);
    return () => {
      closed = true;
      io.cleanup?.();
      disp.dispose();
      ro.disconnect();
      term.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (focused) termRef.current?.focus();
  }, [focused]);

  useMenus(
    [
      { title: 'Shell', items: [{ label: 'New Window', shortcut: 'mod+n', action: () => openApp('terminal', undefined, { forceNew: true }) }, { label: 'Clear Screen', shortcut: 'mod+k', action: () => termRef.current?.clear() }, { separator: true }, { label: 'Close Window', shortcut: 'mod+w', action: () => void useWindows.getState().close(win.id) }] },
      { title: 'View', items: [{ label: 'Bigger', shortcut: 'mod+=', action: () => { const t = termRef.current!; t.options.fontSize = Math.min(28, (t.options.fontSize ?? 13) + 1); fitRef.current?.fit(); } }, { label: 'Smaller', shortcut: 'mod+-', action: () => { const t = termRef.current!; t.options.fontSize = Math.max(9, (t.options.fontSize ?? 13) - 1); fitRef.current?.fit(); } }] },
    ],
    [],
  );

  return (
    <div className="flex flex-col h-full" style={{ background: '#1e1e1e' }}>
      <TitleBar height={30} className="!h-[30px] terminal-tb" style={{ background: '#2b2b2b', borderBottom: '1px solid #111' }} />
      <div className="flex-1 min-h-0 px-[6px] pt-[4px] pb-[2px]" onPointerDown={() => termRef.current?.focus()}>
        <div ref={host} className="w-full h-full" />
      </div>
    </div>
  );
}
