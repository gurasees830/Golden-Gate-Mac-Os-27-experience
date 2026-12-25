import { createHash } from 'node:crypto'
import { execSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string }
const git = (cmd: string) => {
  try {
    return execSync(`git ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim()
  } catch {
    return ''
  }
}

/** Identifies this build. Software Update and the deployment check both compare it with the live site. */
const build = {
  version: pkg.version,
  commit: process.env.GITHUB_SHA || git('rev-parse HEAD') || 'unknown',
  modified: !process.env.GITHUB_SHA && git('status --porcelain') !== '',
  builtAt: new Date().toISOString(),
}

/**
 * After a production build, writes
 *  - version.json: the commit this build came from and a fingerprint of every file, so a deployment
 *    can be proved to match the code, file by file;
 *  - sw.js: the service worker, with the list of files that make the desktop work offline.
 */
function release(): Plugin {
  let out = 'dist'
  return {
    name: 'golden-gate-release',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir)
    },
    closeBundle() {
      const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? walk(join(dir, f)) : [join(dir, f)]))
      const files: Record<string, string> = {}
      const shell: string[] = []
      for (const f of walk(out)) {
        const name = relative(out, f).replace(/\\/g, '/')
        if (name === 'version.json' || name === 'sw.js') continue
        files[name] = createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16)
        // big optional pieces (code editor, PDF engine, Python) are cached the first time they are used
        // and so are wallpapers other than the one the desktop starts with
        const first = /^wallpapers\/(gg-(day|night)|live\/gg-(day|night)|.*-thumb)/.test(name)
        const heavy = name.startsWith('wallpapers/') ? !first : statSync(f).size > 900_000 || /^(python\/|social\.jpg)|monaco|editor\.|\.worker|cyrillic|greek|vietnamese/.test(name)
        if (!heavy && !name.endsWith('.map')) shell.push(name)
      }
      const notes = (() => {
        try {
          return JSON.parse(readFileSync(new URL('./release-notes.json', import.meta.url), 'utf8')) as unknown
        } catch {
          return []
        }
      })()
      writeFileSync(join(out, 'version.json'), JSON.stringify({ ...build, notes, files }))
      const sw = readFileSync(new URL('./scripts/sw.template.js', import.meta.url), 'utf8')
      const id = createHash('sha256').update(JSON.stringify(files)).digest('hex').slice(0, 12)
      writeFileSync(join(out, 'sw.js'), sw.replace('__CACHE_ID__', id).replace('/*__SHELL__*/ []', JSON.stringify(shell)))
    },
  }
}

// Relative base so the production build can be hosted from any sub-path
// (static hosting, the nginx container, or a sandboxed preview).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss(), release()],
  define: { __BUILD__: JSON.stringify(build) },
  build: {
    target: 'es2022',
    // Explicit CSS targets: the default made the minifier emit only -webkit-backdrop-filter, so the
    // glass had no blur at all in production. scripts/check-build.mjs guards against a regression.
    cssTarget: ['chrome118', 'edge118', 'firefox128', 'safari17'],
    chunkSizeWarningLimit: 5000,
    assetsInlineLimit: 0,
  },
  server: { port: 5173 },
})
