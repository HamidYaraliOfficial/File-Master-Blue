// Guards the old-WebView promise (Chrome 64+): fails on CSS features that Chrome < 87 does not understand.
import { readFileSync } from 'node:fs';
const css = readFileSync(new URL('../web/app.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const bad = [
  [/(^|[;{\s])inset\s*:/, 'inset shorthand (Chrome 87)'], [/(margin|padding|border)-(inline|block)/, 'logical properties (Chrome 69-87)'],
  [/aspect-ratio/, 'aspect-ratio (Chrome 88)'], [/:is\(|:where\(/, ':is()/:where() (Chrome 88)'], [/\bclamp\(|\bmin\(|\bmax\(/, 'min()/max()/clamp() (Chrome 79)'],
  [/\d+d?vh\b[^;]*;?/.test('') ? /x^/ : /\d(dvh|svh|lvh)\b/, 'dvh/svh/lvh units (Chrome 108)'], [/(^|[;{\s])gap\s*:/, 'flex gap (Chrome 84) - use margins; grid-gap is fine'],
  [/:focus-visible/, ':focus-visible (Chrome 86)'], [/scrollbar-width|scrollbar-color/, 'scrollbar-* (Chrome 121)'], [/backdrop-filter/, 'backdrop-filter (Chrome 76)'], [/@container|@layer/, '@container/@layer (Chrome 99+)']
];
let n = 0;
for (const [re, why] of bad) if (re.test(css)) { console.log('FORBIDDEN CSS:', why); n++; }
console.log(n ? `CSS check FAILED (${n})` : 'CSS check OK: no Chrome>64-only features');
process.exit(n ? 1 : 0);
