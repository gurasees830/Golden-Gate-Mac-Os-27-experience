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
// A rim of light is a gradient with its middle cut out. If the cut-out is lost, it covers the text.
const rims = css.match(/[^{}]*\{[^{}]*mask-composite:xor[^{}]*\}/g) ?? [];
const filled = rims.filter((r) => !/[;{]mask:[^;}]*exclude/.test(r));
if (!rims.length || filled.length) {
  console.error(`check-build: ${filled.length} of ${rims.length} rims would cover what is inside them:\n${filled.map((r) => r.slice(0, 80)).join('\n')}`);
  process.exit(1);
}
console.log(`check-build: ok (${standard} backdrop-filter rules and ${rims.length} rims kept)`);
