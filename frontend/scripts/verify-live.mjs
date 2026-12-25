// Proves that a deployed site is the build you think it is.
//
//   node scripts/verify-live.mjs <site-url> [commit] [--wait seconds] [--dist dist]
//
// 1. version.json on the site must name the expected commit.
// 2. Every file listed there must be downloadable and match its fingerprint.
// 3. With a local dist/ folder, the site must hold exactly the same files.
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? fallback : args.splice(i, 2)[1];
};
const wait = Number(flag('wait', '0')) * 1000;
const dist = flag('dist', '');
const [site, commit = ''] = args;
if (!site) {
  console.error('usage: verify-live.mjs <site-url> [commit] [--wait seconds] [--dist dir]');
  process.exit(2);
}
const base = site.replace(/\/?$/, '/');
const short = (c) => (c ? c.slice(0, 7) : 'unknown');
const say = (line) => {
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (path) => fetch(new URL(path, base), { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });

async function liveVersion() {
  try {
    const r = await get(`version.json?t=${Date.now()}`);
    if (!r.ok) return { error: `version.json answered ${r.status}` };
    const text = await r.text();
    return text.trimStart().startsWith('{') ? JSON.parse(text) : { error: 'version.json is missing (the site is an older build)' };
  } catch (e) {
    return { error: `could not reach the site: ${e.cause?.code ?? e.message}` };
  }
}

say(`## Live site check\n\n**Site:** ${base}\n`);
const deadline = Date.now() + wait;
let live = await liveVersion();
while (commit && live.commit !== commit && Date.now() < deadline) {
  console.log(`  live: ${live.error ?? short(live.commit)}, waiting for ${short(commit)}…`);
  await sleep(10000);
  live = await liveVersion();
}
if (live.error || (commit && live.commit !== commit)) {
  say(`❌ **The live site does not have this push.**\n\n- Expected commit: \`${short(commit)}\`\n- Live site: ${live.error ?? `\`${short(live.commit)}\` (built ${live.builtAt})`}\n`);
  say('Deploy it with `cd frontend && npm ci && npm run build && firebase deploy --only hosting`, then re-run this job.');
  process.exit(1);
}
say(`✅ Commit \`${short(live.commit)}\` is live (built ${live.builtAt}).\n`);
if (live.modified) say('⚠️ It was built from a folder with changes that were not committed, so it may differ from GitHub.\n');

let expected = live.files ?? {};
if (dist && existsSync(`${dist}/version.json`)) {
  const local = JSON.parse(readFileSync(`${dist}/version.json`, 'utf8'));
  if (local.commit === live.commit) expected = local.files;
}
const names = Object.keys(expected);
const bad = [];
let done = 0;
await Promise.all(
  Array.from({ length: 12 }, async () => {
    for (let name; (name = names.pop()); ) {
      const url = name.split('/').map(encodeURIComponent).join('/');
      try {
        const r = await get(url);
        const hash = r.ok ? createHash('sha256').update(Buffer.from(await r.arrayBuffer())).digest('hex').slice(0, 16) : '';
        if (!r.ok) bad.push(`${name} (${r.status})`);
        else if (hash !== expected[name]) bad.push(`${name} (different content)`);
      } catch (e) {
        bad.push(`${name} (${e.message})`);
      }
      done++;
    }
  }),
);
if (bad.length) {
  say(`❌ ${bad.length} of ${done} files on the live site don't match this build:\n\n${bad.slice(0, 25).map((b) => `- ${b}`).join('\n')}`);
  process.exit(1);
}
say(`✅ All ${done} files on the live site match the build, byte for byte.`);
