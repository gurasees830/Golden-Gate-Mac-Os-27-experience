import { useFs, pathString, readFile, resolvePath, DESKTOP } from '../../stores/fs';
import { mimeFromName } from '../format';
import type { FromWorker, ToWorker } from './worker';

export interface PyHooks {
  out: (text: string) => void;
  err: (text: string) => void;
  /** A line about downloads, or null when there is nothing to say. */
  status: (text: string | null) => void;
  image: (png: Blob) => void;
  /** Called by input(). Resolves with a line, or null for end of input. */
  input: () => Promise<string | null>;
}

const MAX_FILES = 500;
const MAX_BYTES = 24e6;

type Job = ToWorker extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never;

/**
 * One Python interpreter. It starts on first use, keeps its state between calls (for the
 * interactive prompt), and sees a copy of a folder on the virtual disk.
 */
export class PythonSession {
  private worker: Worker | null = null;
  private waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
  private n = 0;
  hooks: PyHooks;

  constructor(hooks: PyHooks) {
    this.hooks = hooks;
  }

  private send<T>(job: Job, transfer: Transferable[] = []): Promise<T> {
    if (!this.worker) {
      const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'python' });
      w.onmessage = (e: MessageEvent<FromWorker>) => this.receive(e.data);
      w.onerror = (e) => {
        this.fail(new Error(e.message || 'Python stopped unexpectedly.'));
      };
      this.worker = w;
    }
    const id = ++this.n;
    return new Promise<T>((ok, no) => {
      this.waiting.set(id, { ok: ok as (v: unknown) => void, no });
      this.worker!.postMessage({ ...job, id }, transfer);
    });
  }

  private receive(m: FromWorker) {
    if (m.kind === 'out') this.hooks.out(m.text);
    else if (m.kind === 'err') this.hooks.err(m.text);
    else if (m.kind === 'status') this.hooks.status(m.text);
    else if (m.kind === 'image') this.hooks.image(new Blob([m.png as BlobPart], { type: 'image/png' }));
    else if (m.kind === 'ask') void this.hooks.input().then((text) => this.worker && this.send({ do: 'input', text }));
    else {
      const w = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (m.error) w?.no(new Error(m.error));
      else w?.ok(m.value);
    }
  }

  private fail(e: Error) {
    this.worker?.terminate();
    this.worker = null;
    const all = [...this.waiting.values()];
    this.waiting.clear();
    all.forEach((w) => w.no(e));
  }

  /** Stop whatever is running, like Ctrl+C. The interpreter starts afresh next time. */
  stop() {
    if (this.worker) this.fail(new Error('KeyboardInterrupt'));
  }

  /** Copy a folder of the virtual disk into Python's own disk. */
  private async copyIn(folderId: string) {
    const all = useFs.getState().nodes;
    const cwd = pathString(all, folderId);
    const files: { path: string; data: Uint8Array }[] = [];
    const folders = [cwd];
    let bytes = 0;
    const queue = [folderId]; // nearest first, so the limits only leave out far-away files
    while (queue.length && files.length < MAX_FILES) {
      const id = queue.shift()!;
      for (const n of Object.values(all)) {
        if (n.parentId !== id || n.trashed || n.appId) continue;
        const path = pathString(all, n.id);
        if (n.kind === 'folder') {
          folders.push(path);
          queue.push(n.id);
        } else if (n.size < 8e6 && bytes + n.size < MAX_BYTES && files.length < MAX_FILES) {
          const d = await readFile(n.id);
          if (d == null) continue;
          bytes += n.size;
          files.push({ path, data: typeof d === 'string' ? new TextEncoder().encode(d) : new Uint8Array(await d.arrayBuffer()) });
        }
      }
    }
    await this.send({ do: 'files', cwd, files, folders }, files.map((f) => f.data.buffer as ArrayBuffer));
    return cwd;
  }

  /** Bring files that the program wrote back to the virtual disk. Returns their names. */
  private async copyOut(cwd: string): Promise<string[]> {
    const { files, deleted } = await this.send<{ files: { path: string; data: Uint8Array }[]; deleted: string[] }>({ do: 'changes', cwd });
    const fs = useFs.getState();
    const names: string[] = [];
    for (const f of files) {
      const id = resolvePath(useFs.getState().nodes, f.path, DESKTOP);
      const name = f.path.slice(f.path.lastIndexOf('/') + 1);
      const mime = mimeFromName(name);
      const text = /^text\/|json|javascript|xml|csv/.test(mime) || !f.data.includes(0) ? decode(f.data) : null;
      const data = text ?? new Blob([f.data as BlobPart], { type: mime });
      if (id) await fs.writeFile(id, data);
      else {
        let parent: string | null = null;
        const parts = f.path.split('/').slice(1, -1);
        let at = '';
        for (const p of parts) {
          at += `/${p}`;
          const have = resolvePath(useFs.getState().nodes, at, DESKTOP);
          parent = have ?? (parent ? (await fs.createFolder(parent, p)).id : null);
        }
        if (parent) await fs.createFile(parent, name, data, text != null && mime.startsWith('application/octet') ? 'text/plain' : mime);
      }
      names.push(name);
    }
    for (const p of deleted) {
      const id = resolvePath(useFs.getState().nodes, p, DESKTOP);
      if (id) await fs.deleteForever([id]);
    }
    return names;
  }

  /** Run a program. Resolves with its exit code. */
  async run(p: { code: string; filename: string; argv: string[]; folderId: string }): Promise<number> {
    const cwd = await this.copyIn(p.folderId);
    const code = await this.send<number>({ do: 'run', code: p.code, filename: p.filename, argv: p.argv, cwd });
    await this.copyOut(cwd);
    return code;
  }

  /** Copy the folder in once, before an interactive session. */
  async enter(folderId: string) {
    return this.copyIn(folderId);
  }
  /** One line at the >>> prompt. */
  async push(line: string, cwd: string): Promise<['ok' | 'more' | 'error' | 'exit', string]> {
    const r = await this.send<['ok' | 'more' | 'error' | 'exit', string]>({ do: 'push', line, cwd });
    if (r[0] !== 'more') await this.copyOut(cwd);
    return r;
  }
  complete(text: string) {
    return this.send<[string[], number]>({ do: 'complete', text });
  }
  pip(names: string[]) {
    return this.send<null>({ do: 'pip', names });
  }
  dispose() {
    this.fail(new Error('closed'));
  }
}

function decode(d: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(d);
  } catch {
    return null;
  }
}
