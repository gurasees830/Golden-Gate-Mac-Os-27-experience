// Fails the build if the CSS minifier drops the standard backdrop-filter property again.
// (It once kept only the -webkit- prefix, which silently removed every blur from the live site.)
import { readdirSync, readFileSync } from 'node:fs';

const dir = new URL('../dist/assets/', import.meta.url);
const css = readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
const standard = css.match(/[{;]backdrop-filter:/g)?.length ?? 0;
const prefixed = css.match(/-webkit-backdrop-filter:/g)?.length ?? 0;
if (standard === 0 || standard < prefixed) {
  console.error(`check-build: ${standard} standard vs ${prefixed} prefixed backdrop-filter rules - Liquid Glass would lose its blur.`);
  process.exit(1);
}
console.log(`check-build: ok (${standard} backdrop-filter rules kept)`);
